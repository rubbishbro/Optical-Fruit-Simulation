"""Derive one controlled CPU experiment from the registered effective configuration."""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
from typing import Any

from .contracts import RUN_ID_RE, read_manifest, validate_run_directory
from .physical_run import PhysicalRunConfig, generate_physical_run


def ring_trial(root: Path, parent_id: str, run_id: str, radius: float,
               binary: Path, *, execute: bool = False, expected_sha: str | None = None) -> dict[str, Any]:
    if not all(RUN_ID_RE.fullmatch(key) for key in (parent_id, run_id)) or parent_id == run_id:
        raise ValueError("Use a valid, distinct child Run ID")
    root = root.resolve()
    parent, child = root / parent_id, root / run_id
    if parent.is_symlink() or child.is_symlink() or child.exists():
        raise ValueError("Parent must be local and child Run must be new")
    manifest = read_manifest(parent)
    if manifest["status"] != "completed" or manifest["source_type"] != "synthetic_physics":
        raise ValueError("Expected a completed physical Run")
    validate_run_directory(parent)
    artifacts = json.loads((parent / "artifacts.json").read_text())["artifacts"]
    snapshots = [a for a in artifacts if a["artifact_id"] == "cpp_effective_config"]
    if len(snapshots) != 1 or snapshots[0]["relative_path"] != "simulation/cpp/effective_config.json":
        raise ValueError("No registered effective configuration")
    path = parent / snapshots[0]["relative_path"]
    raw = path.read_bytes()
    sha = hashlib.sha256(raw).hexdigest()
    if sha != snapshots[0]["sha256"] or (expected_sha and expected_sha != sha):
        raise ValueError("Parent configuration changed")
    cfg = json.loads(raw)
    session, source = cfg["session"], cfg["source"]
    if session["backend"] != "cpu" or source["type"] != "ring" or session["seed"] != manifest["seed"]:
        raise ValueError("Only CPU ring runs with a matching seed are supported")
    if not math.isfinite(radius) or radius <= 0 or radius < source["ring_width_mm"] / 2:
        raise ValueError("Ring radius must be finite, positive and at least half the ring width")
    old = source["ring_radius_mm"]
    if old == radius:
        raise ValueError("Choose a different ring radius")
    source["ring_radius_mm"] = radius
    result = dict(parent_run_id=parent_id, run_id=run_id, config_sha256=sha,
                  original_radius_mm=old, ring_radius_mm=radius, seed=session["seed"],
                  photons_per_wavelength=session["photons_per_wavelength"], state="draft")
    if execute:
        job = PhysicalRunConfig(binary=binary, config=path, photons=session["photons_per_wavelength"],
                                seed=session["seed"], threads=session["threads"], backend="cpu")
        generate_physical_run(root, run_id, job, parent_run_id=parent_id, derived_config=cfg)
        result["state"] = "completed"
    return result
