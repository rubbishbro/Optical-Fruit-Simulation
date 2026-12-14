"""Public workflow API and execution of the validated stage graph."""

from __future__ import annotations

import copy
import hashlib
import json
from dataclasses import replace
from pathlib import Path
from typing import Any, Mapping, Sequence

from .experiments import (
    ExperimentRun, StageCache, StageRun, _fingerprint,
    deserialize_workflow_output, serialize_workflow_output,
)
from .method_specs import (
    FeatureSelectionSpec, Method, MethodRegistry, MethodSpec, ParameterDefinition,
    PipelineDefinition, _method_spec,
)
from .methods import build_default_registry, evaluate_predictions, _snv
from .run_spectra import load_spectrum
from .supervision import split_supervised
from .workflow_types import (
    DataKind, EvaluationResult, FeatureAnalysisResult, IntermediateState, LatentFeatureSet,
    MethodExecutionResult, ModelResult, PredictionSet, SelectedFeatureSet, SpectrumSet,
    Stage, _json_value,
)


def select_final_model_by_cv(model_results: Sequence[tuple[str, ModelResult]]) -> tuple[str, ModelResult]:
    """Select only with calibration-internal CV; validation metrics are ignored."""
    if not model_results:
        raise ValueError("model selection requires at least one model result")
    if len(model_results) == 1:
        return model_results[0]
    missing = [model_id for model_id, result in model_results if result.evaluation.cv_rmse is None]
    if missing:
        raise ValueError(f"multi-model selection requires calibration CV metrics: {missing}")
    return min(model_results, key=lambda item: float(item[1].evaluation.cv_rmse))


