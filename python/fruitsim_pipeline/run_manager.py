from __future__ import annotations

import hashlib
import json
import os
import platform
import tempfile
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

from . import __version__
from .contracts import (
    BACKENDS,
    ContractError,
    SOURCE_TYPES,
    STATES,
    read_manifest,
    validate_manifest,
    validate_request,
    validate_run_contents,
    validate_run_directory,
    validate_status,
)


SYNTHETIC_WARNING = "Synthetic data; not valid for real apple SSC prediction."
COORDINATE_SYSTEM = {
    "name": "fruitsim_rh_y_up",
    "handedness": "right",
    "up_axis": "+Y",
    "length_unit": "mm",
    "world_to_unity": [
        0.001, 0.0, 0.0, 0.0,
        0.0, 0.001, 0.0, 0.0,
        0.0, 0.0, -0.001, 0.0,
        0.0, 0.0, 0.0, 1.0,
    ],
}
TERMINAL_STATES = {"completed", "failed", "cancelled"}
TRANSITIONS = {
    "created": {"validating", "generating_data", "failed", "cancelled"},
    "validating": {"queued", "generating_data", "failed", "cancelled"},
    "queued": {"generating_data", "simulating", "failed", "cancelled"},
    "generating_data": {"postprocessing", "simulating", "failed", "cancelling"},
    "simulating": {"postprocessing", "failed", "cancelling"},
    "postprocessing": {"preprocessing", "training", "rendering", "completed", "failed"},
    "preprocessing": {"training", "failed", "cancelling"},
    "training": {"evaluating", "failed", "cancelling"},
    "evaluating": {"rendering", "completed", "failed"},
    "rendering": {"completed", "failed"},
    "cancelling": {"cancelled", "failed"},
}


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def stable_hash(value: Any) -> str:
    encoded = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _atomic_write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporary_name = tempfile.mkstemp(
        prefix=f".{path.name}.", suffix=".tmp", dir=path.parent
    )
    temporary_path = Path(temporary_name)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as stream:
            stream.write(text)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary_path, path)
    finally:
        temporary_path.unlink(missing_ok=True)


def _atomic_write_json(path: Path, document: dict[str, Any]) -> None:
    _atomic_write_text(path, json.dumps(document, ensure_ascii=False, indent=2) + "\n")


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _commit_manifest(root: Path, manifest: dict[str, Any], status: dict[str, Any]) -> dict[str, Any]:
    committed = {**manifest, "status": status["state"], "status_snapshot": status}
    validate_manifest(committed)
    _atomic_write_json(root / "manifest.json", committed)
    return committed


def _restore_projection(root: Path, manifest: dict[str, Any]) -> dict[str, Any]:
    state = manifest["status"]
    if state == "completed":
        # Never publish a recovered success before checking all registered files.
        validate_run_contents(root, manifest)
    path = root / "status.json"
    try:
        current = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(current, dict):
            raise ContractError("invalid status")
        validate_status(current, root.name)
    except (FileNotFoundError, ValueError):
        current = {}
    status = manifest.get("status_snapshot")
    if status is None:  # Legacy runs only recorded the state in their manifest.
        if current.get("state") == state:
            return current
        raise ContractError("legacy Run has no status snapshot for recovery")
    if status != current:
        _atomic_write_json(path, status)
    return status


def try_repair_status(root: Path) -> dict[str, Any] | None:
    """Repair a committed terminal projection without inferring worker exit."""
    if root.is_symlink():
        raise ContractError("cannot recover a linked Run directory")
    manifest = read_manifest(root)
    if manifest["status"] not in TERMINAL_STATES:
        return None
    return _restore_projection(root, manifest)


def repair_status(root: Path) -> dict[str, Any]:
    status = try_repair_status(root)
    if status is None:
        raise ContractError("Run has no committed terminal state")
    return status


