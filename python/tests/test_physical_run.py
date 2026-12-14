from __future__ import annotations

import csv
import hashlib
import json
import os
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

from fruitsim_pipeline.contracts import validate_run_directory
from fruitsim_pipeline.ring_trial import ring_trial
from fruitsim_pipeline.run_manager import repair_status
from fruitsim_pipeline.physical_run import PhysicalRunConfig, generate_physical_run
from fruitsim_ml.visualize import build_visualizations
from fruitsim_ml.workflow import run_workflow_from_run, spectrum_from_run


ROOT = Path(__file__).resolve().parents[2]
RING = ROOT / "configs/sphere_ring_detector.json"
MESH = ROOT / "configs/mesh_pencil_detector.json"


def cli_binary():
    if "FRUITSIM_CLI" in os.environ:
        binary = Path(os.environ["FRUITSIM_CLI"]).resolve()
        if not binary.is_file():
            raise FileNotFoundError(f"FRUITSIM_CLI is not a file: {binary}")
        return binary
    for build in ("build", "build-mesh"):
        binary = ROOT / build / "apps/fruitsim_cli/fruitsim_cli"
        if binary.is_file():
            return binary
    raise unittest.SkipTest("Build fruitsim_cli or set FRUITSIM_CLI")


class ControlledRingTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.binary = cli_binary()
        self.parent = generate_physical_run(self.root, "parent", PhysicalRunConfig(self.binary, RING, photons=32))

    def test_preview_execute_and_recovery(self):
        def snapshot():
            return {p: hashlib.sha256(p.read_bytes()).hexdigest()
                    for p in self.parent.rglob("*") if p.is_file()}

        before = snapshot()
        args = self.root, "parent", "child", 7.5, self.binary
        preview = ring_trial(*args)
        self.assertEqual(preview["state"], "draft")
        child = self.root / "child"
        self.assertFalse(child.exists())
        with self.assertRaises(ValueError):
            ring_trial(*args, execute=True, expected_sha="0" * 64)
        self.assertFalse(child.exists())
        ring_trial(*args, execute=True, expected_sha=preview["config_sha256"])
        self.assertEqual(before, snapshot())
        self.assertEqual(json.loads((child / "manifest.json").read_text())["parent_run_id"], "parent")
        config = "simulation/cpp/effective_config.json"
        expected = json.loads((self.parent / config).read_text())
        expected["source"]["ring_radius_mm"] = 7.5
        self.assertEqual(expected, json.loads((child / config).read_text()))
        with self.assertRaises(ValueError):
            ring_trial(*args, execute=True)
        (child / "status.json").write_text("{}")
        self.assertEqual(repair_status(child)["state"], "completed")
        self.assertTrue(validate_run_directory(child)["valid"])

    def test_reject_and_track_terminal_outcomes(self):
        for radius in (float("nan"), 0, -1, float("inf")):
            with self.assertRaises(ValueError):
                ring_trial(self.root, "parent", "bad", radius, self.binary)
        for state, error in [("failed", OSError), ("cancelled", KeyboardInterrupt)]:
            with patch("fruitsim_pipeline.physical_run.subprocess.run", side_effect=error):
                with self.assertRaises(error):
                    ring_trial(self.root, "parent", state, 7.5, self.binary, execute=True)
            self.assertEqual(repair_status(self.root / state)["state"], state)


