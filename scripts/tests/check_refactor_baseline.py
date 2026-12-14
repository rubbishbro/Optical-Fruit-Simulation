"""Run the frozen P0 cases and independently check current-subset CARS."""

import argparse
import csv
import hashlib
import json
import math
import platform
import subprocess
import time
from importlib.metadata import version
from pathlib import Path

from fruitsim_ml.workflow import MethodSpec, PipelineDefinition, Stage, run_workflow_from_run
from fruitsim_pipeline.synthetic_math import MathSyntheticConfig, generate_math_run

ROOT = Path(__file__).resolve().parents[2]
CONFIGS = ROOT / "configs"
SEED = 1234
FILES = ("summary.csv", "instrument.csv", "instrument_regions.csv")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def uniform_sphere(output):
    """Pure absorption along a diameter, matching tests/test_physics.cpp."""
    scene = {
        "schema_version": 1,
        "session": {"id": "beer", "source_type": "synthetic", "photons_per_wavelength": 50000},
        "domain": {
            "type": "layered_sphere",
            "layers_inner_to_outer": [{"name": "flesh", "outer_radius_mm": 10}],
        },
        "source": {"type": "pencil", "position_mm": [0, 0, -12], "direction": [0, 0, 1]},
        "roulette": {"threshold": 0},
        "spectra": [{
            "wavelength_nm": 800,
            "regions": {"flesh": {"mu_a_mm_inv": 0.05, "mu_s_mm_inv": 0, "g": 0, "refractive_index": 1}},
        }],
    }
    path = output / "uniform.json"
    path.write_text(json.dumps(scene, indent=2) + "\n", encoding="utf-8")
    return path


def simulate(binary, config, directory, photons, threads=1):
    subprocess.run([
        str(binary), "run", "--backend", "cpu", "--config", str(config),
        "--output", str(directory), "--photons", str(photons),
        "--threads", str(threads), "--seed", str(SEED),
    ], check=True, capture_output=True, text=True)
    manifest = json.loads((directory / "manifest.json").read_text())
    with (directory / "summary.csv").open(newline="") as stream:
        rows = [{key: float(value) for key, value in row.items()} for row in csv.DictReader(stream)]
    scene = json.loads(config.read_text())
    wavelengths = [s["wavelength_nm"] for s in scene["spectra"]]
    if [r["wavelength_nm"] for r in rows] != wavelengths or not rows:
        raise ValueError(f"{directory.name}: missing or unexpected wavelengths")
    if manifest["seed"] != SEED or manifest["backend"] != "cpu" or manifest["threads"] != threads:
        raise ValueError(f"{directory.name}: unexpected execution settings")
    if int(manifest["runtime_metadata"]["worker_threads"]) != threads:
        raise ValueError(f"{directory.name}: unexpected worker count")
    for row in rows:
        if not all(map(math.isfinite, row.values())) or row["photons"] != photons:
            raise ValueError(f"{directory.name}: invalid tally")
        if row["boundary_failures"] or row["max_event_terminations"]:
            raise ValueError(f"{directory.name}: incomplete transport")
        if abs(row["detected_weight"] / photons - row["detection_efficiency"]) > 1e-10:
            raise ValueError(f"{directory.name}: invalid detector normalization")
    record = {
        "config_sha256": digest(config),
        "photons_per_wavelength": photons,
        "threads": threads,
        "summary": rows,
    }
    if scene["domain"]["type"] == "statistical_mesh":
        record["shape_sha256"] = digest(config.parent / scene["domain"]["model"])
    return record, manifest["elapsed_seconds"]


def run_ml(output):
    run = generate_math_run(output, "math", MathSyntheticConfig(samples=120, seed=SEED))
    # B6 characterizes P0, including its original full-matrix CARS scoring.
    definition = PipelineDefinition(feature_analysis=(MethodSpec("cars", {"cv_scope": "legacy_full"}),))
    experiment = run_workflow_from_run(run, output / "experiment", seed=SEED, definition=definition)
    selection = next(s.output for s in experiment.stage_runs if s.stage == Stage.FEATURE_SELECTION)
    split = experiment.configuration_snapshot
    train, valid = split["fit_indices"], split["validation_indices"]
    groups = selection.metadata["groups"]
    if {groups[i] for i in train} & {groups[i] for i in valid}:
        raise ValueError("calibration and validation groups overlap")
    return {
        "samples_sha256": digest(run / "data/samples.csv"),
        "spectra_sha256": digest(run / "data/spectra.csv"),
        "methods": [stage.method_chain for stage in experiment.stage_runs],
        "validation_indices": valid,
        "selected_indices": selection.selected_indices.tolist(),
        "metrics": experiment.final_metrics.to_dict(),
    }