def resolve_after_exit(
    root: Path, outcome: str, *, error_code: str = "", message: str = ""
) -> dict[str, Any]:
    """Resolve a confirmed worker exit. Only the worker can commit success."""
    if outcome not in TERMINAL_STATES or root.is_symlink():
        raise ContractError("invalid worker outcome or linked Run directory")
    if not (root / "manifest.json").exists():
        if outcome == "completed":
            raise ContractError("worker exited without a Run manifest")
        return {"state": outcome, "error_code": error_code, "message": message}

    manifest = read_manifest(root)
    if manifest["status"] in TERMINAL_STATES:
        return _restore_projection(root, manifest)
    if "status_snapshot" not in manifest:
        raise ContractError("cannot finalize a legacy Run without a status snapshot")
    if outcome == "completed":
        outcome = "failed"
        error_code = "incomplete_run"
        message = "worker exited without committing a completed Run"
    status = dict(schema_version=1, run_id=root.name, state=outcome, updated_at=utc_now())
    if error_code:
        status["error_code"] = error_code
    if message:
        status["message"] = message
    _commit_manifest(root, manifest, status)
    _atomic_write_json(root / "status.json", status)
    return status


def reconcile_run_after_exit(
    root: Path, outcome: str, *, error_code: str = "", message: str = ""
) -> str:
    return resolve_after_exit(root, outcome, error_code=error_code, message=message)["state"]


