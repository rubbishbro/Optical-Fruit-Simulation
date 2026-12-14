"""Package the prebuilt Studio and three freshly simulated CPU examples."""
import argparse
import hashlib
import json
import shutil
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "apps/fruitsim_studio"
sys.path.insert(0, str(ROOT / "python"))

from fruitsim_pipeline.contracts import validate_run_directory
from fruitsim_pipeline.physical_run import PhysicalRunConfig, generate_physical_run
from fruitsim_pipeline.ring_trial import ring_trial


def export_run(source: Path, target: Path) -> None:
    """Include registered data only. Local requests and execution logs contain host paths."""
    validate_run_directory(source)
    target.mkdir(parents=True)
    for name in ("manifest.json", "status.json"):
        shutil.copyfile(source / name, target / name)
    index = json.loads((source / "artifacts.json").read_bytes())
    index["artifacts"] = [a for a in index["artifacts"] if a["role"] != "execution_log"]
    for artifact in index["artifacts"]:
        path = Path(artifact["relative_path"])
        (target / path).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source / path, target / path)
    (target / "artifacts.json").write_text(json.dumps(index, indent=2) + "\n", encoding="utf-8")
    validate_run_directory(target)


def examples(binary: Path, work: Path, dest: Path) -> None:
    config = APP / "cap4.json"
    without_traces = json.loads(config.read_bytes())
    without_traces["scoring"]["detector_trajectory_limit"] = 0
    plain = work / "plain.json"
    plain.write_text(json.dumps(without_traces), encoding="utf-8")
    runs = work / "runs"
    for key, path in (("traced-05", config), ("ring-05", plain)):
        job = PhysicalRunConfig(binary, path, photons=20000, seed=20260819, threads=2)
        generate_physical_run(runs, key, job)
    ring_trial(runs, "traced-05", "trial-08", 8, binary, execute=True)
    for key in ("traced-05", "ring-05", "trial-08"):
        export_run(runs / key, dest / key)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--binary", type=Path, default=ROOT / "build/apps/fruitsim_cli/fruitsim_cli")
    parser.add_argument("--output", type=Path, default=ROOT / "out/release")
    args = parser.parse_args()
    page = APP / "static/index.html"
    if not page.is_file() or not args.binary.is_file():
        parser.error("Build Studio and fruitsim_cli first. See README.md.")
    out = args.output.resolve()
    out.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as tmp:
        work = Path(tmp)
        folder = work / "Fruitsim-Studio"
        folder.mkdir()
        launchers = ROOT / "scripts/studio_release"
        for name in ("README.txt", "start.sh", "start.cmd"):
            text = (launchers / name).read_text(encoding="utf-8")
            newline = "\r\n" if name.endswith(".cmd") else "\n"
            (folder / name).write_text(text, encoding="utf-8", newline=newline)
        shutil.copyfile(ROOT / "LICENSE", folder / "LICENSE")
        shutil.copyfile(APP / "serve.py", folder / "serve.py")
        shutil.copyfile(ROOT / "scripts/serve_webgl_demo.py", folder / "serve_webgl_demo.py")
        (folder / "static").mkdir()
        shutil.copyfile(page, folder / "static/index.html")
        examples(args.binary.resolve(), work, folder / "runs")
        archive = out / "Fruitsim-Studio.zip"
        with ZipFile(archive, "w", compression=ZIP_DEFLATED) as z:
            for path in sorted(folder.rglob("*")):
                if path.is_file():
                    z.write(path, path.relative_to(work))
        html = out / "Fruitsim-Studio.html"
        shutil.copyfile(page, html)
        sums = "".join(f"{hashlib.sha256(f.read_bytes()).hexdigest()}  {f.name}\n"
                       for f in (html, archive))
        (out / "SHA256SUMS.txt").write_text(sums, encoding="ascii", newline="\n")
        print(sums, end="")


if __name__ == "__main__":
    main()