class PhysicalRunTests(unittest.TestCase):
    def test_rejects_mismatched_seed_from_legacy_binary(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            invoke = subprocess.run

            def legacy_cli(command, **kwargs):
                # An older CLI ignored an explicit seed of zero.
                command = list(command)
                command[command.index("--seed") + 1] = "20260819"
                return invoke(command, **kwargs)

            with patch("fruitsim_pipeline.physical_run.subprocess.run", legacy_cli):
                with self.assertRaisesRegex(RuntimeError, "seed"):
                    generate_physical_run(
                        root, "legacy", PhysicalRunConfig(cli_binary(), RING, photons=8, seed=0)
                    )
            self.assertEqual(json.loads((root / "legacy/status.json").read_text())["state"], "failed")

    def test_explicit_seed_and_config_default(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for seed in (0, 7):
                run = generate_physical_run(
                    root, f"seed{seed}", PhysicalRunConfig(cli_binary(), RING, photons=16, seed=seed)
                )
                for path in ("manifest.json", "simulation/cpp/manifest.json"):
                    self.assertEqual(json.loads((run / path).read_text())["seed"], seed)
            target = root / "default"
            subprocess.run([cli_binary(), "run", "--config", RING, "--photons", "16",
                            "--output", target], check=True, capture_output=True)
            self.assertEqual(json.loads((target / "manifest.json").read_text())["seed"],
                             json.loads(RING.read_text())["session"]["seed"])

    def test_physical_spectrum_is_unlabelled(self):
        with tempfile.TemporaryDirectory() as directory:
            run = generate_physical_run(
                Path(directory), "physical", PhysicalRunConfig(cli_binary(), RING, photons=128)
            )
            spectrum = spectrum_from_run(run)
            self.assertEqual(spectrum.X.shape, (1, 6))
            self.assertEqual(spectrum.metadata["quantity"], "detector_reflectance")
            self.assertIsNone(spectrum.y)
            self.assertEqual(spectrum.metadata["target_status"], "not_available")
            total = spectrum_from_run(run, quantity="total_reflectance")
            weight = spectrum_from_run(run, quantity="detected_weight")
            with (run / "simulation/cpp/summary.csv").open() as stream:
                summary = list(csv.DictReader(stream))
            self.assertEqual(total.X[0].tolist(), [float(row["reflectance"]) for row in summary])
            self.assertEqual(weight.X[0].tolist(), [float(row["detected_weight"]) for row in summary])
            self.assertNotEqual(spectrum.X.tolist(), total.X.tolist())
            self.assertEqual(weight.metadata["unit"], "packet_weight")
            with self.assertRaisesRegex(ValueError, "available channels"):
                spectrum_from_run(run, quantity="measured_reflectance")
            with (run / "simulation/cpp/instrument.csv").open() as stream:
                rows = list(csv.DictReader(stream))
            self.assertEqual(spectrum.wavelengths.tolist(), [float(r["wavelength_nm"]) for r in rows])
            self.assertEqual(spectrum.X[0].tolist(), [float(r["detected_reflectance"]) for r in rows])
            with self.assertRaisesRegex(ValueError, "target"):
                run_workflow_from_run(run, run / "experiment")
            self.assertFalse((run / "experiment").exists())

    def test_cuda_capabilities_before_device_access(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            scene = json.loads(RING.read_text())
            scene["scoring"]["detector_trajectory_limit"] = 1
            config = root / "unsupported.json"
            config.write_text(json.dumps(scene))
            for cmd in ("validate", "run", "scan-ring"):
                for path, reason in ((MESH, "statistical_mesh"), (config, "detector_trajectory")):
                    with self.subTest(cmd=cmd, reason=reason):
                        result = subprocess.run(
                            [cli_binary(), cmd, "--config", path, "--backend", "cuda",
                             "--output", root / "out", "--ring-radii", "1", "--photons", "1"],
                            text=True, capture_output=True,
                        )
                        self.assertNotEqual(result.returncode, 0)
                        self.assertIn(reason, result.stderr)
                        self.assertFalse((root / "out").exists())
            scene["session"]["backend"] = "cuda"
            config.write_text(json.dumps(scene))
            subprocess.run([cli_binary(), "validate", "--config", config, "--backend", "cpu"],
                           capture_output=True, check=True)

    def test_region_order_follows_geometry_not_json_keys(self):
        # Change names without changing the radii or optics. Neither alphabetical
        # order nor the insertion order in the material map matches the geometry.
        scene = json.loads((ROOT / "configs/fresnel_check.json").read_text())
        names = ["pith", "cortex", "peel"]
        for layer, name in zip(scene["domain"]["layers_inner_to_outer"], names, strict=True):
            layer["name"] = name
        for medium in scene["spectra"]:
            original = medium["regions"]
            medium["regions"] = {
                "peel": original["skin"],
                "pith": original["core"],
                "cortex": original["flesh"],
            }

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            renamed = root / "renamed.json"
            renamed.write_text(json.dumps(scene))
            for config, output in ((ROOT / "configs/fresnel_check.json", "original"),
                                   (renamed, "renamed")):
                subprocess.run(
                    [cli_binary(), "run", "--config", config, "--photons", "256",
                     "--threads", "1", "--output", root / output],
                    check=True, capture_output=True,
                )
            with (root / "renamed/instrument_regions.csv").open() as stream:
                regions = list(csv.DictReader(stream))
            self.assertEqual([int(r["region_index"]) for r in regions], [0, 1, 2])
            self.assertEqual([r["region_name"] for r in regions], names)
            with (root / "original/summary.csv").open() as stream:
                original_rows = list(csv.reader(stream))
            with (root / "renamed/summary.csv").open() as stream:
                renamed_rows = list(csv.reader(stream))
            self.assertEqual(renamed_rows[0][-3:], [f"absorbed_{name}" for name in names])
            self.assertEqual(renamed_rows[1:], original_rows[1:])

    def test_mesh_uses_sampled_surfaces_without_layer_radii(self):
        scene = json.loads(MESH.read_text())
        domain = scene["domain"]
        domain["model"] = str((MESH.parent / domain["model"]).resolve())
        domain["center_mm"] = [0.25, -0.5, 0.75]
        del scene["scoring"]["radial_max_mm"]
        scene["spectra"] = scene["spectra"][:1]

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for case in ("legacy", "names_only"):
                if case == "names_only":
                    for layer in domain["layers_inner_to_outer"]:
                        del layer["outer_radius_mm"]
                config = root / f"{case}.json"
                config.write_text(json.dumps(scene))
                subprocess.run(
                    [cli_binary(), "run", "--config", config, "--photons", "16",
                     "--threads", "1", "--output", root / case],
                    check=True, capture_output=True,
                )
            for name in ("inner_mesh.ply", "outer_mesh.ply", "summary.csv",
                         "absorption_grid.csv", "instrument_regions.csv", "detectors.csv"):
                with self.subTest(name=name):
                    self.assertEqual((root / "legacy" / name).read_bytes(),
                                     (root / "names_only" / name).read_bytes())

    def test_region_names_are_unique_and_csv_safe(self):
        scene = json.loads(RING.read_text())
        layers = scene["domain"]["layers_inner_to_outer"]
        with tempfile.TemporaryDirectory() as directory:
            cfg = Path(directory) / "bad.json"
            for name in [layers[0]["name"], "total", "a,b", ""]:
                layers[1]["name"] = name
                cfg.write_text(json.dumps(scene))
                result = subprocess.run([cli_binary(), "validate", "--config", cfg],
                                        text=True, capture_output=True)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("region", result.stderr)
                if name == layers[0]["name"]:
                    self.assertIn("indices 0 and 1", result.stderr)

    def test_snapshot_replay_and_world_coordinates(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for case in ("gaussian", "mesh", "moved"):
                scene = json.loads((RING if case == "gaussian" else MESH).read_text())
                scene["spectra"] = scene["spectra"][:1]
                if case == "gaussian":
                    scene["source"] = dict(type="gaussian", position_mm=[0, 0, -45],
                                           direction=[0.03, -0.02, 1], sigma_mm=0.4)
                    scene["instrument"]["detector"]["axis"] = [0.1, 0.2, 1]
                else:
                    domain = scene["domain"]
                    model = root / "shape.json"
                    model.write_bytes((MESH.parent / domain["model"]).read_bytes())
                    domain["model"] = model.name
                    if case == "moved":
                        domain["center_mm"][0] += 3
                        scene["instrument"]["detector"]["center_mm"][0] += 3
                        scene["source"]["position_mm"][0] += 3
                cfg = root / "config.json"
                cfg.write_text(json.dumps(scene))
                dest = root / case
                subprocess.run([cli_binary(), "run", "--config", cfg, "--output", dest,
                                "--seed", "0", "--threads", "1", "--photons", "16"],
                               check=True, capture_output=True)
                cfg.unlink()
                snapshot = dest / "effective_config.json"
                manifest = json.loads((dest / "manifest.json").read_text())
                self.assertEqual(manifest["effective_config_sha256"],
                                 hashlib.sha256(snapshot.read_bytes()).hexdigest())
                if case != "gaussian":
                    saved = json.loads(snapshot.read_text())["domain"]
                    self.assertEqual(saved["model_sha256"], hashlib.sha256(model.read_bytes()).hexdigest())
                    model.unlink()
                subprocess.run([cli_binary(), "run", "--config", snapshot, "--output", dest / "replay"],
                               check=True, capture_output=True)
                for name in ("effective_config.json", "summary.csv", "instrument.csv"):
                    self.assertEqual((dest / name).read_bytes(), (dest / "replay" / name).read_bytes())
            def vertices(case, name):
                lines = (root / case / name).read_text().splitlines()
                n = int(next(x for x in lines if x.startswith("element vertex ")).split()[-1])
                start = lines.index("end_header") + 1
                return [list(map(float, x.split())) for x in lines[start:start + n]]

            for name in ("inner_mesh.ply", "outer_mesh.ply"):
                a, b = vertices("mesh", name), vertices("moved", name)
                self.assertTrue(a and len(a) == len(b))
                for x, y in zip(a, b):
                    self.assertAlmostEqual(y[0] - x[0], 3.0, places=8)
                    self.assertEqual(y[1:], x[1:])
            saved["surfaces"]["outer"]["faces"] = []
            invalid = json.loads(snapshot.read_text())
            invalid["domain"] = saved
            cfg.write_text(json.dumps(invalid))
            result = subprocess.run([cli_binary(), "validate", "--config", cfg], capture_output=True)
            self.assertIn(b"non-empty", result.stderr)

    def test_ring_scan_replay(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            def scan(config, target, radii, *args):
                subprocess.run([cli_binary(), "scan-ring", "--config", config, "--output", target,
                                "--ring-radii", radii, *args], check=True, capture_output=True)
            scan(RING, root, "1,3", "--photons", "8", "--threads", "1", "--seed", "0")
            manifest = json.loads((root / "ring_scan_manifest.json").read_text())
            snapshot = root / manifest["effective_config"]
            self.assertEqual(hashlib.sha256(snapshot.read_bytes()).hexdigest(),
                             manifest["effective_config_sha256"])
            self.assertEqual(manifest["total_photons"], 2 * 6 * 8)
            self.assertEqual(manifest["status"], "completed")
            scan(snapshot, root / "replay", ",".join(map(str, manifest["ring_radii_mm"])))
            self.assertEqual((root / "ring_scan.csv").read_bytes(),
                             (root / "replay/ring_scan.csv").read_bytes())

    def test_tampered_snapshot_fails_run(self):
        invoke = subprocess.run

        def corrupt(command, **kwargs):
            completed = invoke(command, **kwargs)
            directory = Path(command[command.index("--output") + 1])
            (directory / "effective_config.json").write_text("{}")
            return completed

        with tempfile.TemporaryDirectory() as directory:
            with patch("fruitsim_pipeline.physical_run.subprocess.run", corrupt):
                with self.assertRaisesRegex(RuntimeError, "SHA-256"):
                    generate_physical_run(Path(directory), "tamper",
                                          PhysicalRunConfig(cli_binary(), RING, photons=4))
            status = json.loads((Path(directory) / "tamper/status.json").read_text())
            self.assertEqual(status["state"], "failed")

    def test_depth_description_matches_geometry(self):
        with tempfile.TemporaryDirectory() as directory:
            for config, kind in ((MESH, "statistical_mesh"), (RING, "layered_sphere")):
                target = Path(directory) / kind
                subprocess.run([cli_binary(), "run", "--config", config, "--photons", "1",
                                "--output", target], check=True, capture_output=True)
                manifest = json.loads((target / "manifest.json").read_text())
                self.assertEqual(manifest["transport_geometry"], kind)
                if config == MESH:
                    self.assertEqual(manifest["penetration_depth_intervals"], 8)
                    self.assertIn("radial", manifest["penetration_depth_definition"])
                else:
                    self.assertNotIn("penetration_depth_intervals", manifest)
                    self.assertIn("outer_radius", manifest["penetration_depth_definition"])

    def test_received_trajectories_registered_separately(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            data = json.loads(RING.read_text())
            data["scoring"]["detector_trajectory_limit"] = 4
            config = root / "trace.json"
            config.write_text(json.dumps(data))
            run = generate_physical_run(root, "traced", PhysicalRunConfig(cli_binary(), config, photons=500))
            artifacts = json.loads((run / "artifacts.json").read_text())["artifacts"]
            traces = [a for a in artifacts if a["role"] == "detector_trajectories"]
            self.assertEqual(len(traces), 1)
            self.assertEqual(traces[0]["artifact_id"], "cpp_detector_rays")
            self.assertEqual(traces[0]["relative_path"], "simulation/cpp/detector_rays.csv")
            raw = (run / traces[0]["relative_path"]).read_bytes()
            self.assertEqual(traces[0]["sha256"], hashlib.sha256(raw).hexdigest())
            self.assertTrue(validate_run_directory(run)["valid"])

    def test_cpp_result_is_adapted_to_run_contract(self) -> None:
        binary, config = cli_binary(), RING
        with tempfile.TemporaryDirectory() as directory:
            run_dir = generate_physical_run(
                Path(directory),
                "physical_test",
                PhysicalRunConfig(binary, config, photons=16, seed=9, threads=1),
            )
            report = validate_run_directory(run_dir)
            self.assertTrue(report["valid"])
            self.assertEqual(report["source_type"], "synthetic_physics")
            with (run_dir / "data" / "spectra.csv").open(newline="", encoding="utf-8") as stream:
                rows = list(csv.DictReader(stream))
            self.assertEqual(len(rows), 6)
            self.assertTrue(all(row["source_type"] == "synthetic_physics" for row in rows))
            self.assertTrue((run_dir / "simulation" / "cpp" / "manifest.json").is_file())
            artifacts = json.loads((run_dir / "artifacts.json").read_text())["artifacts"]
            self.assertIn("cpp_effective_config", {a["artifact_id"] for a in artifacts})
            visualization_dir = build_visualizations(run_dir)
            self.assertTrue((visualization_dir / "detector_spectrum.png").is_file())
            self.assertTrue((visualization_dir / "energy_audit.png").is_file())

    def test_cpp_same_seed_is_byte_reproducible(self) -> None:
        binary, config = cli_binary(), RING
        with tempfile.TemporaryDirectory() as first, tempfile.TemporaryDirectory() as second:
            first_run = generate_physical_run(
                Path(first), "same_physical", PhysicalRunConfig(binary, config, photons=16, seed=19, threads=1),
            )
            second_run = generate_physical_run(
                Path(second), "same_physical", PhysicalRunConfig(binary, config, photons=16, seed=19, threads=1),
            )
            for filename in ("summary.csv", "instrument.csv", "instrument_regions.csv"):
                self.assertEqual(
                    (first_run / "simulation" / "cpp" / filename).read_bytes(),
                    (second_run / "simulation" / "cpp" / filename).read_bytes(),
                    filename,
                )


if __name__ == "__main__":
    unittest.main()