@dataclass
class RunManager:
    """Create and update one immutable-once-completed Run directory."""

    root: Path
    manifest: dict[str, Any]
    request: dict[str, Any]
    artifacts: dict[str, dict[str, Any]]

    @classmethod
    def create(
        cls,
        output_root: Path,
        run_id: str,
        source_type: str,
        seed: int,
        steps: Iterable[str],
        *,
        backend: str = "none",
        generator_version: str | None = None,
        parent_run_id: str | None = None,
        configuration: Any | None = None,
        notes: list[str] | None = None,
    ) -> "RunManager":
        if source_type not in SOURCE_TYPES:
            raise ContractError(f"unsupported source_type: {source_type}")
        if backend not in BACKENDS:
            raise ContractError(f"unsupported backend: {backend}")
        root = Path(output_root).expanduser().resolve() / run_id
        request = {
            "schema_version": 1,
            "run_id": run_id,
            "source_type": source_type,
            "seed": int(seed),
            "output_dir": str(root),
            "steps": list(steps),
        }
        validate_request(request)
        configuration_hash = stable_hash(configuration if configuration is not None else request)
        synthetic = source_type in {"synthetic_math", "synthetic_physics", "literature_constrained"}
        model_status = "method_demo" if source_type == "synthetic_math" else (
            "synthetic_simulation_demo" if synthetic else "experimental_pending_validation"
        )
        manifest = {
            "schema_version": 1,
            "run_id": run_id,
            "parent_run_id": parent_run_id,
            "created_at": utc_now(),
            "status": "created",
            "source_type": source_type,
            "generator_version": generator_version or __version__,
            "configuration_hash": configuration_hash,
            "seed": int(seed),
            "software": {
                "fruitsim_pipeline": __version__,
                "python": platform.python_version(),
            },
            "git_commit": os.environ.get("FRUITSIM_GIT_COMMIT"),
            "backend": backend,
            "coordinate_system": COORDINATE_SYSTEM,
            "data_status": "synthetic_demonstration" if synthetic else "unverified",
            "model_status": model_status,
            "warnings": [SYNTHETIC_WARNING] if synthetic else [],
            "artifacts_index": "artifacts.json",
            "notes": notes or [],
        }
        validate_manifest(manifest)
        try:
            root.mkdir(parents=True)
        except FileExistsError as exc:
            raise ContractError(f"run already exists and will not be overwritten: {root}") from exc
        for directory in ("data", "logs", "simulation", "ml", "spatial", "visualizations"):
            (root / directory).mkdir()
        manager = cls(root, manifest, request, {})
        _atomic_write_json(root / "request.json", request)
        manager._write_artifacts()
        manager._write_manifest_and_status(manager._status_document("created"))
        manager.log("created", message="Run directory created")
        return manager

    @property
    def run_id(self) -> str:
        return self.manifest["run_id"]

    @property
    def state(self) -> str:
        return self.manifest["status"]

    def _status_document(self, state: str, **fields: Any) -> dict[str, Any]:
        document: dict[str, Any] = {
            "schema_version": 1,
            "run_id": self.run_id,
            "state": state,
            "updated_at": utc_now(),
        }
        document.update({key: value for key, value in fields.items() if value is not None})
        return document

    def _ensure_current(self) -> None:
        if read_manifest(self.root) != self.manifest:
            raise ContractError("Run manifest changed since last commit")

    def _write_manifest_and_status(self, status: dict[str, Any]) -> None:
        if "status_snapshot" in self.manifest:
            self._ensure_current()
        self.manifest = _commit_manifest(self.root, self.manifest, status)
        _atomic_write_json(self.root / "status.json", status)

    def set_state(self, state: str, *, stage: str | None = None,
                  completed: int | None = None, total: int | None = None,
                  message: str | None = None) -> None:
        if state not in STATES:
            raise ContractError(f"unsupported state: {state}")
        if self.state in TERMINAL_STATES:
            if state == self.state:
                return
            raise ContractError(f"terminal Run cannot transition from {self.state} to {state}")
        if state != self.state and state not in TRANSITIONS.get(self.state, set()):
            raise ContractError(f"invalid Run transition: {self.state} -> {state}")
        status = self._status_document(
            state, stage=stage, completed=completed, total=total, message=message
        )
        if state == "completed":
            self._commit_completion(status)
            return
        self._write_manifest_and_status(status)
        self.log("state_changed", state=state, stage=stage, message=message)

    def fail(self, error: Exception | str, *, error_code: str = "run_failed") -> None:
        if self.state in TERMINAL_STATES:
            return
        message = str(error)
        status = self._status_document("failed", message=message, error_code=error_code)
        self._write_manifest_and_status(status)
        self.log("failed", error_code=error_code, message=message)

    def log(self, event: str, **fields: Any) -> None:
        document = {"timestamp": utc_now(), "run_id": self.run_id, "event": event}
        document.update(fields)
        with (self.root / "logs" / "pipeline.jsonl").open("a", encoding="utf-8") as stream:
            stream.write(json.dumps(document, ensure_ascii=False) + "\n")

    def add_artifact(self, artifact_id: str, path: Path, *, role: str,
                     media_type: str, schema_version: int | None = 1,
                     producer: str | None = None, unit: str | None = None,
                     shape: list[int] | None = None, dtype: str | None = None) -> None:
        if self.state in TERMINAL_STATES:
            raise ContractError("cannot register artifacts on a terminal Run")
        self._ensure_current()
        path = Path(path).resolve()
        if not path.is_file():
            raise ContractError(f"artifact file does not exist: {path}")
        if not path.is_relative_to(self.root):
            raise ContractError(f"artifact must be inside Run directory: {path}")
        relative_path = path.relative_to(self.root).as_posix()
        self.artifacts[artifact_id] = {
            "artifact_id": artifact_id,
            "role": role,
            "relative_path": relative_path,
            "media_type": media_type,
            "schema_version": schema_version,
            "producer": producer or "fruitsim_pipeline",
            "unit": unit,
            "shape": shape,
            "dtype": dtype,
            "sha256": _sha256(path),
        }
        self._write_artifacts()

    def _write_artifacts(self) -> None:
        _atomic_write_json(self.root / "artifacts.json", {
            "schema_version": 1,
            "artifacts": list(self.artifacts.values()),
        })

    def _commit_completion(self, status: dict[str, Any]) -> dict[str, Any]:
        try:
            report = validate_run_directory(self.root)
            if report["status"] != self.state:
                raise ContractError("Run state changed before completion")
            validate_status(status, self.run_id)
        except (ValueError, OSError) as exc:
            self.fail(exc, error_code="validation_failed")
            raise
        self._write_manifest_and_status(status)
        self.log("state_changed", state="completed", stage=status.get("stage"), message=status.get("message"))
        return {**report, "status": "completed"}

    def complete(self, *, message: str = "Run completed") -> dict[str, Any]:
        if "completed" not in TRANSITIONS.get(self.state, set()):
            raise ContractError(f"cannot complete Run from state {self.state}")
        return self._commit_completion(self._status_document("completed", message=message))
