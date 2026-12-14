"""Typed stage inputs, outputs and JSON array encoding."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from pathlib import Path
from typing import Any, Mapping, Sequence

import numpy as np


class Stage(str, Enum):
    DATA_INSPECTION = "data_inspection"
    PREPROCESSING = "preprocessing"
    FEATURE_ANALYSIS = "feature_analysis"
    FEATURE_SELECTION = "feature_selection"
    MODELING = "modeling"
    RESULTS = "results"


class DataKind(str, Enum):
    SPECTRUM_SET = "spectrum_set"
    LATENT_FEATURE_SET = "latent_feature_set"
    FEATURE_ANALYSIS = "feature_analysis"
    SELECTED_FEATURE_SET = "selected_feature_set"
    MODEL_RESULT = "model_result"

def _json_value(value: Any) -> Any:
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, np.ndarray):
        return {
            "__ndarray__": value.tolist(),
            "dtype": str(value.dtype),
            "shape": list(value.shape),
        }
    if isinstance(value, np.generic):
        return value.item()
    if isinstance(value, Path):
        return str(value)
    if isinstance(value, Mapping):
        return {str(key): _json_value(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_value(item) for item in value]
    return value


def _from_json_value(value: Any) -> Any:
    if isinstance(value, dict) and "__ndarray__" in value:
        return np.asarray(value["__ndarray__"], dtype=value.get("dtype"))
    if isinstance(value, dict):
        return {key: _from_json_value(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_from_json_value(item) for item in value]
    return value


def _matrix_shape(matrix: np.ndarray, names: Sequence[str], sample_ids: Sequence[str]) -> None:
    if matrix.ndim != 2:
        raise ValueError("feature matrix must be two-dimensional")
    if matrix.shape[1] != len(names):
        raise ValueError("feature name count does not match matrix width")
    if matrix.shape[0] != len(sample_ids):
        raise ValueError("sample id count does not match matrix height")
    if not np.isfinite(matrix).all():
        raise ValueError("feature matrix contains non-finite values")


@dataclass
class SpectrumSet:
    X: np.ndarray
    wavelengths: np.ndarray
    sample_ids: tuple[str, ...]
    y: np.ndarray | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    kind: DataKind = field(default=DataKind.SPECTRUM_SET, init=False)

    def __post_init__(self) -> None:
        self.X = np.asarray(self.X, dtype=float)
        self.wavelengths = np.asarray(self.wavelengths, dtype=float)
        self.sample_ids = tuple(str(item) for item in self.sample_ids)
        if self.X.ndim != 2 or self.X.shape[1] != len(self.wavelengths):
            raise ValueError("SpectrumSet X must have one column per wavelength")
        if self.X.shape[0] != len(self.sample_ids):
            raise ValueError("SpectrumSet X must have one row per sample id")
        if not np.isfinite(self.X).all() or not np.isfinite(self.wavelengths).all():
            raise ValueError("SpectrumSet contains non-finite values")
        if self.y is not None:
            self.y = np.asarray(self.y, dtype=float)
            if self.y.shape != (self.X.shape[0],):
                raise ValueError("SpectrumSet y must have one value per sample")
        self.metadata = dict(self.metadata)

    @property
    def feature_names(self) -> tuple[str, ...]:
        return tuple(f"wavelength_{value:g}nm" for value in self.wavelengths)

    def copy(self, X: np.ndarray | None = None, **metadata: Any) -> "SpectrumSet":
        merged = dict(self.metadata)
        merged.update(metadata)
        return SpectrumSet(
            self.X.copy() if X is None else np.asarray(X),
            self.wavelengths.copy(),
            self.sample_ids,
            None if self.y is None else self.y.copy(),
            merged,
        )

    @property
    def computational_metadata(self) -> dict[str, Any]:
        """Metadata that is allowed to affect numerical execution and caching.

        ``metadata["display"]`` is deliberately excluded.  Existing top-level
        fields remain computational for backward compatibility, while new
        callers should put presentation-only labels under ``display``.
        """
        return {key: value for key, value in self.metadata.items() if key != "display"}

    @property
    def display_metadata(self) -> dict[str, Any]:
        value = self.metadata.get("display", {})
        return dict(value) if isinstance(value, Mapping) else {}


@dataclass
class LatentFeatureSet:
    X: np.ndarray
    feature_names: tuple[str, ...]
    sample_ids: tuple[str, ...]
    y: np.ndarray | None = None
    metadata: dict[str, Any] = field(default_factory=dict)
    loadings: np.ndarray | None = None

    kind: DataKind = field(default=DataKind.LATENT_FEATURE_SET, init=False)

    def __post_init__(self) -> None:
        self.X = np.asarray(self.X, dtype=float)
        self.feature_names = tuple(str(item) for item in self.feature_names)
        self.sample_ids = tuple(str(item) for item in self.sample_ids)
        _matrix_shape(self.X, self.feature_names, self.sample_ids)
        if self.y is not None:
            self.y = np.asarray(self.y, dtype=float)
            if self.y.shape != (self.X.shape[0],):
                raise ValueError("LatentFeatureSet y must have one value per sample")
        if self.loadings is not None:
            self.loadings = np.asarray(self.loadings, dtype=float)
        self.metadata = dict(self.metadata)


@dataclass
class SelectedFeatureSet:
    X: np.ndarray
    feature_names: tuple[str, ...]
    selected_indices: np.ndarray
    sample_ids: tuple[str, ...]
    y: np.ndarray | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    kind: DataKind = field(default=DataKind.SELECTED_FEATURE_SET, init=False)

    def __post_init__(self) -> None:
        self.X = np.asarray(self.X, dtype=float)
        self.feature_names = tuple(str(item) for item in self.feature_names)
        self.selected_indices = np.asarray(self.selected_indices, dtype=int)
        self.sample_ids = tuple(str(item) for item in self.sample_ids)
        _matrix_shape(self.X, self.feature_names, self.sample_ids)
        if len(self.selected_indices) != self.X.shape[1]:
            raise ValueError("selected_indices must match selected matrix width")
        if self.y is not None:
            self.y = np.asarray(self.y, dtype=float)
            if self.y.shape != (self.X.shape[0],):
                raise ValueError("SelectedFeatureSet y must have one value per sample")
        self.metadata = dict(self.metadata)


@dataclass
class FeatureAnalysisResult:
    method_id: str
    source: SpectrumSet | LatentFeatureSet
    feature_names: tuple[str, ...]
    selected_indices: np.ndarray | None = None
    scores: np.ndarray | None = None
    loadings: np.ndarray | None = None
    statistics: dict[str, Any] = field(default_factory=dict)
    metadata: dict[str, Any] = field(default_factory=dict)

    kind: DataKind = field(default=DataKind.FEATURE_ANALYSIS, init=False)

    def __post_init__(self) -> None:
        self.feature_names = tuple(str(item) for item in self.feature_names)
        if self.selected_indices is not None:
            self.selected_indices = np.asarray(self.selected_indices, dtype=int)
        if self.scores is not None:
            self.scores = np.asarray(self.scores, dtype=float)
        if self.loadings is not None:
            self.loadings = np.asarray(self.loadings, dtype=float)
        self.statistics = dict(self.statistics)
        self.metadata = dict(self.metadata)


@dataclass
class PredictionSet:
    sample_ids: tuple[str, ...]
    y_true: np.ndarray
    y_pred: np.ndarray
    residuals: np.ndarray
    split: tuple[str, ...]
    fold_ids: tuple[int, ...] = ()
    metadata: dict[str, Any] = field(default_factory=dict)

    def __post_init__(self) -> None:
        self.sample_ids = tuple(str(item) for item in self.sample_ids)
        self.y_true = np.asarray(self.y_true, dtype=float)
        self.y_pred = np.asarray(self.y_pred, dtype=float)
        self.residuals = np.asarray(self.residuals, dtype=float)
        self.split = tuple(str(item) for item in self.split)
        if not (len(self.sample_ids) == len(self.y_true) == len(self.y_pred) == len(self.residuals) == len(self.split)):
            raise ValueError("PredictionSet columns must have equal length")
        if not self.fold_ids:
            self.fold_ids = tuple(-1 for _ in self.sample_ids)
        if len(self.fold_ids) != len(self.sample_ids):
            raise ValueError("fold_ids must match prediction rows")
        self.metadata = dict(self.metadata)

    def view(self, split_name: str) -> "PredictionSet":
        indices = np.asarray([index for index, name in enumerate(self.split) if name == split_name], dtype=int)
        return PredictionSet(
            tuple(self.sample_ids[index] for index in indices),
            self.y_true[indices],
            self.y_pred[indices],
            self.residuals[indices],
            tuple(self.split[index] for index in indices),
            tuple(self.fold_ids[index] for index in indices),
            {**self.metadata, "view_split": split_name},
        )

    def calibration_view(self) -> "PredictionSet":
        return self.view("calibration")

    def validation_view(self) -> "PredictionSet":
        return self.view("validation")


@dataclass
class EvaluationResult:
    rmse: float
    mae: float
    r2: float
    sample_count: int
    feature_count: int
    cv_rmse: float | None = None
    bias: float = 0.0
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return _json_value({
            "rmse": self.rmse,
            "mae": self.mae,
            "r2": self.r2,
            "sample_count": self.sample_count,
            "feature_count": self.feature_count,
            "cv_rmse": self.cv_rmse,
            "bias": self.bias,
            "metadata": self.metadata,
        })


@dataclass
class ModelResult:
    method_id: str
    predictions: PredictionSet
    evaluation: EvaluationResult
    model_metadata: dict[str, Any] = field(default_factory=dict)

    kind: DataKind = field(default=DataKind.MODEL_RESULT, init=False)


@dataclass
class IntermediateState:
    name: str
    kind: str
    event: str
    arrays: dict[str, np.ndarray] = field(default_factory=dict)
    values: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return _json_value({
            "name": self.name,
            "kind": self.kind,
            "event": self.event,
            "arrays": self.arrays,
            "values": self.values,
        })

    @classmethod
    def from_dict(cls, document: Mapping[str, Any]) -> "IntermediateState":
        return cls(
            str(document["name"]),
            str(document["kind"]),
            str(document["event"]),
            {key: _from_json_value(value) for key, value in document.get("arrays", {}).items()},
            _from_json_value(document.get("values", {})),
        )


@dataclass
class MethodExecutionResult:
    output: Any
    metrics: dict[str, Any] = field(default_factory=dict)
    intermediate_states: list[IntermediateState] = field(default_factory=list)
    metadata: dict[str, Any] = field(default_factory=dict)