def current_cars(output):
    experiment = run_workflow_from_run(
        output / "math", output / "experiment_current", seed=SEED,
        definition=PipelineDefinition(feature_analysis=(MethodSpec("cars"),)),
    )
    analysis = next(s.output for s in experiment.stage_runs if s.stage == Stage.FEATURE_ANALYSIS)
    if analysis.metadata["cv_scope"] != "current":
        raise ValueError("Default CARS must score the current subset")
    return {
        "cv_scope": analysis.metadata["cv_scope"],
        "validation_indices": experiment.configuration_snapshot["validation_indices"],
        "rmsecv_progression": analysis.statistics["rmsecv_progression"],
        "selected_indices": analysis.selected_indices.tolist(),
        "metrics": experiment.final_metrics.to_dict(),
    }


def measure(binary, output):
    ring = CONFIGS / "sphere_ring_detector.json"
    cases = [
        ("uniform", uniform_sphere(output), 50000, 1),
        ("layered", CONFIGS / "sphere_pencil.json", 2048, 1),
        ("mesh", CONFIGS / "mesh_pencil_detector.json", 32, 1),
        ("ring", ring, 4096, 1),
        ("parallel", ring, 4096, 4),
    ]
    results, seconds = {}, {}
    for name, config, count, threads in cases:
        results[name], seconds[name] = simulate(binary, config, output / name, count, threads)
    beer = results["uniform"]["summary"][0]
    if abs(beer["transmittance"] - math.exp(-1)) >= 0.01 or abs(beer["reflectance"]) >= 1e-12:
        raise ValueError("Beer-Lambert check failed")
    if abs(beer["energy_residual"]) >= 1e-12:
        raise ValueError("uniform sphere energy residual too large")
    for name in FILES:
        if (output / "ring" / name).read_bytes() != (output / "parallel" / name).read_bytes():
            raise ValueError(f"thread-dependent output: {name}")
    start = time.perf_counter()
    results["ml"] = run_ml(output)
    seconds["ml"] = time.perf_counter() - start
    return {"seed": SEED, "cases": results}, seconds


def compare(actual, expected, path="results"):
    if isinstance(expected, dict):
        if actual.keys() != expected.keys():
            raise ValueError(f"{path}: different keys {actual.keys() ^ expected.keys()}")
        for key, value in expected.items():
            compare(actual[key], value, f"{path}.{key}")
    elif isinstance(expected, list):
        for i, (item, value) in enumerate(zip(actual, expected, strict=True)):
            compare(item, value, f"{path}[{i}]")
    elif isinstance(expected, float):
        if not math.isclose(actual, expected, rel_tol=1e-8, abs_tol=1e-10):
            raise ValueError(f"{path}: {actual} != {expected}")
    elif actual != expected:
        raise ValueError(f"{path}: {actual} != {expected}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--binary", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True, help="new directory")
    parser.add_argument("--reference", type=Path, help="previous baseline JSON for comparison")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    try:
        results, seconds = measure(args.binary.resolve(), args.output)
    except subprocess.CalledProcessError as error:
        raise SystemExit(error.stderr) from error
    packages = {p: version(p) for p in ("numpy", "scipy", "scikit-learn")}
    report = {
        "python": platform.python_version(),
        "packages": packages,
        "binary_sha256": digest(args.binary),
        "seconds": seconds,
        "results": results,
    }
    current = current_cars(args.output)
    if current["validation_indices"] != results["cases"]["ml"]["validation_indices"]:
        raise ValueError("Current CARS used a different holdout")
    (args.output / "cars_current.json").write_text(json.dumps(current, indent=2, allow_nan=False) + "\n")
    path = args.output / "baseline.json"
    path.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    if args.reference:
        compare(results, json.loads(args.reference.read_text())["results"])
        compare(current, json.loads((ROOT / "docs/refactor/cars_current.json").read_text()), "cars_current")
    print("Six P0 cases and current CARS passed", path)


if __name__ == "__main__":
    main()