class PipelineEngine:
    def __init__(self, registry: MethodRegistry | None = None, cache: StageCache | None = None) -> None:
        self.registry = registry or build_default_registry()
        self.cache = cache or StageCache()

    def _execute_method(self, spec: MethodSpec, value: Any, seed: int, stage: Stage) -> tuple[Any, MethodExecutionResult]:
        method = self.registry.get(spec.method_id)
        if method.stage is not stage:
            raise TypeError(f"{spec.method_id} belongs to stage {method.stage.value}, not {stage.value}")
        actual_kind = getattr(value, "kind", None)
        if actual_kind is not method.input_type:
            raise TypeError(f"{spec.method_id} expects {method.input_type.value}, got {actual_kind}")
        result = method.execute(value, spec.resolved_parameters, seed)
        actual_output_kind = getattr(result.output, "kind", None)
        if actual_output_kind is not method.output_type:
            raise TypeError(f"{spec.method_id} returned {actual_output_kind}, expected {method.output_type.value}")
        return result.output, result

    def _stage_run(
        self,
        stage: Stage,
        method_specs: Sequence[str | MethodSpec | Mapping[str, Any]],
        value: Any,
        runtime_parameters: Mapping[str, Any],
        seed: int,
        input_ref: str,
        stage_run_id: str,
    ) -> tuple[Any, StageRun]:
        resolved_specs: list[MethodSpec] = []
        seed_sensitive = False
        for item in method_specs:
            spec = _method_spec(item)
            method = self.registry.get(spec.method_id)
            runtime = {key: item for key, item in runtime_parameters.items() if key in method.runtime_parameters}
            resolved = method.resolve_parameters(spec.parameters, runtime, spec.resolved_parameters)
            resolved_specs.append(MethodSpec(spec.method_id, spec.parameters, resolved, spec.invocation_id))
            seed_sensitive = seed_sensitive or method.seed_sensitive
        input_fingerprint = _fingerprint(value)
        key_document = {
            "input": input_fingerprint,
            "stage": stage.value,
            "method_specs": [spec.computational_dict() for spec in resolved_specs],
            "seed": seed if seed_sensitive else None,
        }
        key = hashlib.sha256(json.dumps(_json_value(key_document), sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        cached = self.cache.get(key)
        if cached is not None:
            previous_specs = cached.method_specs
            remapped_statistics: dict[str, Any] = {}
            for previous, current_spec in zip(previous_specs, resolved_specs):
                previous_key = str(previous.invocation_id)
                fallback_key = previous.method_id
                if previous_key in cached.statistics:
                    remapped_statistics[str(current_spec.invocation_id)] = cached.statistics[previous_key]
                elif fallback_key in cached.statistics:
                    remapped_statistics[str(current_spec.invocation_id)] = cached.statistics[fallback_key]
            if len(remapped_statistics) == len(resolved_specs):
                cached.statistics = remapped_statistics
            methods_metadata = cached.execution_metadata.get("methods")
            if isinstance(methods_metadata, list):
                for metadata, spec in zip(methods_metadata, resolved_specs):
                    if isinstance(metadata, dict):
                        metadata["method_id"] = spec.method_id
                        metadata["invocation_id"] = spec.invocation_id
            cached.stage_run_id = stage_run_id
            cached.input_ref = input_ref
            cached.random_seed = seed
            cached.method_specs = copy.deepcopy(resolved_specs)
            return cached.output, cached
        current = value
        states: list[IntermediateState] = []
        metrics: dict[str, Any] = {}
        method_metadata: list[dict[str, Any]] = []
        for spec in resolved_specs:
            current, result = self._execute_method(spec, current, seed, stage)
            states.extend(result.intermediate_states)
            metrics[str(spec.invocation_id)] = result.metrics
            method_metadata.append({
                "method_id": spec.method_id,
                "invocation_id": spec.invocation_id,
                "resolved_parameters": copy.deepcopy(spec.resolved_parameters),
                "metadata": result.metadata,
            })
        stage_run = StageRun(
            stage, stage_run_id, resolved_specs, input_ref, _fingerprint(current),
            getattr(current, "kind"), current, states, metrics,
            {
                "methods": method_metadata,
                "cache_key": key,
                "input_fingerprint": input_fingerprint,
                "seed_sensitive": seed_sensitive,
            },
            seed, key,
        )
        self.cache.put(stage_run)
        return current, stage_run

    def execute(
        self, spectrum: SpectrumSet, experiment_id: str, dataset_id: str, seed: int,
        definition: PipelineDefinition | None = None, output_dir: Path | None = None,
    ) -> ExperimentRun:
        definition = (definition or PipelineDefinition()).resolved(self.registry)
        fit_indices, validation_indices, scope = split_supervised(spectrum, seed)
        experiment = ExperimentRun(
            experiment_id, dataset_id, definition, seed,
            {
                "stage_order": [stage.value for stage in Stage],
                "fit_indices": fit_indices.tolist(),
                "validation_indices": validation_indices.tolist(),
                "target": spectrum.metadata.get("target_name"),
                "target_unit": spectrum.metadata.get("target_unit"),
                "source_type": spectrum.metadata.get("source_type"),
                "quantity": spectrum.metadata.get("quantity"),
                "unit": spectrum.metadata.get("unit"),
                "tissue": spectrum.metadata.get("tissue"),
                "validation_scope": scope,
                "model_selection_metric": "calibration_cv_rmse",
                "final_evaluation_split": "validation",
            },
        )
        current, stage_run = self._stage_run(
            Stage.DATA_INSPECTION, [MethodSpec("data.inspect")], spectrum, {}, seed,
            "dataset:" + dataset_id, "data-inspection",
        )
        experiment.add_stage_run(stage_run)
        current, stage_run = self._stage_run(
            Stage.PREPROCESSING, definition.preprocessing, current, {"fit_indices": fit_indices.tolist()},
            seed, f"stage:{stage_run.stage_run_id}", "preprocessing",
        )
        experiment.add_stage_run(stage_run)
        preprocessing_run = stage_run
        analyses: dict[str, tuple[FeatureAnalysisResult, StageRun]] = {}
        for spec in definition.feature_analysis:
            invocation_id = str(spec.invocation_id)
            analysis_output, analysis_run = self._stage_run(
                Stage.FEATURE_ANALYSIS, [spec], current, {"fit_indices": fit_indices.tolist()}, seed,
                f"stage:{preprocessing_run.stage_run_id}", f"feature-analysis-{invocation_id}",
            )
            experiment.add_stage_run(analysis_run)
            analyses[invocation_id] = (analysis_output, analysis_run)
        source_invocation_id = definition.feature_selection.source_invocation_id
        selection_source, source_analysis_run = analyses[source_invocation_id]
        selection_invocation_id = str(definition.feature_selection.method.invocation_id)
        selected, selection_run = self._stage_run(
            Stage.FEATURE_SELECTION, [definition.feature_selection.method], selection_source, {}, seed,
            f"stage:{source_analysis_run.stage_run_id}", f"feature-selection-{selection_invocation_id}",
        )
        experiment.add_stage_run(selection_run)
        model_results: list[tuple[str, ModelResult]] = []
        model_runs: dict[str, StageRun] = {}
        for spec in definition.modeling:
            invocation_id = str(spec.invocation_id)
            model, model_run = self._stage_run(
                Stage.MODELING, [spec], selected,
                {"fit_indices": fit_indices.tolist(), "validation_indices": validation_indices.tolist()}, seed,
                f"stage:{selection_run.stage_run_id}", f"modeling-{invocation_id}",
            )
            experiment.add_stage_run(model_run)
            model_results.append((invocation_id, model))
            model_runs[invocation_id] = model_run
        if model_results:
            final_id, final_model = select_final_model_by_cv(model_results)
            experiment.final_model_id = final_id
            experiment.final_metrics = final_model.evaluation
            _, results_run = self._stage_run(
                Stage.RESULTS,
                ["results.summarize"],
                final_model,
                {},
                seed,
                f"stage:{model_runs[final_id].stage_run_id}",
                "results",
            )
            experiment.add_stage_run(results_run)
        if output_dir is not None:
            output_dir = Path(output_dir)
            experiment.artifacts.append({"type": "experiment", "path": "experiment.json"})
            experiment.save(output_dir / "experiment.json")
            for stage_run in experiment.stage_runs:
                stage_run.save(output_dir / "stages" / f"{stage_run.stage_run_id}.json")
        return experiment

    def replay(self, experiment: ExperimentRun, spectrum: SpectrumSet, output_dir: Path | None = None) -> ExperimentRun:
        # Earlier v3 files scored all columns at each CARS iteration.
        definition = experiment.pipeline_definition
        analyses = tuple(
            replace(spec, resolved_parameters={**spec.resolved_parameters, "cv_scope": "legacy_full"})
            if spec.method_id == "cars" and "cv_scope" not in spec.resolved_parameters
            and "cv_scope" not in spec.parameters else spec
            for spec in definition.feature_analysis
        )
        return self.execute(
            spectrum,
            experiment.experiment_id,
            experiment.dataset_id,
            experiment.random_seed,
            replace(definition, feature_analysis=analyses),
            output_dir,
        )


def spectrum_from_run(run_dir: Path, *, quantity: str | None = None,
                      tissue: str | None = None) -> SpectrumSet:
    return load_spectrum(run_dir, quantity=quantity, tissue=tissue)


def run_workflow_from_run(
    run_dir: Path, output_dir: Path, experiment_id: str | None = None, seed: int = 20260920,
    definition: PipelineDefinition | None = None, *, quantity: str | None = None,
    tissue: str | None = None,
) -> ExperimentRun:
    spectrum = spectrum_from_run(run_dir, quantity=quantity, tissue=tissue)
    experiment_id = experiment_id or f"experiment_{Path(run_dir).name}"
    return PipelineEngine().execute(spectrum, experiment_id, str(spectrum.metadata.get("dataset_id", Path(run_dir).name)), seed, definition, output_dir)


def run_preprocessing_comparison(
    spectrum: SpectrumSet,
    chains: Sequence[Sequence[str | MethodSpec | Mapping[str, Any]]],
    seed: int = 20260920,
    cache: StageCache | None = None,
) -> list[StageRun]:
    """Run comparable preprocessing chains over the same samples and axis."""
    engine = PipelineEngine(cache=cache)
    results: list[StageRun] = []
    for index, chain in enumerate(chains, start=1):
        if not chain:
            raise ValueError("each preprocessing comparison chain must be non-empty")
        specs = tuple(_method_spec(item) for item in chain)
        invocation_ids = [str(spec.invocation_id) for spec in specs]
        if len(invocation_ids) != len(set(invocation_ids)):
            raise ValueError(f"duplicate invocation_id within comparison chain: {invocation_ids}")
        for spec in specs:
            method = engine.registry.get(spec.method_id)
            if method.stage is not Stage.PREPROCESSING:
                raise TypeError(f"comparison method is not preprocessing: {spec.method_id}")
        _, stage_run = engine._stage_run(
            Stage.PREPROCESSING,
            specs,
            spectrum,
            {},
            seed,
            "dataset:" + str(spectrum.metadata.get("dataset_id", "unknown")),
            f"preprocessing-comparison-{index}",
        )
        results.append(stage_run)
    return results


__all__ = [
    "DataKind", "EvaluationResult", "ExperimentRun", "FeatureAnalysisResult", "FeatureSelectionSpec",
    "IntermediateState", "LatentFeatureSet", "Method", "MethodRegistry", "MethodSpec", "ModelResult",
    "ParameterDefinition", "PipelineDefinition", "PipelineEngine", "PredictionSet", "SelectedFeatureSet",
    "SpectrumSet", "Stage", "StageCache", "StageRun", "build_default_registry",
    "deserialize_workflow_output", "evaluate_predictions", "run_preprocessing_comparison",
    "run_workflow_from_run", "select_final_model_by_cv", "serialize_workflow_output", "spectrum_from_run",
]
