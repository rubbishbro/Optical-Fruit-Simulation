"""Adapt numerical results to the existing v3 teaching events."""

from .workflow_types import IntermediateState


def cars_iteration(number, step, fit):
    return IntermediateState(
        f"cars_iteration_{number}", "feature_selection", "remove_features",
        {"current_indices": step.current.copy(), "retained_indices": step.retained.copy(),
         "coefficients": step.coefficients.copy()},
        {"iteration": number, "rmsecv": step.rmsecv, "feature_count": len(step.retained),
         "ranking_fit_indices": fit[step.ranking_rows].tolist()},
    )


def raw(output):
    return IntermediateState("raw", "spectrum", "morph_curve", {"spectrum": output.X.copy()})


def snv(values, means, scales, normalized):
    return IntermediateState(
        "snv_normalization", "spectrum", "show_formula",
        {"raw": values.X.copy(), "sample_mean": means.reshape(-1), "sample_std": scales.reshape(-1), "normalized": normalized.copy()},
        {"formula": "(x - mean(x)) / std(x)"},
    )


def savgol(values, smoothed, window, polyorder):
    return IntermediateState(
        "savgol_smoothing", "spectrum", "morph_curve",
        {"raw": values.X.copy(), "smoothed": smoothed.copy()},
        {"window_length": window, "polyorder": polyorder},
    )


def pca(projection, scores):
    return IntermediateState(
        "pca_projection", "latent_features", "project_points",
        {"centered_X": projection.centered.copy(), "scores": scores.copy(), "loadings": projection.loadings.copy()},
        {"explained_variance_ratio": projection.variance.tolist()},
    )


def cars_select(indices, output):
    return IntermediateState(
        "selected_wavelengths", "feature_selection", "select_features",
        {"selected_indices": indices.copy()},
        {"selected_feature_names": list(output.feature_names)},
    )


def plsr(model, coefficient_source_indices, predictions, fit, validation):
    x_scores_all = model.scores
    x_scores_calibration = x_scores_all[fit]
    prediction, residual = predictions.y_pred, predictions.residuals
    score_sample_ids_all = predictions.sample_ids
    calibration_sample_ids = [score_sample_ids_all[i] for i in fit]
    components = model.components
    return IntermediateState(
        "plsr_fit", "model", "connect_feature_to_prediction",
        {
            "scores": x_scores_all.copy(),
            "scores_calibration": x_scores_calibration.copy(),
            "coefficients": model.coefficients.copy(),
            "coefficient_source_indices": coefficient_source_indices.copy(),
            "predictions": prediction.copy(),
            "residuals": residual.copy(),
        },
        {
            "n_components": components,
            "scores_sample_ids": list(score_sample_ids_all),
            "calibration_sample_ids": list(calibration_sample_ids),
            "fit_indices": fit.tolist(),
            "validation_indices": validation.tolist(),
        },
    )


def inspect(values, statistics):
    return IntermediateState(
        "dataset_snapshot", "data", "highlight_sample", {"spectrum": values.X.copy()}, statistics,
    )


def summarize_results(validation, summary):
    return IntermediateState(
        "experiment_summary", "results", "show_residual",
        {"y_true": validation.y_true.copy(), "y_pred": validation.y_pred.copy(), "residuals": validation.residuals.copy()},
        {**summary.to_dict(), "default_prediction_view": "validation"},
    )
