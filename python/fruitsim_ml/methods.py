"""Built-in workflow adapters and method registration."""

from __future__ import annotations

from typing import Any, Mapping

import numpy as np
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

from . import teaching
from .chemometrics import cars_steps, fit_plsr, project_pca
from .method_specs import Method, MethodRegistry, ParameterDefinition
from .preprocessing import smooth, snv_statistics
from .supervision import calibration_groups, row_indices
from .workflow_types import (
    DataKind, EvaluationResult, FeatureAnalysisResult, LatentFeatureSet, MethodExecutionResult,
    ModelResult, PredictionSet, SelectedFeatureSet, SpectrumSet, Stage,
)


def _copy_spectrum(values: SpectrumSet, *, method_id: str, X: np.ndarray | None = None) -> SpectrumSet:
    return values.copy(
        X=X,
        preprocessing_chain=[*values.metadata.get("preprocessing_chain", []), method_id],
    )


def _fit_indices(parameters: Mapping[str, Any], count: int) -> np.ndarray:
    return row_indices(parameters.get("fit_indices", np.arange(count)), count, "fit_indices")


def _raw(values: Any, parameters: Mapping[str, Any], seed: int) -> MethodExecutionResult:
    if not isinstance(values, SpectrumSet):
        raise TypeError("Raw expects SpectrumSet")
    output = _copy_spectrum(values, method_id="raw")
    return MethodExecutionResult(
        output,
        metrics={"sample_count": len(output.sample_ids), "feature_count": output.X.shape[1]},
        intermediate_states=[teaching.raw(output)],
    )


def _snv(values: Any, parameters: Mapping[str, Any], seed: int) -> MethodExecutionResult:
    if not isinstance(values, SpectrumSet):
        raise TypeError("SNV expects SpectrumSet")
    normalized, means, scales = snv_statistics(values.X)
    output = _copy_spectrum(values, X=normalized, method_id="snv")
    return MethodExecutionResult(
        output,
        metrics={"mean_before": float(np.mean(means)), "std_before": float(np.mean(scales))},
        intermediate_states=[teaching.snv(values, means, scales, normalized)],
    )


def _savgol(values: Any, parameters: Mapping[str, Any], seed: int) -> MethodExecutionResult:
    if not isinstance(values, SpectrumSet):
        raise TypeError("Savitzky-Golay expects SpectrumSet")
    window = int(parameters.get("window_length", 9))
    polyorder = int(parameters.get("polyorder", 2))
    smoothed = smooth(values.X, window, polyorder)
    output = _copy_spectrum(values, X=smoothed, method_id="savgol")
    return MethodExecutionResult(
        output,
        metrics={"window_length": window, "polyorder": polyorder},
        intermediate_states=[teaching.savgol(values, smoothed, window, polyorder)],
    )


def _pca(values: Any, parameters: Mapping[str, Any], seed: int) -> MethodExecutionResult:
    if not isinstance(values, SpectrumSet):
        raise TypeError("PCA expects SpectrumSet")
    fit = _fit_indices(parameters, values.X.shape[0])
    projection = project_pca(values.X, fit, int(parameters.get("n_components", 3)), seed)
    scores = projection.scores
    n_components = scores.shape[1]
    names = tuple(f"PC{index + 1}" for index in range(n_components))
    output = LatentFeatureSet(scores, names, values.sample_ids, values.y, dict(values.metadata), projection.loadings)
    output.metadata.update({"source_method": "pca", "fit_indices": fit.tolist()})
    analysis = FeatureAnalysisResult(
        "pca", output, names, scores=scores, loadings=projection.loadings,
        statistics={"explained_variance_ratio": projection.variance.tolist()},
        metadata={"fit_indices": fit.tolist(), "source_feature_count": values.X.shape[1]},
    )
    return MethodExecutionResult(
        analysis,
        metrics={"component_count": n_components, "explained_variance": float(np.sum(projection.variance))},
        intermediate_states=[teaching.pca(projection, scores)],
    )


def _validate_savgol_parameters(parameters: Mapping[str, Any]) -> None:
    window = int(parameters["window_length"])
    polyorder = int(parameters["polyorder"])
    if window % 2 == 0:
        raise ValueError("parameter window_length must be odd")
    if polyorder >= window:
        raise ValueError("parameter polyorder must be smaller than window_length")


def _validate_cars_parameters(parameters: Mapping[str, Any]) -> None:
    if parameters["cv_scope"] not in {"current", "legacy_full"}:
        raise ValueError("CARS cv_scope must be current or legacy_full")
    if not 0.0 < float(parameters["decay"]) <= 1.0:
        raise ValueError("parameter decay must be in (0, 1]")


