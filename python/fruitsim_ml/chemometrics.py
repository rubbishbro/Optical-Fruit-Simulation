"""Numerical methods operating on arrays. No file access, UI or workflow state."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from sklearn.cross_decomposition import PLSRegression
from sklearn.decomposition import PCA
from sklearn.metrics import mean_squared_error
from sklearn.preprocessing import StandardScaler

from .supervision import folds


@dataclass(frozen=True)
class Projection:
    centered: np.ndarray
    scores: np.ndarray
    loadings: np.ndarray
    variance: np.ndarray


def project_pca(X, fit, requested, seed):
    center = StandardScaler(with_std=False)
    centered_fit = center.fit_transform(X[fit])
    centered_all = center.transform(X)
    model = PCA(n_components=min(requested, X.shape[1], len(fit)), random_state=seed)
    model.fit(centered_fit)
    return Projection(centered_all, model.transform(centered_all), model.components_.T,
                      model.explained_variance_ratio_)


def _pls(X, y, requested):
    components = max(1, min(requested, X.shape[1], len(X) - 1))
    model = PLSRegression(n_components=components, scale=True, max_iter=1000)
    model.fit(X, y)
    return model


def _cross_validate(X, y, components, splits):
    predictions = np.empty(len(y), dtype=float)
    errors = []
    for train, valid in splits:
        model = _pls(X[train], y[train], components)
        predictions[valid] = np.asarray(model.predict(X[valid])).reshape(-1)
        errors.append(float(np.sqrt(mean_squared_error(y[valid], predictions[valid]))))
    return predictions, errors


@dataclass(frozen=True)
class CarsStep:
    current: np.ndarray
    retained: np.ndarray
    coefficients: np.ndarray
    ranking_rows: np.ndarray
    rmsecv: float


def cars_steps(X, y, groups, *, iterations, min_features, decay, pls_components, seed,
               cv_scope="current"):
    """Yield calibration-only selection diagnostics. Rows refer to the supplied X."""
    if cv_scope not in {"current", "legacy_full"}:
        raise ValueError("CARS cv_scope must be current or legacy_full")
    rng = np.random.default_rng(seed)
    current = np.arange(X.shape[1])
    for iteration in range(iterations):
        splits = folds(len(y), groups, seed + iteration)
        # P3g and earlier evaluated the full matrix even after deleting features.
        matrix = X if cv_scope == "legacy_full" else X[:, current]
        components = min(pls_components, len(current))
        prediction, _ = _cross_validate(matrix, y, components, splits)
        rmsecv = float(np.sqrt(mean_squared_error(y, prediction)))
        size = int(np.ceil(len(y) * 0.8))
        rows = np.sort(rng.choice(len(y), size=size, replace=False))
        if cv_scope == "legacy_full":
            # Keep the original component cap for old small-calibration experiments.
            model = PLSRegression(n_components=min(components, len(y) - 1), scale=True, max_iter=1000)
            model.fit(X[rows][:, current], y[rows])
        else:
            model = _pls(X[rows][:, current], y[rows], components)
        coefficients = np.abs(np.asarray(model.coef_).reshape(-1))
        count = max(min_features, int(np.ceil(len(current) * decay)))
        ranking = np.argsort(-coefficients, kind="stable")
        retained = np.sort(current[ranking[:count]])
        yield CarsStep(current, retained, coefficients, rows, rmsecv)
        if len(retained) <= min_features:
            break
        current = retained


@dataclass(frozen=True)
class PlsFit:
    prediction: np.ndarray
    coefficients: np.ndarray
    scores: np.ndarray
    components: int
    cv_rmse: float


def fit_plsr(X, y, fit, groups, requested, seed):
    splits = folds(len(fit), groups, seed)
    X_train, y_train = X[fit], y[fit]
    model = _pls(X_train, y_train, requested)
    _, errors = _cross_validate(X_train, y_train, model.n_components, splits)
    return PlsFit(np.asarray(model.predict(X)).reshape(-1), np.asarray(model.coef_).reshape(-1),
                  np.asarray(model.transform(X)), model.n_components, float(np.mean(errors)))
