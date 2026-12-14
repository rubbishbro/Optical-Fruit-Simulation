import json
import tempfile
import unittest
from pathlib import Path

from fruitsim_ml.workflow import spectrum_from_run


class RunSpectrumTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        data = self.root / "data"
        data.mkdir()
        (self.root / "manifest.json").write_text(json.dumps({"source_type": "synthetic_math"}))
        (data / "samples.csv").write_text("sample_id,batch_id,synthetic_ssc_proxy\nb,B,11\na,A,12\n")
        self.path = data / "spectra.csv"
        self.table = "sample_id,wavelength_nm,reflectance\na,510,0.3\na,500,0.4\nb,500,0.1\nb,510,0.2\n"
        self.path.write_text(self.table)

    def test_preserves_sample_order_and_channel(self):
        result = spectrum_from_run(self.root)
        self.assertEqual(result.metadata["quantity"], "synthetic_reflectance")
        self.assertEqual(result.sample_ids, ("b", "a"))
        self.assertEqual(result.X.tolist(), [[0.1, 0.2], [0.4, 0.3]])
        self.assertEqual(result.y.tolist(), [11, 12])
        with self.assertRaisesRegex(ValueError, "detector_reflectance"):
            spectrum_from_run(self.root, quantity="detector_reflectance")

    def test_rejects_ambiguous_or_incomplete_matrix(self):
        for table, problem in [
            (self.table + "a,500,0.9\n", "duplicate"),
            (self.table.replace("a,500,0.4\n", ""), "missing"),
            (self.table + "c,500,0.9\n", "unknown"),
            (self.table.replace("reflectance", "detected_reflectance"), "reflectance"),
            (self.table.replace("0.3", "nan"), "finite"),
        ]:
            with self.subTest(problem=problem):
                self.path.write_text(table)
                with self.assertRaisesRegex(ValueError, problem):
                    spectrum_from_run(self.root)

    def test_partial_labels_stay_readable_and_cannot_train(self):
        from fruitsim_ml.workflow import run_workflow_from_run
        path = self.root / "data/samples.csv"
        path.write_text("sample_id,batch_id,synthetic_ssc_proxy\nb,B,\na,A,12\n")
        data = spectrum_from_run(self.root)
        self.assertIsNone(data.y)
        self.assertEqual(data.metadata["target_status"], "partial")
        with self.assertRaisesRegex(ValueError, "partial"):
            run_workflow_from_run(self.root, self.root / "experiment")
        self.assertFalse((self.root / "experiment").exists())

    def test_does_not_treat_proxy_as_measured_brix(self):
        path = self.root / "data/samples.csv"
        path.write_text("sample_id,batch_id,ssc_brix\nb,B,11\na,A,12\n")
        with self.assertRaisesRegex(ValueError, "ssc_brix"):
            spectrum_from_run(self.root)

    def test_duplicate_header_and_unregistered_source_rejected(self):
        self.path.write_text(self.table.replace("reflectance", "reflectance,reflectance"))
        with self.assertRaisesRegex(ValueError, "duplicate column"):
            spectrum_from_run(self.root)
        self.path.write_text(self.table)
        (self.root / "manifest.json").write_text('{"source_type":"ambiguous"}')
        with self.assertRaisesRegex(ValueError, "source_type"):
            spectrum_from_run(self.root)

    def test_repeated_label_conflict_is_reported(self):
        self.path.write_text("sample_id,wavelength_nm,reflectance,synthetic_ssc_proxy\n"
                             "a,500,0.3,13\nb,500,0.2,11\n")
        with self.assertRaisesRegex(ValueError, "mismatch for"):
            spectrum_from_run(self.root)