def _cars(values: Any, parameters: Mapping[str, Any], seed: int) -> MethodExecutionResult:
    if not isinstance(values, SpectrumSet):
        raise TypeError("CARS analysis expects SpectrumSet")
    fit = _fit_indices(parameters, values.X.shape[0])
    groups = calibration_groups(values, fit)
    scope = parameters.get("cv_scope", "current")
    min_features = min(int(parameters.get("min_features", 8)), values.X.shape[1])
    steps = cars_steps(
        values.X[fit], values.y[fit], groups, seed=seed, cv_scope=scope,
        iterations=int(parameters.get("iterations", 6)), min_features=min_features,
        decay=float(parameters.get("decay", 0.72)), pls_components=int(parameters.get("pls_components", 5)),
    )
    best_rmse = float("inf")
    progression = []
    states = []
    for number, step in enumerate(steps, start=1):
        progression.append(step.rmsecv)
        if step.rmsecv <= best_rmse:
            best_rmse, best_indices = step.rmsecv, step.current
        states.append(teaching.cars_iteration(number, step, fit))
    analysis = FeatureAnalysisResult(
        "cars", values, values.feature_names, selected_indices=best_indices,
        statistics={"rmsecv_progression": progression, "best_rmsecv": best_rmse},
        metadata={
            "fit_indices": fit.tolist(),
            "iterations": len(progression),
            "cv_scope": scope,
            "min_features": min_features,
            "rmsecv_semantics": "internal_selection_heuristic_not_nested_cv",
        },
    )
    return MethodExecutionResult(
        analysis,
        metrics={"selected_features": int(len(best_indices)), "best_rmsecv": best_rmse},
        intermediate_states=states,
    )


def _cars_select(values: Any, parameters: Mapping[str, Any], seed: int) -> MethodExecutionResult:
    if not isinstance(values, FeatureAnalysisResult) or values.method_id != "cars":
        raise TypeError("CARS selection expects a CARS FeatureAnalysisResult")
    if values.selected_indices is None:
        raise ValueError("CARS analysis did not provide selected indices")
    source = values.source
    indices = values.selected_indices
    if not isinstance(source, (SpectrumSet, LatentFeatureSet)):
        raise TypeError("unsupported CARS source type")
    names = tuple(source.feature_names[index] for index in indices)
    output = SelectedFeatureSet(source.X[:, indices], names, indices, source.sample_ids,
                                source.y, dict(source.metadata))
    output.metadata.update({"selection_method": "cars", "selection_statistics": values.statistics})
    return MethodExecutionResult(
        output,
        metrics={"original_features": len(values.feature_names), "selected_features": len(indices)},
        intermediate_states=[teaching.cars_select(indices, output)],
    )


def _plsr(values: Any, parameters: Mapping[str, Any], seed: int) -> MethodExecutionResult:
    if not isinstance(values, SelectedFeatureSet):
        raise TypeError("PLSR expects SelectedFeatureSet")
    count = len(values.sample_ids)
    fit = _fit_indices(parameters, count)
    validation = row_indices(parameters.get("validation_indices", np.setdiff1d(np.arange(count), fit)),
                             count, "validation_indices")
    groups = calibration_groups(values, fit, validation)
    model = fit_plsr(values.X, values.y, fit, groups, int(parameters.get("n_components", 5)), seed)
    prediction, components = model.prediction, model.components
    split = np.asarray(["unused"] * len(values.sample_ids), dtype=object)
    split[fit] = "calibration"
    split[validation] = "validation"
    residual = prediction - values.y
    predictions = PredictionSet(
        values.sample_ids, values.y, prediction, residual, tuple(split),
        metadata={"model": "PLSR", "validation_indices": validation.tolist()},
    )
    evaluation = evaluate_predictions(predictions.validation_view(), values.X.shape[1], model.cv_rmse)
    evaluation.metadata.update(split="validation", fit_sample_count=int(len(fit)))
    x_scores_all = model.scores
    x_scores_calibration = x_scores_all[fit]
    coefficient_source_indices = np.asarray(values.selected_indices, dtype=int)
    score_sample_ids_all = tuple(values.sample_ids)
    calibration_sample_ids = tuple(values.sample_ids[index] for index in fit)
    return MethodExecutionResult(
        ModelResult(
            "plsr", predictions, evaluation,
            {
                "n_components": components,
                "coefficients": model.coefficients,
                "coefficient_source_indices": coefficient_source_indices.copy(),
                "x_scores_all": x_scores_all.copy(),
                "x_scores_calibration": x_scores_calibration.copy(),
                "x_score_sample_ids_all": score_sample_ids_all,
                "calibration_sample_ids": calibration_sample_ids,
                "fit_indices": fit.copy(),
                "validation_indices": validation.copy(),
            },
        ),
        metrics=evaluation.to_dict(),
        intermediate_states=[teaching.plsr(model, coefficient_source_indices, predictions, fit, validation)],
    )


