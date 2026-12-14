"""Pickle-safe spectral preprocessing functions."""

from __future__ import annotations

import numpy as np
from scipy.signal import savgol_filter


def snv_statistics(values: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Return normalized rows, row means and safe population scales (ddof=0)."""
    values = np.asarray(values)
    if values.ndim != 2 or not values.shape[1]:
        raise ValueError("SNV requires a matrix with at least one wavelength")
    means = values.mean(axis=1, keepdims=True)
    scales = values.std(axis=1, keepdims=True)
    scales[scales == 0.0] = 1.0
    return (values - means) / scales, means, scales


def snv(values: np.ndarray) -> np.ndarray:
    return snv_statistics(values)[0]


def smooth(values: np.ndarray, window: int, polyorder: int) -> np.ndarray:
    """Explicit workflow parameters are strict. Only the training preset shrinks."""
    if window > values.shape[1]:
        raise ValueError("Savitzky-Golay window_length exceeds feature count")
    if window < 3 or window % 2 == 0 or not 0 <= polyorder < window:
        raise ValueError("Expected an odd window >= 3 and 0 <= polyorder < window")
    return savgol_filter(values, window_length=window, polyorder=polyorder, axis=1)


def savgol_smooth(values: np.ndarray) -> np.ndarray:
    window = nine_or_largest_odd(values.shape[1])
    if window < 5:
        return values.copy()
    return smooth(values, window, 2)


def savgol_derivative(values: np.ndarray) -> np.ndarray:
    window = nine_or_largest_odd(values.shape[1])
    if window < 5:
        return np.gradient(values, axis=1)
    return savgol_filter(values, window_length=window, polyorder=2, deriv=1, axis=1)


def nine_or_largest_odd(width: int) -> int:
    return min(9, width if width % 2 else width - 1)
