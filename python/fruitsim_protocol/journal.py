from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from .messages import make_event, validate_message


class EventJournal:
    """Single-writer JSONL journal. Only committed records are visible to replay."""

    def __init__(self, path: Path | None = None) -> None:
        self.path = Path(path) if path else None
        self._events: list[dict[str, Any]] = []
        self._acks: dict[str, dict[str, Any]] = {}
        if self.path and self.path.exists():
            self._load(self.path)

    @property
    def latest_seq(self) -> int:
        return self._events[-1]["seq"] if self._events else 0

    def _load(self, path: Path) -> None:
        with path.open("rb") as stream:
            for line in stream:
                if not line.strip():
                    continue
                try:
                    record = json.loads(line)
                except (json.JSONDecodeError, UnicodeDecodeError):
                    if line.endswith(b"\n"):
                        raise
                    # A torn final write cannot be followed by another record.
                    with path.open("r+b") as repair:
                        repair.truncate(stream.tell() - len(line))
                    return
                self._index(record)
                if not line.endswith(b"\n"):
                    with path.open("ab") as repair:
                        repair.write(b"\n")

    def _index(self, record: dict[str, Any]) -> None:
        if not isinstance(record, dict):
            raise ValueError("invalid journal record")
        if record.get("record_type") == "command_ack":
            ack = validate_message(record.get("ack"))
            if ack["type"] != "command_ack":
                raise ValueError("invalid command acknowledgement")
            self._acks[ack["command_id"]] = ack
            if "event" not in record:  # Rejections and legacy standalone ACKs.
                return
            record = record["event"]
        event = validate_message(record)
        if event["type"] != "event" or event["seq"] <= self.latest_seq:
            raise ValueError("expected a journal event with increasing sequence")
        self._events.append(event)

    def _append(self, record: dict[str, Any]) -> None:
        if self.path:
            data = (json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n").encode()
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with self.path.open("ab", buffering=0) as stream:
                offset = stream.tell()
                try:
                    if stream.write(data) != len(data):
                        raise OSError("short journal write")
                    os.fsync(stream.fileno())
                except OSError:
                    stream.truncate(offset)
                    raise
        self._index(record)

    def append_event(
        self,
        *,
        run_id: str | None,
        kind: str,
        stage: str,
        status: str,
        payload: dict[str, Any] | None = None,
        ack: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        event = make_event(
            self.latest_seq + 1, run_id=run_id, kind=kind, stage=stage, status=status, payload=payload
        )
        if ack is None:
            self._append(event)
        else:
            validate_message(ack)
            if (ack["type"] != "command_ack" or not ack["accepted"]
                    or ack["command_id"] != event["payload"].get("command_id")):
                raise ValueError("command acknowledgement does not match event")
            self._append({"record_type": "command_ack", "ack": ack, "event": event})
        return event

    def record_ack(self, ack: dict[str, Any]) -> None:
        if validate_message(ack)["type"] != "command_ack":
            raise ValueError("expected command acknowledgement")
        self._append({"record_type": "command_ack", "ack": ack})

    def find_ack(self, command_id: str) -> dict[str, Any] | None:
        return self._acks.get(command_id)

    def replay(self, *, after_seq: int = 0, run_id: str | None = None) -> list[dict[str, Any]]:
        return [
            event for event in self._events
            if event["seq"] > after_seq and (run_id is None or event.get("run_id") == run_id)
        ]
