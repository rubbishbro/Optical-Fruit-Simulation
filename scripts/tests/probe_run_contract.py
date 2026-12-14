"""Report three independent Run discrepancies without changing existing results."""

import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from fruitsim_ml.workflow import spectrum_from_run
from fruitsim_pipeline.contracts import ContractError, validate_run_directory
from fruitsim_pipeline.physical_run import PhysicalRunConfig, generate_physical_run
from fruitsim_pipeline.run_manager import RunManager


def read_field(path, key):
    return json.loads(path.read_text(encoding="utf-8"))[key]


def physical_probe(root, binary):
    config = Path(__file__).resolve().parents[2] / "configs/sphere_ring_detector.json"
    run = generate_physical_run(root, "physical", PhysicalRunConfig(binary, config, photons=128, seed=0))
    checked = validate_run_directory(run)
    print("Run v1 valid:", checked["valid"])
    print("Requested / Run / CLI seed:", 0, read_field(run / "manifest.json", "seed"),
          read_field(run / "simulation/cpp/manifest.json", "seed"))
    try:
        data = spectrum_from_run(run)
    except (KeyError, ValueError) as error:
        print("Spectrum reader:", repr(error))
    else:
        print("Spectrum shape:", data.X.shape, "unlabelled:", data.y is None)


def completion_probe(root):
    run = RunManager.create(root, "failure_check", "synthetic_math", 123, ["generate"])
    run.set_state("generating_data")
    path = run.root / "data/probe.csv"
    path.write_text("x\n1\n")
    run.add_artifact("probe", path, role="test", media_type="text/csv")
    path.write_text("x\n2\n")
    run.set_state("postprocessing")
    try:
        run.complete()
    except ContractError as error:
        print("Validation:", error)
        run.fail(error)
    print("Final manifest / status:", read_field(run.root / "manifest.json", "status"),
          read_field(run.root / "status.json", "state"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--binary", type=Path, required=True)
    args = parser.parse_args()
    with TemporaryDirectory() as directory:
        physical_probe(Path(directory), args.binary)
        completion_probe(Path(directory))
