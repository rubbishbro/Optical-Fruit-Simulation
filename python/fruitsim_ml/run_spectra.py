"""Read one identified physical quantity from Run v1, teaching exports or experimental v2."""

from __future__ import annotations

import csv
import json
import math
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from fruitsim_pipeline.contracts import validate_run_directory

from .workflow_types import SpectrumSet


@dataclass(frozen=True)
class Channel:
    column: str
    unit: str
    summary: bool = False


PHYSICAL = {
    "detector_reflectance": Channel("detected_reflectance", "fraction_0_1"),
    "detected_weight": Channel("detected_weight", "packet_weight"),
    "detection_efficiency": Channel("detection_efficiency", "fraction_0_1"),
    "total_reflectance": Channel("reflectance", "fraction_0_1", True),
    "detected_penetration_mean_mm": Channel("detected_penetration_mean_mm", "mm"),
    "flesh_path_fraction": Channel("flesh_path_fraction", "fraction_0_1"),
}
SYNTHETIC = {
    "synthetic_reflectance": Channel("reflectance", "fraction_0_1"),
    "absorption": Channel("mu_a", "mm^-1"),
    "reduced_scattering": Channel("mu_s_prime", "mm^-1"),
}
EXPERIMENTAL = {
    "reflectance": "measured_reflectance", "transmittance": "measured_transmittance",
    "mu_a": "absorption", "mu_s_prime": "reduced_scattering",
}
PROXY_SOURCES = {"synthetic_math", "SYNTHETIC_TEACHING"}


def _rows(path):
    with path.open(newline="", encoding="utf-8") as stream:
        reader = csv.DictReader(stream)
        names = reader.fieldnames or []
        if len(names) != len(set(names)):
            raise ValueError(f"duplicate column in {path.name}")
        rows = list(reader)
    if not rows:
        raise ValueError(f"{path.name} is empty")
    return rows


def _number(row, column):
    try:
        value = float(row[column])
    except (TypeError, ValueError, KeyError) as exc:
        raise ValueError(f"missing or invalid {column} for sample {row.get('sample_id')}") from exc
    if not math.isfinite(value):
        raise ValueError(f"non-finite {column} for sample {row.get('sample_id')}")
    return value


def _key(row):
    sample = row.get("sample_id")
    if not sample or not str(sample).strip():
        raise ValueError("missing sample_id")
    return sample, row.get("measurement_id") or sample


def _matrix(rows, keys, column):
    by_sample = {key: {} for key in keys}
    wavelengths = set()
    for row in rows:
        key = _key(row)
        if key not in by_sample:
            raise ValueError(f"unknown sample_id or measurement {key!r} in spectra.csv")
        nm = _number(row, "wavelength_nm")
        if nm <= 0:
            raise ValueError(f"invalid wavelength_nm for {key}: {nm}")
        if nm in by_sample[key]:
            raise ValueError(f"duplicate wavelength {nm} nm for {key}")
        by_sample[key][nm] = _number(row, column)
        wavelengths.add(nm)
    if not wavelengths:
        raise ValueError(f"No wavelengths for {column}")
    axis = sorted(wavelengths)
    for key, values in by_sample.items():
        missing = wavelengths.difference(values)
        if missing:
            raise ValueError(f"missing wavelengths for {key}: {sorted(missing)}")
    return np.array([[by_sample[key][nm] for nm in axis] for key in keys]), np.array(axis)


def _labels(samples, source):
    target = None
    if source in PROXY_SOURCES:
        target = "synthetic_ssc_proxy"
    elif source in {"experimental", "real_measurement"}:
        target = "ssc_brix"
    for name in ("synthetic_ssc_proxy", "ssc_brix"):
        if name != target and any(row.get(name) not in (None, "") for row in samples):
            raise ValueError(f"{source} cannot supply {name} labels")
    if not target:
        return None, None, "not_available"
    present = [row for row in samples if row.get(target) not in (None, "")]
    for row in present:
        if row.get("target_status") in {"not_available", "partial"}:
            raise ValueError(f"Conflicting target_status for sample {row['sample_id']}")
    values = [_number(row, target) for row in present]
    if not values:
        return None, None, "not_available"
    if len(values) != len(samples):
        return None, target, "partial"
    return np.array(values), target, "available"


def _experimental(root):
    from .datasets import load_experimental_dataset, validate_experimental_dataset
    from .datasets.validate import CHANNEL_COLUMNS

    dataset = load_experimental_dataset(root)
    report = validate_experimental_dataset(dataset)
    if not report["valid"]:
        raise ValueError(f"Invalid experimental dataset: {report['errors']}")
    if dataset.manifest.status == "pending":
        raise ValueError("Experimental dataset pending")
    units = dataset.manifest.raw["units"]
    channels = {EXPERIMENTAL[name]: Channel(CHANNEL_COLUMNS[name], units[name])
                for name in dataset.manifest.available_channels}

    def records(frame):
        return frame.astype(object).where(frame.notna(), None).to_dict("records")

    return records(dataset.samples), records(dataset.spectra), channels


def _run_channels(source):
    if source == "synthetic_physics":
        return PHYSICAL, "detector_reflectance"
    if source in PROXY_SOURCES:
        return SYNTHETIC, "synthetic_reflectance"
    if source == "real_measurement":
        return {"measured_reflectance": Channel("reflectance", "fraction_0_1")}, "measured_reflectance"
    raise ValueError(f"No defined spectral channel for source_type {source!r}")


