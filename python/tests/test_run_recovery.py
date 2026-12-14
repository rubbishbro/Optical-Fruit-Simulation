from __future__ import annotations

import asyncio
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fruitsim_gateway import recovery
from fruitsim_gateway.__main__ import _demo_handlers
from fruitsim_gateway.orchestrator import RunInputError, RunOrchestrator
from fruitsim_gateway.server import ProtocolHub
from fruitsim_pipeline.contracts import ContractError, validate_run_directory
from fruitsim_pipeline.run_manager import RunManager, repair_status, resolve_after_exit
from fruitsim_protocol import EventJournal, make_command
from fruitsim_protocol.messages import make_ack


def create_run(root, name="sample"):
    run = RunManager.create(root, name, "synthetic_math", 42, ["generate"])
    run.set_state("generating_data", completed=1, total=10)
    return run


class StatusTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.run = create_run(self.root)
        self.path = self.run.root / "status.json"

    def test_stale_progress_is_detected_even_in_same_stage(self):
        old = self.path.read_bytes()
        self.run.set_state("generating_data", completed=2, total=10)
        self.path.write_bytes(old)
        with self.assertRaisesRegex(ContractError, "snapshot"):
            validate_run_directory(self.run.root)
        with self.assertRaisesRegex(ContractError, "terminal"):
            repair_status(self.run.root)
        self.assertEqual(self.path.read_bytes(), old)

    def test_failure_details_survive_late_cancel_and_repeated_repair(self):
        self.run.fail("数据无效", error_code="bad_input")
        original = self.path.read_bytes()
        self.path.write_bytes(b"{")
        recovered = resolve_after_exit(self.run.root, "cancelled")
        self.assertEqual(recovered["error_code"], "bad_input")
        self.assertEqual(self.path.read_bytes(), original)
        with patch("fruitsim_pipeline.run_manager._atomic_write_json") as write:
            self.assertEqual(repair_status(self.run.root), recovered)
            write.assert_not_called()

    def test_corrupt_artifacts_block_success_repair(self):
        data = self.run.root / "data" / "probe.txt"
        data.write_text("a")
        self.run.add_artifact("probe", data, role="table", media_type="text/plain")
        self.run.set_state("postprocessing")
        self.run.complete()
        self.path.unlink()
        data.write_text("b")
        with self.assertRaisesRegex(ContractError, "hash mismatch"):
            repair_status(self.run.root)
        self.assertFalse(self.path.exists())

    def test_stale_manager_cannot_replace_terminal_state(self):
        resolve_after_exit(self.run.root, "cancelled")
        with self.assertRaises(ContractError):
            self.run.fail("late failure")
        with self.assertRaises(ContractError):
            self.run.add_artifact("late", self.path, role="table", media_type="text/plain")
        self.assertEqual(validate_run_directory(self.run.root)["status"], "cancelled")

    def test_legacy_manifest_remains_read_only(self):
        self.run.fail("old")
        path = self.run.root / "manifest.json"
        manifest = json.loads(path.read_bytes())
        del manifest["status_snapshot"]
        path.write_text(json.dumps(manifest))
        self.assertEqual(validate_run_directory(self.run.root)["status"], "failed")
        self.path.unlink()
        with self.assertRaisesRegex(ContractError, "legacy"):
            repair_status(self.run.root)
        self.assertFalse(self.path.exists())

    def test_invalid_input_does_not_create_directories(self):
        with self.assertRaises(ContractError):
            create_run(self.root, "wrong/path")
        self.assertFalse((self.root / "wrong").exists())


class JournalTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "events.jsonl"

    def test_torn_utf8_tail_and_complete_record_without_newline(self):
        journal = EventJournal(self.path)
        ack = make_ack("legacy", True)
        journal.record_ack(ack)
        first = journal.append_event(run_id="a", kind="run_progress", stage="queued", status="queued")
        with self.path.open("ab") as stream:
            stream.write(b'{"kind":"\xe4')
        journal = EventJournal(self.path)
        self.assertEqual(journal.find_ack("legacy"), ack)
        self.assertEqual(journal.replay(), [first])
        self.path.write_bytes(self.path.read_bytes().rstrip())
        journal = EventJournal(self.path)
        second = journal.append_event(run_id="a", kind="run_failed", stage="control", status="failed")
        self.assertEqual(EventJournal(self.path).replay(), [first, second])

    def test_refuse_corruption_in_complete_record(self):
        data = b"{bad}\n{}\n"
        self.path.write_bytes(data)
        with self.assertRaises(ValueError):
            EventJournal(self.path)
        self.assertEqual(self.path.read_bytes(), data)

    def test_disk_failure_must_not_accept_or_launch_work(self):
        journal = EventJournal(self.path)
        runner = RunOrchestrator(journal, AsyncMock(), output_root=self.path.parent, repo_root=Path.cwd())
        hub = ProtocolHub(journal)
        _demo_handlers(hub, runner)
        with patch("os.fsync", side_effect=OSError("disk full")), self.assertRaises(OSError):
            hub.handle(make_command("run.start", run_id="job", command_id="start"))
        self.assertEqual(journal.latest_seq, 0)
        self.assertEqual(journal.replay(), [])
        self.assertIsNone(journal.find_ack("start"))
        self.assertEqual(EventJournal(self.path).latest_seq, 0)
        self.assertFalse(runner._tasks)

    @unittest.skipUnless(os.name == "posix", "requires flock")
    def test_second_gateway_cannot_write_same_journal(self):
        with recovery.journal_writer(self.path):
            with self.assertRaises(BlockingIOError), recovery.journal_writer(self.path):
                self.fail("concurrent writer accepted")


class RestartTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.path = self.root / "events.jsonl"

    def runner(self, **kwargs):
        return RunOrchestrator(EventJournal(self.path), AsyncMock(), output_root=self.root,
                               repo_root=Path.cwd(), **kwargs)

    def progress(self, run, **metadata):
        EventJournal(self.path).append_event(run_id=run.run_id, kind="run_progress",
                                             stage="generating", status="running", payload=metadata)

    async def test_restart_preserves_auto_id_ack_and_no_duplicate_terminal(self):
        runner = self.runner()
        hub = ProtocolHub(runner.journal)
        _demo_handlers(hub, runner)
        command = make_command("run.start", {"seed": 7})
        ack, events = hub.handle(command)
        run_id = events[0]["run_id"]
        self.assertEqual(run_id, "web_demo_seed7")
        hub.handle(make_command("run.cancel", run_id=run_id))
        await runner.wait(run_id)
        restarted = self.runner()
        await restarted.recover_pending()
        self.assertEqual(ProtocolHub(restarted.journal).handle(command), (ack, []))
        with self.assertRaises(RunInputError):
            restarted.accept_start(make_command("run.start", run_id=run_id))
        self.assertEqual([e["kind"] for e in restarted.journal.replay(run_id=run_id)
                          if e["kind"] in recovery.TERMINALS], ["run_cancelled"])

    async def test_recover_committed_terminal_without_worker_marker(self):
        run = create_run(self.root)
        self.progress(run)
        run.set_state("postprocessing")
        run.complete(message="preserved")
        path = run.root / "status.json"
        path.unlink()
        runner = self.runner()
        await runner.recover_pending()
        self.assertEqual(json.loads(path.read_bytes())["message"], "preserved")
        self.assertEqual(runner.journal.replay()[-1]["kind"], "run_completed")
        await self.runner().recover_pending()
        self.assertEqual(EventJournal(self.path).latest_seq, 2)

    async def test_live_or_unknown_worker_and_unrelated_runs_are_untouched(self):
        run = create_run(self.root)
        self.progress(run)
        other = create_run(self.root, "other")
        await self.runner().recover_pending()
        for item in (run, other):
            self.assertEqual(validate_run_directory(item.root)["status"], "generating_data")
        self.assertEqual(EventJournal(self.path).latest_seq, 1)

    @unittest.skipUnless(sys.platform == "linux", "requires inherited flock")
    async def test_restart_waits_for_real_child_then_resolves_cancel_or_interruption(self):
        for cancelled in (True, False):
            run = create_run(self.root, f"child{cancelled}")
            with recovery.worker_lock(run.root, True) as (metadata, options):
                self.progress(run, **metadata)
                child = subprocess.Popen([sys.executable, "-c", "import sys; sys.stdin.read()"],
                                         stdin=subprocess.PIPE, **options)
            try:
                if cancelled:
                    EventJournal(self.path).append_event(
                        run_id=run.run_id, kind="run_cancel_requested", stage="control",
                        status="cancelling", payload={"active": True},
                    )
                runner = self.runner()
                await runner.recover_pending()
                self.assertEqual(validate_run_directory(run.root)["status"], "generating_data")
                runner.emit.assert_not_called()
            finally:
                child.communicate(timeout=5)
            await runner.recover_pending()
            expected = "cancelled" if cancelled else "failed"
            self.assertEqual(validate_run_directory(run.root)["status"], expected)
            self.assertEqual(runner.journal.replay()[-1]["kind"], "run_" + expected)
            await self.runner().recover_pending()
            self.assertEqual(EventJournal(self.path).latest_seq, runner.journal.latest_seq)

    async def test_lost_terminal_write_is_retried_after_restart(self):
        run = create_run(self.root)
        self.progress(run)
        run.fail("bad spectrum", error_code="invalid_spectrum")
        runner = self.runner()
        with patch.object(runner.journal, "_append", side_effect=OSError("no space")):
            with self.assertLogs("fruitsim_gateway.orchestrator", level="WARNING"):
                await runner.recover_pending()
        runner.emit.assert_not_called()
        self.assertEqual(runner.journal.latest_seq, 1)
        restarted = self.runner()
        restarted.emit.side_effect = ConnectionError("offline")
        with self.assertLogs("fruitsim_gateway.orchestrator", level="WARNING"):
            await restarted.recover_pending()
        await self.runner().recover_pending()
        events = EventJournal(self.path).replay()
        self.assertEqual(len(events), 2)
        self.assertEqual(events[-1]["payload"]["error_code"], "invalid_spectrum")

    @unittest.skipUnless(sys.platform == "linux", "requires inherited flock")
    async def test_prior_unreaped_failure_can_finalize_files_without_second_event(self):
        run = create_run(self.root)
        with recovery.worker_lock(run.root, True) as (metadata, _):
            self.progress(run, **metadata)
            EventJournal(self.path).append_event(
                run_id=run.run_id, kind="run_failed", stage="control", status="failed",
                payload={"process_reaped": False, "error_code": "cancellation_failed"},
            )
            runner = self.runner()
            await runner.recover_pending()
            self.assertEqual(validate_run_directory(run.root)["status"], "generating_data")
        await runner.recover_pending()
        self.assertEqual(validate_run_directory(run.root)["status"], "failed")
        await self.runner().recover_pending()
        self.assertEqual(EventJournal(self.path).latest_seq, 2)
        runner.emit.assert_not_called()

    async def test_observer_timeout_does_not_cancel_worker(self):
        gate = asyncio.Event()

        async def command(*args):
            await gate.wait()
            return ["unreachable"]

        runner = self.runner(command_factory=command)
        runner.accept_start(make_command("run.start", run_id="observer"))
        with self.assertRaises(asyncio.TimeoutError):
            await asyncio.wait_for(runner.wait("observer"), timeout=0.02)
        self.assertTrue(runner.accept_cancel(make_command("run.cancel", run_id="observer"))["payload"]["active"])
        gate.set()
        await runner.wait("observer")
        self.assertEqual(runner.journal.replay()[-1]["kind"], "run_cancelled")
