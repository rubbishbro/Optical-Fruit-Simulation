"""Gateway restart bookkeeping. Only the pipeline module writes Run files."""
from __future__ import annotations

import os
import re
import sys
import uuid
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterator

from fruitsim_pipeline.run_manager import TERMINAL_STATES, try_repair_status, resolve_after_exit

from .inputs import validate_run_id

if os.name == "posix":
    import fcntl


TERMINALS = {f"run_{state}" for state in TERMINAL_STATES}


@contextmanager
def journal_writer(path: Path) -> Iterator[None]:
    """Exclude a second gateway before reading or repairing the journal tail."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("ab") as stream:
        if os.name == "posix":
            fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


@dataclass
class PendingRun:
    queued: bool = False
    token: str | None = None
    cancelled: bool = False
    reported: bool = False


def history(events: list[dict[str, Any]]) -> tuple[set[str], dict[str, PendingRun]]:
    allocated: set[str] = set()
    pending: dict[str, PendingRun] = {}
    for event in events:
        kind, payload = event["kind"], event["payload"]
        if kind not in {"run_accepted", "run_progress", "run_cancel_requested"} and kind not in TERMINALS:
            continue
        run_id = validate_run_id(event.get("run_id") or payload.get("run_id"))
        if kind == "run_cancel_requested":
            if run_id in pending and payload.get("active"):
                pending[run_id].cancelled = True
            continue
        allocated.add(run_id)
        if kind in TERMINALS:
            if run_id in pending and payload.get("process_reaped") is False:
                pending[run_id].reported = True
            else:
                pending.pop(run_id, None)
            continue
        item = pending.setdefault(run_id, PendingRun())
        item.queued = event["stage"] == "queued"
        if "worker_token" in payload:
            token = payload["worker_token"]
            if not isinstance(token, str) or not re.fullmatch("[0-9a-f]{32}", token):
                raise ValueError("invalid worker token")
            item.token = token
    return allocated, pending


def marker(root: Path, token: str) -> Path:
    return root.parent / ".workers" / f"{root.name}.{token}.lock"


@contextmanager
def worker_lock(root: Path, enabled: bool) -> Iterator[tuple[dict, dict]]:
    """Linux flock follows the open file description through fork/exec."""
    if not enabled or sys.platform != "linux":
        yield {}, {}
        return
    token = uuid.uuid4().hex
    path = marker(root, token)
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.parent.is_symlink():
        raise ValueError("worker directory must not be a symlink")
    with path.open("xb") as stream:
        fcntl.flock(stream, fcntl.LOCK_EX)
        # Close only our copy after spawn. An explicit LOCK_UN would unlock the child's copy.
        yield {"worker_token": token}, {"pass_fds": (stream.fileno(),)}


def worker_exited(root: Path, item: PendingRun) -> bool:
    if not item.token or sys.platform != "linux":
        return False
    path = marker(root, item.token)
    if not path.is_file() or path.is_symlink() or path.parent.is_symlink():
        return False
    with path.open("rb") as stream:
        try:
            fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return False
        # A token is unique to a single spawn and can never be acquired by a new worker.
        return True


def recover(root: Path, item: PendingRun) -> dict[str, Any] | None:
    if item.queued and not root.exists():
        return {"state": "cancelled"} if item.cancelled else {
            "state": "failed", "error_code": "gateway_interrupted", "message": "任务启动前网关中断"
        }
    if not worker_exited(root, item):
        if item.token and marker(root, item.token).exists():
            return None
        # Without a lock, only a previously committed terminal state is evidence.
        if not (root / "manifest.json").is_file():
            return None
        return try_repair_status(root)
    try:
        if item.reported:
            return resolve_after_exit(root, "failed", error_code="worker_unreaped", message="子进程退出确认延迟")
        if item.cancelled:
            return resolve_after_exit(root, "cancelled")
        return resolve_after_exit(root, "failed", error_code="gateway_interrupted", message="网关中断，任务未提交结果")
    except ValueError as exc:
        return {"state": "failed", "error_code": "invalid_run", "message": str(exc)}
