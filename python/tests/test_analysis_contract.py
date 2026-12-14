"""Checks independent of the frozen ML score and of real instrument data."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pandas as pd
from sklearn.cross_decomposition import PLSRegression
from sklearn.model_selection import GroupKFold

from fruitsim_ml.data import generate_synthetic_golden_delicious, validate_dataset
from fruitsim_ml.preprocessing import savgol_smooth, smooth, snv, snv_statistics
from fruitsim_ml.train import rank_by_cv
from fruitsim_ml.workflow import (
    ExperimentRun, MethodSpec, PipelineDefinition, PipelineEngine, SpectrumSet, Stage,
    run_preprocessing_comparison,
)


def matrix():
    rng = np.random.default_rng(47)
    x = rng.normal(size=(30, 21))
    return SpectrumSet(x, np.arange(500, 521), tuple(map(str, range(30))),
                       x[:, 8] - 0.5 * x[:, 15] + rng.normal(size=30),
                       {"groups": np.repeat(np.arange(6), 5), "source_type": "synthetic_math",
                        "target_name": "synthetic_ssc_proxy"})


class AnalysisContractTests(unittest.TestCase):
    def test_snv_training_and_teaching_are_identical(self):
        for x in (np.ones((1, 3)), np.array([[1., 2., 8.]]), matrix().X):
            spec = SpectrumSet(x, np.arange(x.shape[1]), tuple(map(str, range(len(x)))))
            stage, = run_preprocessing_comparison(spec, [["snv"]])
            values, means, scales = snv_statistics(x)
            expected = x.std(axis=1)
            expected[expected == 0] = 1
            np.testing.assert_array_equal(means[:, 0], x.mean(axis=1))
            np.testing.assert_array_equal(scales[:, 0], expected)
            np.testing.assert_array_equal(snv(x), (x - means) / scales)
            np.testing.assert_array_equal(stage.output.X, values)
            state, = stage.intermediate_states
            self.assertEqual(state.event, "show_formula")
            np.testing.assert_array_equal(state.arrays["sample_std"], expected)
            np.testing.assert_array_equal(state.arrays["normalized"], values)

    def test_training_short_sg_and_strict_workflow(self):
        x = matrix().X
        np.testing.assert_array_equal(savgol_smooth(x[:, :4]), x[:, :4])
        np.testing.assert_array_equal(savgol_smooth(x[:, :6]), smooth(x[:, :6], 5, 2))
        with self.assertRaisesRegex(ValueError, "exceeds"):
            smooth(x[:, :6], 9, 2)

    def test_every_cars_score_uses_exact_current_columns(self):
        data = matrix()
        fit = np.arange(25)
        analysis, stage = PipelineEngine()._stage_run(
            Stage.FEATURE_ANALYSIS, [MethodSpec("cars", {"pls_components": 2})],
            data, {"fit_indices": fit.tolist()}, 7, "x", "cars",
        )
        self.assertGreater(len(stage.intermediate_states), 1)
        scores = []
        for state in stage.intermediate_states:
            current = state.arrays["current_indices"]
            x, y = data.X[fit][:, current], data.y[fit]
            predicted = np.empty_like(y)
            for train, valid in GroupKFold(5).split(x, groups=data.metadata["groups"][fit]):
                pls = PLSRegression(n_components=2, max_iter=1000).fit(x[train], y[train])
                predicted[valid] = pls.predict(x[valid]).reshape(-1)
            score = np.sqrt(np.mean((predicted - y) ** 2))
            self.assertAlmostEqual(score, state.values["rmsecv"], places=12)
            scores.append(score)
        best = stage.intermediate_states[np.argmin(scores)]
        np.testing.assert_array_equal(analysis.selected_indices, best.arrays["current_indices"])

    def test_old_v3_replay_isolated_from_new_scores(self):
        data = matrix()
        engine = PipelineEngine()
        spec = MethodSpec("cars", {"cv_scope": "legacy_full"})
        old = engine.execute(data, "old", "test", 87, PipelineDefinition(feature_analysis=(spec,)))
        saved = old.to_dict()
        for key in ("parameters", "resolved_parameters"):
            saved["pipeline_definition"]["feature_analysis"][0][key].pop("cv_scope")
        loaded = ExperimentRun.from_dict(json.loads(json.dumps(saved)))
        replay = engine.replay(loaded, data)
        self.assertEqual(replay.final_metrics.to_dict(), old.final_metrics.to_dict())
        self.assertEqual(replay.stage_runs[2].output.metadata["cv_scope"], "legacy_full")
        new = engine.execute(data, "current", "test", 87, PipelineDefinition(feature_analysis=("cars",)))
        self.assertNotEqual(replay.stage_runs[2].cache_key, new.stage_runs[2].cache_key)
        self.assertEqual(new.stage_runs[2].output.metadata["cv_scope"], "current")

    def test_bad_targets_and_groups_fail_before_preprocessing(self):
        for changes, error in [
            ({"groups": np.ones(30)}, "groups"),
            ({"groups": [1, 2]}, "groups"),
            ({"groups": np.arange(30) % 2}, "groups"),
            ({"source_type": "synthetic_physics"}, "target"),
            ({"target_name": "ssc_brix"}, "proxy"),
            ({"fruit_ids": ["same"] * 30}, "crosses groups"),
        ]:
            data = matrix().copy(**changes)
            engine = PipelineEngine()
            with patch.object(engine, "_stage_run", side_effect=AssertionError("too late")):
                with self.assertRaisesRegex(ValueError, error):
                    engine.execute(data, "bad", "test", 1)
        data = matrix()
        data.y[3] = np.inf
        with self.assertRaisesRegex(ValueError, "finite"):
            PipelineEngine().execute(data, "bad", "test", 1)

    def test_cv_ranking_is_deterministic_and_holdout_blind(self):
        candidates = [{"run_id": "b", "rmsecv": 1, "rmsep": 0},
                      {"run_id": "a", "rmsecv": 1, "rmsep": 10},
                      {"run_id": "c", "rmsecv": 2, "rmsep": 0}]
        self.assertEqual(rank_by_cv(candidates)[0]["run_id"], "a")
        self.assertEqual(rank_by_cv(candidates), rank_by_cv(candidates[::-1]))

    def test_legacy_long_table_rejects_conflicts_and_grid_drift(self):
        with tempfile.TemporaryDirectory() as directory:
            path = generate_synthetic_golden_delicious(Path(directory) / "data.csv", 12, 3)
            source = pd.read_csv(path)
            for field, value, error in (("batch_id", "other", "batch_id"),
                                        ("ssc_brix", 200, "ssc_brix"),
                                        ("wavelength_nm", 901.25, "grid")):
                table = source.copy()
                table.loc[0, field] = value
                table.to_csv(path, index=False)
                with self.assertRaisesRegex(ValueError, error):
                    validate_dataset(path)