def _align(samples, rows, tissue):
    indexed = {_key(row): row for row in samples}
    if len(indexed) != len(samples):
        raise ValueError("duplicate sample_id/measurement_id in samples.csv")
    tissues = set()
    for row in rows:
        key = _key(row)
        if key not in indexed:
            raise ValueError(f"unknown sample_id or measurement {key!r}")
        sample = indexed[key]
        for field in ("batch_id", "fruit_id"):
            if row.get(field) and sample.get(field) and row[field] != sample[field]:
                raise ValueError(f"{field} mismatch for {key}")
        for field in ("ssc_brix", "synthetic_ssc_proxy"):
            if row.get(field) not in (None, "") and _number(row, field) != _number(sample, field):
                raise ValueError(f"{field} mismatch for {key}")
        row["tissue"] = row.get("tissue") or sample.get("tissue")
        tissues.add(row["tissue"])
    missing = set(indexed) - {_key(row) for row in rows}
    if missing:
        raise ValueError(f"missing spectra for sample measurements {sorted(missing)}")
    if tissue is None:
        if len(tissues) > 1:
            raise ValueError("Multiple tissues available, select tissue explicitly")
        tissue = next(iter(tissues), None)
    if tissue not in tissues:
        raise ValueError(f"Missing tissue {tissue!r}")
    rows = [row for row in rows if row["tissue"] == tissue]
    if len(tissues) > 1:
        selected = {_key(row) for row in rows}
        samples = [row for row in samples if _key(row) in selected]
    return samples, rows, tissue


def load_spectrum(root: Path, *, quantity=None, tissue=None, diagnostics=False) -> SpectrumSet:
    root = Path(root).resolve()
    path = root / "manifest.json"
    manifest = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    registered = None
    if "run_id" in manifest or (root / "artifacts.json").exists():
        if validate_run_directory(root)["status"] != "completed":
            raise ValueError("reading spectra requires a completed Run")
        artifacts = json.loads((root / "artifacts.json").read_text())["artifacts"]
        registered = {a["relative_path"] for a in artifacts}
        if not {"data/samples.csv", "data/spectra.csv"} <= registered:
            raise ValueError("Run is missing registered sample or spectrum tables")

    if manifest.get("source_type") == "experimental":
        source = "experimental"
        samples, rows, channels = _experimental(root)
        if quantity is None and len(channels) != 1:
            raise ValueError(f"Select one experimental quantity explicitly from {sorted(channels)}")
        if quantity is None:
            quantity = next(iter(channels))
    else:
        samples = _rows(root / "data/samples.csv")
        rows = _rows(root / "data/spectra.csv")
        source = manifest.get("source_type", samples[0].get("source_type"))
        if any(row.get("source_type", source) != source for table in (samples, rows) for row in table):
            raise ValueError("source_type mismatch between sample, spectrum and manifest")
        channels, default = _run_channels(source)
        if quantity is None:
            quantity = default
    if quantity not in channels:
        raise ValueError(f"requested {quantity}, available channels are {sorted(channels)}")
    channel = channels[quantity]
    samples, rows, tissue = _align(samples, rows, tissue)
    keys = [_key(row) for row in samples]
    labels, target, status = _labels(samples, source)
    batches = [r.get("batch_id") for r in samples]
    fruits = [r.get("fruit_id") or r["sample_id"] for r in samples]
    groups = batches if any(batches) else fruits
    metadata = {
        "run_id": manifest.get("run_id", root.name),
        "dataset_id": manifest.get("dataset_id", root.name),
        "source_type": source, "quantity": quantity, "unit": channel.unit, "tissue": tissue,
        "target_name": target, "target_status": status,
        "target_unit": "degree_brix" if target == "ssc_brix" else None,
        "groups": np.asarray(groups), "measurement_ids": [key[1] for key in keys],
        "fruit_ids": fruits,
        "run_dir": str(root),
    }
    summary = []
    if channel.summary or (diagnostics and source == "synthetic_physics"):
        file = "simulation/cpp/summary.csv"
        if registered is not None and file not in registered:
            raise ValueError("Missing registered C++ summary")
        if len(keys) != 1:
            raise ValueError("A C++ summary requires exactly one sample measurement")
        summary = [dict(row, sample_id=keys[0][0], measurement_id=keys[0][1]) for row in _rows(root / file)]
    X, axis = _matrix(summary if channel.summary else rows, keys, channel.column)
    if channel.summary:
        _, reference = _matrix(rows, keys, "detected_reflectance")
        if not np.array_equal(axis, reference):
            raise ValueError("Wavelength mismatch between total and detector reflectance")
    if diagnostics and source == "synthetic_physics":
        extras = {}
        for field, table in (("detected_penetration_mean_mm", rows), ("flesh_path_fraction", rows),
                             ("detected_photon_count", summary), ("energy_residual", summary)):
            values, grid = _matrix(table, keys, field)
            if not np.array_equal(grid, axis):
                raise ValueError(f"Wavelength mismatch for {field}")
            extras[field] = values[0]
        metadata["display"] = extras
    return SpectrumSet(X, axis, tuple(k[0] for k in keys), labels, metadata)


def read_run_table(root: Path, quantity: str | None):
    """Compatibility wrapper for callers that unpack the v1 five-tuple."""
    data = load_spectrum(root, quantity=quantity)
    return data.X, data.wavelengths, data.sample_ids, data.y, data.metadata
