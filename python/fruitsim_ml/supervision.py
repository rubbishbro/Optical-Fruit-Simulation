"""Eligibility and row partition checks shared by selection and regression."""

from __future__ import annotations

import numpy as np
from sklearn.model_selection import GroupKFold, KFold


def check_labels(values) -> np.ndarray | None:
    metadata = values.metadata
    if values.y is None:
        status = metadata.get("target_status", "not_available")
        raise ValueError(f"Missing target labels ({status}): unlabelled spectra cannot train a supervised model")
    if np.shape(values.y) != (len(values.sample_ids),) or not np.isfinite(values.y).all():
        raise ValueError("Expected one finite target value per measurement")
    source, target = metadata.get("source_type"), metadata.get("target_name")
    if source == "synthetic_physics" or metadata.get("target_status") in {"partial", "not_available"}:
        raise ValueError("No verified target labels for this spectrum source")
    if source in {"synthetic_math", "SYNTHETIC_TEACHING"} and target != "synthetic_ssc_proxy":
        raise ValueError("Synthetic spectra require synthetic_ssc_proxy, not measured SSC labels")
    if source in {"real_measurement", "experimental"} and target != "ssc_brix":
        raise ValueError("Measured spectra require ssc_brix labels")
    if len(values.sample_ids) < 4:
        raise ValueError("Insufficient samples for holdout and cross-validation (at least 4 required)")
    fruits = metadata.get("fruit_ids", values.sample_ids)
    if len(fruits) != len(values.sample_ids):
        raise ValueError("fruit_ids must have one value per measurement")
    groups = metadata.get("groups")
    if groups is None:
        if len(set(fruits)) == len(fruits) and len(set(values.sample_ids)) == len(values.sample_ids):
            return None
        groups = fruits
    groups = np.asarray(groups)
    if groups.shape != (len(values.sample_ids),):
        raise ValueError("groups must have one value per measurement")
    for identifiers in (values.sample_ids, fruits):
        owners = {}
        for key, group in zip(identifiers, groups):
            invalid = isinstance(group, (float, np.floating)) and not np.isfinite(group)
            if group is None or not str(group).strip() or invalid:
                raise ValueError(f"Missing group for sample {key}")
            if owners.setdefault(key, group) != group:
                raise ValueError(f"Repeated sample {key} crosses groups")
    return groups


def split_supervised(spectrum, seed: int) -> tuple[np.ndarray, np.ndarray, str]:
    groups = check_labels(spectrum)
    rng = np.random.default_rng(seed)
    rows = np.arange(len(spectrum.sample_ids))
    if groups is None:
        valid = np.sort(rng.permutation(len(rows))[:max(1, len(rows) // 4)])
    else:
        unique = np.unique(groups)
        if len(unique) < 3:
            raise ValueError("Insufficient groups: need a holdout and at least two calibration groups")
        chosen = rng.choice(unique, size=int(np.ceil(len(unique) * 0.25)), replace=False)
        valid = np.flatnonzero(np.isin(groups, chosen))
    fit = np.setdiff1d(rows, valid)
    # Check fold feasibility before running preprocessing, PCA or any estimator.
    folds(len(fit), None if groups is None else groups[fit], seed)
    return fit, valid, "held_out_rows" if groups is None else "held_out_groups"


def row_indices(indices, count: int, name: str) -> np.ndarray:
    rows = np.asarray(indices)
    if (rows.ndim != 1 or not len(rows) or rows.dtype.kind not in "iu"
            or np.any(rows < 0) or np.any(rows >= count) or len(np.unique(rows)) != len(rows)):
        raise ValueError(f"{name} must contain distinct, valid, non-empty row indices")
    return rows.astype(int)


def calibration_groups(values, fit, validation=None):
    groups = check_labels(values)
    if validation is not None:
        if np.intersect1d(fit, validation).size:
            raise ValueError("fit_indices and validation_indices must be disjoint")
        if groups is not None and np.intersect1d(groups[fit], groups[validation]).size:
            raise ValueError("Calibration and validation groups overlap")
    return None if groups is None else groups[fit]


def folds(count: int, groups: np.ndarray | None, seed: int) -> list[tuple[np.ndarray, np.ndarray]]:
    if count < 3:
        raise ValueError("Insufficient calibration samples for PLS cross-validation")
    if groups is None:
        splitter = KFold(n_splits=min(5, count), shuffle=True, random_state=seed)
    else:
        n = len(np.unique(groups))
        if n < 2:
            raise ValueError("Insufficient calibration groups for grouped cross-validation")
        splitter = GroupKFold(n_splits=min(5, n))
    splits = list(splitter.split(np.arange(count), groups=groups))
    if any(len(train) < 2 for train, _ in splits):
        raise ValueError("Insufficient samples: each PLS training fold needs at least two rows")
    return splits
