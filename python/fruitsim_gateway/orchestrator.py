from __future__ import annotations

import asyncio
import logging
import os
from pathlib import Path
import sys
from typing import Any, Awaitable, Callable

from fruitsim_pipeline.run_manager import resolve_after_exit
from fruitsim_protocol.journal import EventJournal

from . import recovery
from .inputs import (
    DEFAULT_SAMPLES, DEFAULT_SEED, MAX_SAMPLES, MAX_SEED, MIN_SAMPLES,
    RunInputError, coerce_integer, validate_run_id,
)


EventSink = Callable[[dict[str, Any]], Awaitable[None]]
CommandFactory = Callable[[str, int, int], list[str]]  # (run_id, seed, samples) -> argv

MAX_CAPTURED_OUTPUT = 4000
logger = logging.getLogger(__name__)


class _RunCancelled(Exception):
    """Internal signal: the run was cancelled by the user (handled, not a crash)."""


class RunOrchestrator:
    """Async bridge from accepted WebSocket commands to real child processes.

    Each ``run.start`` runs ``fruitsim_pipeline generate-math`` as an
    ``asyncio`` subprocess so cancel, timeout and shutdown can terminate and
    await the actual process instead of abandoning a worker thread.
    """

    def __init__(
        self,
        journal: EventJournal,
        emit: EventSink,
        *,
        output_root: Path,
        repo_root: Path,
        timeout_seconds: float = 300.0,
        python_executable: str | None = None,
        command_factory: CommandFactory | None = None,
        shutdown_seconds: float = 10.0,
        terminate_seconds: float = 5.0,
        kill_seconds: float = 5.0,
    ) -> None:
        self.journal = journal
        self.emit = emit
        self.output_root = Path(output_root).resolve()
        self.repo_root = Path(repo_root).resolve()
        self.timeout_seconds = max(1.0, float(timeout_seconds))
        self.shutdown_seconds = max(1.0, float(shutdown_seconds))
        # Bounded escalation window: SIGTERM first, then SIGKILL. A child that
        # ignores SIGTERM must still be reaped in finite time.
        self.terminate_seconds = max(0.1, float(terminate_seconds))
        self.kill_seconds = max(0.1, float(kill_seconds))
        self.python_executable = python_executable or sys.executable
        self._command_factory = command_factory or self._default_command
        self._tasks: dict[str, asyncio.Task[None]] = {}
        self._processes: dict[str, asyncio.subprocess.Process] = {}
        self._allocated, self._pending = recovery.history(journal.replay())
        self._tokens: dict[str, str] = {}
        self._recovery_errors: set[str] = set()
        self._cancel_requested: set[str] = set()
        self._terminal: set[str] = set()
        self._reapers: dict[str, asyncio.Task[None]] = {}
        self._communicating: set[str] = set()
        self._unreaped: set[str] = set()
        self._closing = False

    # ------------------------------------------------------------------ start
    def accept_start(self, command: dict[str, Any]) -> dict[str, Any]:
        result = self.prepare_start(command)
        self.start(result["payload"])
        return result

    def prepare_start(self, command: dict[str, Any]) -> dict[str, Any]:
        if self._closing:
            raise RunInputError("服务正在关闭，无法接受新任务")
        payload = command.get("payload") or {}
        if not isinstance(payload, dict):
            raise RunInputError("payload 必须是对象")

        mode = str(payload.get("mode", "math"))
        if mode != "math":
            raise RunInputError("演示服务当前仅支持 mode=math")

        seed = coerce_integer(payload.get("seed", DEFAULT_SEED), name="seed", minimum=0, maximum=MAX_SEED)
        samples = coerce_integer(
            payload.get("samples", DEFAULT_SAMPLES),
            name="samples",
            minimum=MIN_SAMPLES,
            maximum=MAX_SAMPLES,
        )

        requested = command.get("run_id") or payload.get("run_id")
        if requested is None or (isinstance(requested, str) and not requested.strip()):
            run_id = self._unique_run_id(f"web_demo_seed{seed}")
        else:
            run_id = validate_run_id(requested)
            self._require_available(run_id)
        return {
            "kind": "run_accepted",
            "stage": "queued",
            "status": "queued",
            "payload": {"run_id": run_id, "mode": mode, "seed": seed, "samples": samples},
        }

    def start(self, payload: dict[str, Any]) -> None:
        run_id = payload["run_id"]
        self._allocated.add(run_id)
        task = asyncio.create_task(self._execute(run_id, payload["seed"], payload["samples"]))
        self._tasks[run_id] = task
        task.add_done_callback(lambda finished: self._cleanup(run_id, finished))

    def _require_available(self, run_id: str) -> None:
        task = self._tasks.get(run_id)
        if task is not None and not task.done() and run_id not in self._terminal:
            raise RunInputError(f"任务 {run_id} 正在运行，请勿重复提交")
        if run_id in self._allocated:
            raise RunInputError(f"任务标识 {run_id} 已被使用，请指定新的任务名称")
        root = self.output_root / run_id
        if root.exists() or root.is_symlink():
            raise RunInputError(f"结果目录已存在：{run_id}；请使用新的任务名称")

    def _unique_run_id(self, base: str) -> str:
        candidate = validate_run_id(base)
        if not self._is_taken(candidate):
            return candidate
        for suffix in range(2, 1000):
            candidate = validate_run_id(f"{base}_{suffix}")
            if not self._is_taken(candidate):
                return candidate
        raise RunInputError("无法生成唯一 run_id，请指定新的任务名称")

    def _is_taken(self, run_id: str) -> bool:
        if run_id in self._allocated:
            return True
        task = self._tasks.get(run_id)
        if task is not None and not task.done() and run_id not in self._terminal:
            return True
        root = self.output_root / run_id
        return root.exists() or root.is_symlink()

    # ----------------------------------------------------------------- cancel
    def accept_cancel(self, command: dict[str, Any]) -> dict[str, Any]:
        result = self.prepare_cancel(command)
        self.cancel(result["payload"])
        return result

    def prepare_cancel(self, command: dict[str, Any]) -> dict[str, Any]:
        payload = command.get("payload") or {}
        if not isinstance(payload, dict):
            raise RunInputError("payload 必须是对象")
        requested = command.get("run_id") or payload.get("run_id")
        if not requested:
            raise RunInputError("run.cancel 需要 run_id")
        run_id = validate_run_id(requested)

        task = self._tasks.get(run_id)
        active = task is not None and not task.done() and run_id not in self._terminal
        if active:
            message = "已请求取消，等待子进程退出"
        elif run_id in self._pending:
            message = "重启前任务仍待确认，无法直接取消"
        else:
            message = "该任务不在运行中"
        return {
            "kind": "run_cancel_requested",
            "stage": "control",
            "status": "cancelling",
            "payload": {"run_id": run_id, "active": active, "message": message},
        }

    def cancel(self, payload: dict[str, Any]) -> None:
        if payload["active"]:
            run_id = payload["run_id"]
            self._cancel_requested.add(run_id)
            self._ensure_reaper(run_id)

    async def wait(self, run_id: str) -> None:
        task = self._tasks.get(run_id)
        if task is not None:
            await asyncio.shield(task)

    # ------------------------------------------------------------------ close
    async def close(self) -> None:
        # Idempotent: repeated calls must still wait for any Run tasks (not just
        # reapers) so a second close cannot return while a child is alive.
        self._closing = True
        active = [(rid, task) for rid, task in self._tasks.items() if not task.done()]
        for run_id, _ in active:
            self._cancel_requested.add(run_id)
            self._ensure_reaper(run_id)
        for run_id in list(self._unreaped):
            process = self._processes.get(run_id)
            if process is not None and await self._terminate_and_reap(process):
                self._unreaped.discard(run_id)
                self._processes.pop(run_id, None)
                self._repair_delayed_exit(run_id)
        if active:
            tasks = [task for _, task in active]
            try:
                await asyncio.wait_for(
                    asyncio.gather(*tasks, return_exceptions=True),
                    timeout=self.shutdown_seconds,
                )
            except asyncio.TimeoutError:
                # Last-resort SIGKILL for anything the bounded reaper missed.
                for run_id, task in active:
                    process = self._processes.get(run_id)
                    if process is not None and process.returncode is None:
                        reaped = await self._terminate_and_reap(process)
                        if not reaped:
                            # Do not quietly pretend the child was reclaimed.
                            self._unreaped.add(run_id)
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
        await self._drain_reapers()

    async def _drain_reapers(self) -> None:
        if not self._reapers:
            return
        reapers = list(self._reapers.values())
        try:
            await asyncio.wait_for(
                asyncio.gather(*reapers, return_exceptions=True),
                timeout=self.shutdown_seconds,
            )
        except asyncio.TimeoutError:
            for reaper in reapers:
                reaper.cancel()
            await asyncio.gather(*reapers, return_exceptions=True)

    # ---------------------------------------------------------------- helpers
    @staticmethod
    def _terminate(process: asyncio.subprocess.Process) -> None:
        if process.returncode is not None:
            return
        try:
            process.terminate()
        except (ProcessLookupError, OSError):
            pass

    def _ensure_reaper(self, run_id: str) -> None:
        """Escalate SIGTERM -> SIGKILL in the background so a child that
        ignores SIGTERM cannot keep ``communicate()`` blocked for the whole
        pipeline timeout while the caller already asked to cancel."""
        existing = self._reapers.get(run_id)
        if existing is not None and not existing.done():
            return
        process = self._processes.get(run_id)
        if process is None:
            return
        reaper = asyncio.create_task(self._reap(run_id, process))
        self._reapers[run_id] = reaper
        reaper.add_done_callback(lambda finished, rid=run_id: self._reapers.pop(rid, None))

    async def _reap(self, run_id: str, process: asyncio.subprocess.Process) -> None:
        try:
            reaped = await self._terminate_and_reap(process)
        except Exception:
            reaped = False
        if not reaped and run_id not in self._terminal:
            # A live child can keep its pipes open indefinitely. Stop waiting
            # for EOF once bounded reaping failed. close() retains the handle.
            self._unreaped.add(run_id)
            task = self._tasks.get(run_id)
            if task is not None and run_id in self._communicating:
                task.cancel()

    async def _await_exit(self, process: asyncio.subprocess.Process, timeout: float) -> bool:
        if process.returncode is not None:
            return True
        try:
            await asyncio.wait_for(process.wait(), timeout=timeout)
            return True
        except asyncio.TimeoutError:
            return process.returncode is not None

    async def _terminate_and_reap(self, process: asyncio.subprocess.Process) -> bool:
        """Bounded stop: terminate, wait, kill, wait.

        Returns ``True`` only when the child has actually exited. It never
        pretends a still-running process was stopped, so the caller can report
        the timeout honestly instead of claiming cancellation succeeded.
        """
        if process.returncode is not None:
            return True
        self._terminate(process)
        if await self._await_exit(process, self.terminate_seconds):
            return True
        try:
            process.kill()
        except (ProcessLookupError, OSError):
            pass
        return await self._await_exit(process, self.kill_seconds)

    def _cleanup(self, run_id: str, task: asyncio.Task[None]) -> None:
        # Keep the handle of a child that is still alive so close() can retry;
        # dropping it would lose the only way to reclaim the process.
        process = self._processes.get(run_id)
        if not task.cancelled() and task.exception() is not None:
            logger.error("Run %s task failed", run_id, exc_info=task.exception())
        if process is None or process.returncode is not None:
            if run_id in self._unreaped:
                self._repair_delayed_exit(run_id)
            self._processes.pop(run_id, None)
            self._unreaped.discard(run_id)
        self._cancel_requested.discard(run_id)
        if len(self._tasks) > 500:
            for old_id, old_task in list(self._tasks.items()):
                if old_task.done() and old_id != run_id:
                    del self._tasks[old_id]

    def _forget_worker(self, run_id: str) -> None:
        token = self._tokens.pop(run_id, None)
        if token:
            try:
                recovery.marker(self.output_root / run_id, token).unlink(missing_ok=True)
            except OSError:
                logger.warning("Could not remove worker marker for %s", run_id, exc_info=True)

    def _repair_delayed_exit(self, run_id: str) -> None:
        try:
            resolve_after_exit(self.output_root / run_id, "failed", error_code="worker_unreaped",
                               message="子进程退出确认延迟")
        except (ValueError, OSError):
            logger.exception("Could not reconcile %s after delayed exit", run_id)
            return
        self._forget_worker(run_id)

    async def recover_pending(self) -> None:
        for run_id, item in list(self._pending.items()):
            root = self.output_root / run_id
            if item.reported and item.token and not recovery.marker(root, item.token).exists():
                del self._pending[run_id]
                continue
            try:
                resolved = recovery.recover(root, item)
                if resolved is None:
                    continue
                if item.token:
                    self._tokens[run_id] = item.token
                if not item.reported:
                    await self._terminal_event(run_id, resolved, stage="recovery", recovered=True)
                self._forget_worker(run_id)
                del self._pending[run_id]
            except (ValueError, OSError) as exc:
                if run_id not in self._recovery_errors:
                    logger.warning("Cannot yet recover Run %s: %s", run_id, exc)
                    self._recovery_errors.add(run_id)

    async def monitor_pending(self) -> None:
        while self._pending and not self._closing:
            await asyncio.sleep(2)
            await self.recover_pending()

    async def _broadcast(self, event: dict[str, Any]) -> None:
        try:
            await self.emit(event)
        except Exception:
            logger.warning("Broadcast failed for event %s, available via replay", event["seq"], exc_info=True)

    async def _progress(self, run_id: str, stage: str, status: str, **fields: Any) -> None:
        event = self.journal.append_event(
            run_id=run_id, kind="run_progress", stage=stage, status=status,
            payload={"run_id": run_id, **fields},
        )
        await self._broadcast(event)

    async def _terminal_event(
        self, run_id: str, result: dict[str, Any], stage: str, **fields: Any,
    ) -> None:
        if run_id in self._terminal:
            return
        state = result["state"]
        payload = {"run_id": run_id, **fields}
        if state == "completed":
            stage = "completed"
            payload["run_dir"] = str(self.output_root / run_id)
        elif state == "cancelled":
            stage = "control"
        else:
            payload.update(error_code=result.get("error_code") or "pipeline_failed",
                           message=result.get("message") or "Run did not complete")
        event = self.journal.append_event(
            run_id=run_id, kind=f"run_{state}", stage=stage, status=state, payload=payload,
        )
        self._terminal.add(run_id)
        if run_id not in self._unreaped:
            self._forget_worker(run_id)
        await self._broadcast(event)

    def _default_command(self, run_id: str, seed: int, samples: int) -> list[str]:
        return [
            self.python_executable,
            "-m",
            "fruitsim_pipeline",
            "generate-math",
            "--output-root",
            str(self.output_root),
            "--run-id",
            run_id,
            "--samples",
            str(samples),
            "--seed",
            str(seed),
        ]

    def _environment(self) -> dict[str, str]:
        environment = os.environ.copy()
        python_path = [str(self.repo_root / "python")]
        if environment.get("PYTHONPATH"):
            python_path.append(environment["PYTHONPATH"])
        environment["PYTHONPATH"] = os.pathsep.join(python_path)
        return environment

    # ---------------------------------------------------------------- execute
    def _cancelled(self, run_id: str) -> bool:
        return self._closing or run_id in self._cancel_requested

    async def _launch(self, run_id: str, seed: int, samples: int) -> asyncio.subprocess.Process:
        await self._progress(run_id, "queued", "queued")
        await asyncio.sleep(0)
        if self._cancelled(run_id):
            raise _RunCancelled
        self.output_root.mkdir(parents=True, exist_ok=True)
        command = await self._maybe_async_command(run_id, seed, samples)
        root = self.output_root / run_id
        with recovery.worker_lock(root, self.journal.path is not None) as (metadata, options):
            if metadata:
                self._tokens[run_id] = metadata["worker_token"]
            await self._progress(run_id, "generating", "running", completed=0, total=samples, **metadata)
            if self._cancelled(run_id):
                raise _RunCancelled
            if root.exists() or root.is_symlink():
                raise RunInputError("Run directory already exists")
            process = await asyncio.create_subprocess_exec(
                *command, cwd=str(self.repo_root), env=self._environment(),
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE, **options,
            )
        self._processes[run_id] = process
        if self._cancelled(run_id):
            self._ensure_reaper(run_id)
        return process

    async def _stop(self, run_id: str, process: asyncio.subprocess.Process) -> bool:
        if process.returncode is not None:
            return True
        reaper = self._reapers.get(run_id)
        if reaper is not None:
            await asyncio.shield(reaper)
            return process.returncode is not None
        if run_id not in self._unreaped:
            try:
                if await self._terminate_and_reap(process):
                    return True
            except Exception:
                logger.exception("Worker shutdown failed for %s", run_id)
            self._unreaped.add(run_id)
        return False

    async def _execute(self, run_id: str, seed: int, samples: int) -> None:
        stage = "generating"
        outcome, code, message = "completed", "", ""
        try:
            process = await self._launch(run_id, seed, samples)
            self._communicating.add(run_id)
            try:
                stdout, stderr = await asyncio.wait_for(process.communicate(), timeout=self.timeout_seconds)
            finally:
                self._communicating.discard(run_id)
            if process.returncode != 0:
                outcome, code = "failed", "pipeline_failed"
                message = self._tail(stderr.decode("utf-8", "replace"))
                if not message:
                    message = self._tail(stdout.decode("utf-8", "replace"))
                message = message or f"pipeline 退出码 {process.returncode}"
        except asyncio.TimeoutError:
            outcome, code, message = "failed", "pipeline_timeout", "任务超时，已终止子进程"
        except (asyncio.CancelledError, _RunCancelled):
            self._cancel_requested.add(run_id)
        except Exception as exc:
            stage, outcome, code, message = "orchestrator", "failed", "orchestrator_error", str(exc)[:1000]

        process = self._processes.get(run_id)
        reaped = process is None or await self._stop(run_id, process)
        if self._cancelled(run_id):
            stage, outcome, code, message = "control", "cancelled", "", ""
        if not reaped:
            code = "cancellation_failed" if outcome == "cancelled" else f"{code}_unreaped"
            outcome, message = "failed", "未能确认子进程退出，任务可能仍在运行"
        result = {"state": outcome, "error_code": code, "message": message}
        if process is not None and reaped:
            try:
                result = resolve_after_exit(self.output_root / run_id, outcome, error_code=code, message=message)
            except (ValueError, OSError) as exc:
                stage = "validation"
                result = {"state": "failed", "error_code": "invalid_run", "message": str(exc)}
        counts = {"completed": samples, "total": samples} if result["state"] == "completed" else {}
        await self._terminal_event(run_id, result, stage, process_reaped=reaped, **counts)

    async def _maybe_async_command(self, run_id: str, seed: int, samples: int) -> list[str]:
        result = self._command_factory(run_id, seed, samples)
        if asyncio.iscoroutine(result):
            result = await result
        return list(result)

    @staticmethod
    def _tail(text: str, limit: int = MAX_CAPTURED_OUTPUT) -> str:
        text = text.strip()
        return text[-limit:]
