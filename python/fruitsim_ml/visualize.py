"""Generate auditable static figures from a Fruitsim Run directory."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np

from .run_spectra import load_spectrum
from .workflow_types import SpectrumSet


def _save_figure(figure: Any, path: Path) -> None:
    figure.savefig(path, dpi=150, bbox_inches="tight")
    from matplotlib import pyplot as plt
    plt.close(figure)


def _build_physical_visualizations(
    output: Path, spectrum: SpectrumSet, plt: Any
) -> Path:
    wavelengths = spectrum.wavelengths
    detected = spectrum.X[0]
    manifest = spectrum.metadata
    diagnostics = spectrum.display_metadata
    depth = diagnostics["detected_penetration_mean_mm"]
    flesh_fraction = diagnostics["flesh_path_fraction"]
    accepted_counts = diagnostics["detected_photon_count"]
    figures: list[dict[str, Any]] = []

    figure, axis = plt.subplots(figsize=(10, 3.2))
    stages = ["C++ Monte Carlo", "Escape\nweight", "Detector\nfilter", "Run\nartifacts", "Unity\nviewer"]
    for index, stage in enumerate(stages):
        axis.text(index, 0.5, stage, ha="center", va="center", fontsize=10,
                  bbox={"boxstyle": "round,pad=0.55", "facecolor": "#edf7ed", "edgecolor": "#32733a"})
        if index < len(stages) - 1:
            axis.annotate("", xy=(index + 0.7, 0.5), xytext=(index + 0.3, 0.5),
                          arrowprops={"arrowstyle": "->", "color": "#566"})
    axis.set_xlim(-0.5, len(stages) - 0.5)
    axis.set_ylim(0, 1)
    axis.axis("off")
    figure.suptitle("Fruitsim physical result path — synthetic optical assumptions")
    path = output / "pipeline_path.png"
    _save_figure(figure, path)
    figures.append({"id": "pipeline_path", "path": path.name, "kind": "pipeline_graph"})

    figure, axis = plt.subplots(figsize=(8, 4.8))
    count_axis = axis.twinx()
    count_axis.bar(wavelengths, accepted_counts, width=44, alpha=0.22, color="#f28e2b",
                   label="Accepted contributions")
    axis.plot(wavelengths, detected, marker="o", linewidth=2.0, color="#1f77b4",
              label="Detected reflectance")
    axis.set(title="Detector response with sampling support", xlabel="Wavelength (nm)",
             ylabel="Detected reflectance (weight / launched photon)")
    count_axis.set_ylabel("Accepted contributions")
    count_axis.set_ylim(bottom=0)
    count_axis.locator_params(axis="y", integer=True)
    axis.grid(alpha=0.25)
    lines, labels = axis.get_legend_handles_labels()
    bars, bar_labels = count_axis.get_legend_handles_labels()
    axis.legend(lines + bars, labels + bar_labels, loc="best")
    path = output / "detector_spectrum.png"
    _save_figure(figure, path)
    figures.append({"id": "detector_spectrum", "path": path.name, "kind": "line_plot"})

    figure, axis = plt.subplots(figsize=(8, 4.8))
    fraction_axis = axis.twinx()
    axis.plot(wavelengths, depth, marker="s", linewidth=2.0, color="#f28e2b",
              label="Mean detected penetration depth")
    fraction_axis.plot(wavelengths, flesh_fraction, marker="o", linewidth=2.0, color="#2ca02c",
                       label="Flesh path fraction")
    axis.set(title="Detected sampling depth and tissue contribution", xlabel="Wavelength (nm)",
             ylabel="Mean detected penetration depth (mm)")
    fraction_axis.set_ylabel("Flesh path fraction")
    fraction_axis.set_ylim(0, 1)
    axis.grid(alpha=0.25)
    lines, labels = axis.get_legend_handles_labels()
    fraction_lines, fraction_labels = fraction_axis.get_legend_handles_labels()
    axis.legend(lines + fraction_lines, labels + fraction_labels, loc="best")
    path = output / "detector_path_statistics.png"
    _save_figure(figure, path)
    figures.append({"id": "detector_path_statistics", "path": path.name, "kind": "line_plot"})

    residuals = diagnostics["energy_residual"]
    figure, axis = plt.subplots(figsize=(8, 3.8))
    axis.axhline(0.0, color="black", linewidth=0.8)
    axis.plot(wavelengths, residuals, marker="o", color="#b23a48")
    axis.set(title="Energy residual audit", xlabel="Wavelength (nm)", ylabel="1 − R − T − A − discarded")
    axis.grid(alpha=0.25)
    path = output / "energy_audit.png"
    _save_figure(figure, path)
    figures.append({"id": "energy_audit", "path": path.name, "kind": "audit_plot"})

    (output / "visualization_manifest.json").write_text(json.dumps({
        "schema_version": 1,
        "run_id": manifest["run_id"],
        "source_type": manifest["source_type"],
        "quantity": manifest["quantity"],
        "unit": manifest["unit"],
        "target_status": manifest["target_status"],
        "warning": "Synthetic physics visualization; not valid for real apple SSC prediction.",
        "sample_count": 1,
        "wavelength_count": len(wavelengths),
        "figures": figures,
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return output


def _plot_channel(output: Path, spectrum: SpectrumSet, plt: Any) -> Path:
    """A label-independent view, including one-sample and one-wavelength data."""
    meta = spectrum.metadata
    figure, axis = plt.subplots(figsize=(9, 4.5))
    for sample, measurement, values in zip(spectrum.sample_ids, meta["measurement_ids"], spectrum.X):
        label = sample if sample == measurement else f"{sample} / {measurement}"
        axis.plot(spectrum.wavelengths, values, marker="o", markersize=3, label=label)
    if len(spectrum.sample_ids) <= 8:
        axis.legend()
    axis.set(xlabel="Wavelength (nm)", ylabel=f"{meta['quantity']} ({meta['unit']})",
             title=f"{meta['dataset_id']} · {meta['source_type']}")
    axis.grid(alpha=0.2)
    _save_figure(figure, output / "spectra_overview.png")
    report = {key: meta[key] for key in ("run_id", "dataset_id", "source_type", "quantity", "unit",
                                         "tissue", "target_status", "measurement_ids")}
    report.update(schema_version=1, sample_count=len(spectrum.sample_ids),
                  wavelength_count=len(spectrum.wavelengths), sample_ids=spectrum.sample_ids,
                  figures=[{"id": "spectra_overview", "path": "spectra_overview.png", "kind": "line_plot"}])
    (output / "visualization_manifest.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return output


def build_visualizations(run_dir: Path, output_dir: Path | None = None, *,
                         quantity: str | None = None, tissue: str | None = None) -> Path:
    """Write the standard WP4 figure set and a machine-readable figure manifest."""
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from sklearn.decomposition import PCA

    root = Path(run_dir).resolve()
    detector_view = quantity in (None, "detector_reflectance")
    data = load_spectrum(root, quantity=quantity, tissue=tissue, diagnostics=detector_view)
    manifest = data.metadata
    output = Path(output_dir).resolve() if output_dir else root / "visualizations"
    output.mkdir(parents=True, exist_ok=True)
    if manifest["quantity"] == "detector_reflectance":
        return _build_physical_visualizations(output, data, plt)
    if (manifest["quantity"] != "synthetic_reflectance" or data.y is None
            or min(data.X.shape) < 2 or not np.std(data.y) or not np.any(data.X.std(axis=0))):
        return _plot_channel(output, data, plt)
    sample_ids, wavelengths, reflectance, proxy = data.sample_ids, data.wavelengths, data.X, data.y

    figures: list[dict[str, Any]] = []
    figure = plt.figure(figsize=(12, 3.2))
    axis = figure.add_axes((0.02, 0.22, 0.96, 0.62))
    stages = ["Run\nsource", "Spectra", "Preprocess", "PCA /\nfeatures", "Model", "Evaluate", "Unity\nviewer"]
    for index, stage in enumerate(stages):
        axis.text(index, 0.5, stage, ha="center", va="center", fontsize=10,
                  bbox={"boxstyle": "round,pad=0.55", "facecolor": "#e7f0fa", "edgecolor": "#24527a"})
        if index < len(stages) - 1:
            axis.annotate("", xy=(index + 0.72, 0.5), xytext=(index + 0.28, 0.5),
                          arrowprops={"arrowstyle": "->", "color": "#566"})
    axis.set_xlim(-0.5, len(stages) - 0.5)
    axis.set_ylim(0, 1)
    axis.axis("off")
    figure.suptitle("Fruitsim data processing path — synthetic demonstration")
    path = output / "pipeline_path.png"
    _save_figure(figure, path)
    figures.append({"id": "pipeline_path", "path": path.name, "kind": "pipeline_graph"})

    figure, axis = plt.subplots(figsize=(10, 5.5))
    image = axis.imshow(reflectance, aspect="auto", interpolation="nearest", cmap="viridis")
    axis.set(title="Sample × wavelength reflectance", xlabel="Wavelength (nm)", ylabel="Sample index")
    axis.set_xticks(np.arange(0, len(wavelengths), max(1, len(wavelengths) // 8)))
    axis.set_xticklabels([f"{wavelengths[i]:g}" for i in axis.get_xticks().astype(int)])
    figure.colorbar(image, ax=axis, label="Reflectance")
    path = output / "spectra_heatmap.png"
    _save_figure(figure, path)
    figures.append({"id": "spectra_heatmap", "path": path.name, "kind": "heatmap"})

    scaled = (reflectance - reflectance.mean(axis=0)) / np.maximum(reflectance.std(axis=0), 1e-12)
    components = PCA(n_components=2, random_state=0).fit_transform(scaled)
    figure, axis = plt.subplots(figsize=(7, 5.5))
    scatter = axis.scatter(components[:, 0], components[:, 1], c=proxy, cmap="plasma", s=22, alpha=0.85)
    axis.set(title="PCA of reflectance spectra", xlabel="PC1", ylabel="PC2")
    figure.colorbar(scatter, ax=axis, label="Synthetic SSC proxy")
    path = output / "pca_scatter.png"
    _save_figure(figure, path)
    figures.append({"id": "pca_scatter", "path": path.name, "kind": "scatter", "points": len(sample_ids)})

    correlations = np.asarray([
        np.corrcoef(reflectance[:, index], proxy)[0, 1] if np.std(reflectance[:, index]) > 0 else 0.0
        for index in range(reflectance.shape[1])
    ])
    figure, axis = plt.subplots(figsize=(10, 2.8))
    image = axis.imshow(correlations[np.newaxis, :], aspect="auto", cmap="coolwarm", vmin=-1, vmax=1)
    axis.set(title="Wavelength correlation with synthetic SSC proxy", xlabel="Wavelength (nm)", yticks=[])
    axis.set_xticks(np.arange(0, len(wavelengths), max(1, len(wavelengths) // 8)))
    axis.set_xticklabels([f"{wavelengths[i]:g}" for i in axis.get_xticks().astype(int)])
    figure.colorbar(image, ax=axis, label="Pearson r")
    path = output / "proxy_correlation_heatmap.png"
    _save_figure(figure, path)
    figures.append({"id": "proxy_correlation_heatmap", "path": path.name, "kind": "correlation_heatmap"})

    figure, axis = plt.subplots(figsize=(9, 5.5))
    draw_indices = np.linspace(0, len(sample_ids) - 1, min(12, len(sample_ids)), dtype=int)
    for index in draw_indices:
        axis.plot(wavelengths, reflectance[index], alpha=0.55, linewidth=0.8)
    axis.plot(wavelengths, reflectance.mean(axis=0), color="black", linewidth=2.0, label="Mean")
    axis.set(title="Representative spectra", xlabel="Wavelength (nm)", ylabel="Reflectance")
    axis.legend()
    path = output / "spectra_overview.png"
    _save_figure(figure, path)
    figures.append({"id": "spectra_overview", "path": path.name, "kind": "line_plot"})

    manifest_path = output / "visualization_manifest.json"
    manifest_path.write_text(json.dumps({
        "schema_version": 1,
        "run_id": manifest["run_id"],
        "source_type": manifest["source_type"],
        "quantity": manifest["quantity"],
        "unit": manifest["unit"],
        "target_status": manifest["target_status"],
        "warning": "Synthetic visualization; not valid for real apple SSC prediction.",
        "sample_count": len(sample_ids),
        "wavelength_count": len(wavelengths),
        "figures": figures,
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return output