def evaluate_predictions(predictions: PredictionSet, feature_count: int, cv_rmse: float | None = None) -> EvaluationResult:
    if len(predictions.sample_ids) == 0:
        raise ValueError("cannot evaluate an empty PredictionSet")
    return EvaluationResult(
        rmse=float(np.sqrt(mean_squared_error(predictions.y_true, predictions.y_pred))),
        mae=float(mean_absolute_error(predictions.y_true, predictions.y_pred)),
        r2=float(r2_score(predictions.y_true, predictions.y_pred)) if len(predictions.sample_ids) > 1 else 0.0,
        sample_count=len(predictions.sample_ids),
        feature_count=int(feature_count),
        cv_rmse=cv_rmse,
        bias=float(np.mean(predictions.y_pred - predictions.y_true)),
        metadata={"split": predictions.metadata.get("view_split", "all")},
    )


def _inspect(values: Any, parameters: Mapping[str, Any], seed: int) -> MethodExecutionResult:
    if not isinstance(values, SpectrumSet):
        raise TypeError("Data inspection expects SpectrumSet")
    groups = values.metadata.get("groups", [])
    statistics = {
        "sample_count": len(values.sample_ids),
        "feature_count": int(values.X.shape[1]),
        "wavelength_min_nm": float(values.wavelengths.min()),
        "wavelength_max_nm": float(values.wavelengths.max()),
        "group_count": int(len(set(groups))) if len(groups) else 0,
        "has_target": values.y is not None,
    }
    return MethodExecutionResult(values, metrics=statistics, intermediate_states=[teaching.inspect(values, statistics)])


def _summarize_results(values: Any, parameters: Mapping[str, Any], seed: int) -> MethodExecutionResult:
    if not isinstance(values, ModelResult):
        raise TypeError("Results summary expects ModelResult")
    validation = values.predictions.validation_view()
    summary = evaluate_predictions(validation, values.evaluation.feature_count, values.evaluation.cv_rmse)
    summary.metadata.update(values.evaluation.metadata)
    summary.metadata["split"] = "validation"
    return MethodExecutionResult(
        values,
        metrics=summary.to_dict(),
        intermediate_states=[teaching.summarize_results(validation, summary)],
    )


def build_default_registry() -> MethodRegistry:
    registry = MethodRegistry()
    registry.register(Method("data.inspect", "Data Inspection", Stage.DATA_INSPECTION, DataKind.SPECTRUM_SET, DataKind.SPECTRUM_SET, {}, _inspect))
    registry.register(Method("raw", "Raw passthrough", Stage.PREPROCESSING, DataKind.SPECTRUM_SET, DataKind.SPECTRUM_SET, {}, _raw))
    registry.register(Method("snv", "SNV", Stage.PREPROCESSING, DataKind.SPECTRUM_SET, DataKind.SPECTRUM_SET, {}, _snv))
    registry.register(Method(
        "savgol", "Savitzky–Golay", Stage.PREPROCESSING, DataKind.SPECTRUM_SET, DataKind.SPECTRUM_SET,
        {"window_length": ParameterDefinition(9, int, 3), "polyorder": ParameterDefinition(2, int, 0)},
        _savgol, parameter_validator=_validate_savgol_parameters,
    ))
    registry.register(Method(
        "pca", "PCA", Stage.FEATURE_ANALYSIS, DataKind.SPECTRUM_SET, DataKind.FEATURE_ANALYSIS,
        {"n_components": ParameterDefinition(3, int, 1)}, _pca,
        runtime_parameters=("fit_indices",),
    ))
    registry.register(Method(
        "cars", "CARS stability analysis", Stage.FEATURE_ANALYSIS, DataKind.SPECTRUM_SET, DataKind.FEATURE_ANALYSIS,
        {
            "iterations": ParameterDefinition(6, int, 1),
            "min_features": ParameterDefinition(8, int, 1),
            "decay": ParameterDefinition(0.72, (int, float)),
            "pls_components": ParameterDefinition(5, int, 1),
            "cv_scope": ParameterDefinition("current", str),
        },
        _cars,
        metadata={"metric_semantics": "internal_selection_heuristic_not_nested_cv"},
        runtime_parameters=("fit_indices",), seed_sensitive=True,
        parameter_validator=_validate_cars_parameters,
    ))
    registry.register(Method(
        "cars.select", "CARS selected wavelengths", Stage.FEATURE_SELECTION, DataKind.FEATURE_ANALYSIS, DataKind.SELECTED_FEATURE_SET,
        {}, _cars_select, metadata={"accepted_analysis_ids": ["cars"]},
    ))
    registry.register(Method(
        "plsr", "PLSR", Stage.MODELING, DataKind.SELECTED_FEATURE_SET, DataKind.MODEL_RESULT,
        {"n_components": ParameterDefinition(5, int, 1)}, _plsr,
        runtime_parameters=("fit_indices", "validation_indices"), seed_sensitive=True,
    ))
    registry.register(Method("results.summarize", "Experiment results summary", Stage.RESULTS, DataKind.MODEL_RESULT, DataKind.MODEL_RESULT, {}, _summarize_results))
    return registry
