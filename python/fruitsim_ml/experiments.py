"""Persistence, computational fingerprints and cache for workflow experiments."""

from __future__ import annotations

import copy
import hashlib
import json
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Mapping

from .method_specs import MethodSpec, PipelineDefinition
from .workflow_types import (
    DataKind, EvaluationResult, FeatureAnalysisResult, IntermediateState, LatentFeatureSet,
    ModelResult, PredictionSet, SelectedFeatureSet, SpectrumSet, Stage, _from_json_value, _json_value,
)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class StageRun:
    stage: Stage
    stage_run_id: str
    method_specs: list[MethodSpec]
    input_ref: str
    output_ref: str
    output_kind: DataKind
    output: Any
    intermediate_states: list[IntermediateState]
    statistics: dict[str, Any]
    execution_metadata: dict[str, Any]
    random_seed: int
    computational_fingerprint: str
    created_at: str = field(default_factory=_now)
    cache_hit: bool = False

    @property
    def method_chain(self) -> list[str]:
        return [spec.method_id for spec in self.method_specs]

    @property
    def parameters(self) -> list[dict[str, Any]]:
        return [
            {
                "method_id": spec.method_id,
                "invocation_id": spec.invocation_id,
                "resolved_parameters": copy.deepcopy(spec.resolved_parameters),
            }
            for spec in self.method_specs
        ]

    @property
    def cache_key(self) -> str:
        return self.computational_fingerprint

    def to_dict(self) -> dict[str, Any]:
        return {
            "schema_version": 3,
            "stage": self.stage.value,
            "stage_run_id": self.stage_run_id,
            "method_chain": self.method_chain,
            "method_specs": [spec.to_dict() for spec in self.method_specs],
            "input_ref": self.input_ref,
            "output_ref": self.output_ref,
            "parameters": _json_value(self.parameters),
            "output_kind": self.output_kind.value,
            "output": _serialize_output(self.output),
            "intermediate_states": [state.to_dict() for state in self.intermediate_states],
            "statistics": _json_value(self.statistics),
            "execution_metadata": _json_value(self.execution_metadata),
            "random_seed": self.random_seed,
            "computational_fingerprint": self.computational_fingerprint,
            "created_at": self.created_at,
            "cache_hit": self.cache_hit,
        }

    def save(self, path: Path) -> Path:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(self.to_dict(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        return path

    @classmethod
    def from_dict(cls, document: Mapping[str, Any]) -> "StageRun":
        if "method_specs" in document:
            method_specs = [MethodSpec.from_dict(item) for item in document["method_specs"]]
        else:
            legacy_parameters = _from_json_value(document.get("parameters", {}))
            method_specs = [MethodSpec(method_id, legacy_parameters, legacy_parameters) for method_id in document["method_chain"]]
        fingerprint = str(
            document.get("computational_fingerprint")
            or document.get("execution_metadata", {}).get("cache_key")
            or hashlib.sha256(json.dumps(_json_value(document), sort_keys=True).encode()).hexdigest()
        )
        return cls(
            Stage(document["stage"]), str(document["stage_run_id"]), method_specs,
            str(document["input_ref"]), str(document["output_ref"]),
            DataKind(document["output_kind"]), _deserialize_output(document["output"]),
            [IntermediateState.from_dict(state) for state in document.get("intermediate_states", [])],
            _from_json_value(document.get("statistics", {})), _from_json_value(document.get("execution_metadata", {})),
            int(document["random_seed"]), fingerprint,
            str(document.get("created_at", _now())), bool(document.get("cache_hit", False)),
        )

    @classmethod
    def load(cls, path: Path) -> "StageRun":
        return cls.from_dict(json.loads(path.read_text(encoding="utf-8")))


@dataclass
class ExperimentRun:
    experiment_id: str
    dataset_id: str
    pipeline_definition: PipelineDefinition
    random_seed: int
    configuration_snapshot: dict[str, Any]
    stage_runs: list[StageRun] = field(default_factory=list)
    final_metrics: EvaluationResult | None = None
    final_model_id: str | None = None
    artifacts: list[dict[str, Any]] = field(default_factory=list)
    created_at: str = field(default_factory=_now)

    def add_stage_run(self, stage_run: StageRun) -> None:
        self.stage_runs.append(stage_run)

    def to_dict(self) -> dict[str, Any]:
        return {
            "schema_version": 3,
            "experiment_id": self.experiment_id,
            "dataset_id": self.dataset_id,
            "pipeline_definition": self.pipeline_definition.to_dict(),
            "random_seed": self.random_seed,
            "configuration_snapshot": _json_value(self.configuration_snapshot),
            "stage_runs": [stage.to_dict() for stage in self.stage_runs],
            "final_metrics": None if self.final_metrics is None else self.final_metrics.to_dict(),
            "final_model_id": self.final_model_id,
            "artifacts": _json_value(self.artifacts),
            "created_at": self.created_at,
        }

    def save(self, path: Path) -> Path:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(self.to_dict(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        return path

    @classmethod
    def from_dict(cls, document: Mapping[str, Any]) -> "ExperimentRun":
        definition_document = document["pipeline_definition"]
        metrics_document = document.get("final_metrics")
        metrics = None if metrics_document is None else EvaluationResult(**_from_json_value(metrics_document))
        return cls(
            str(document["experiment_id"]), str(document["dataset_id"]),
            PipelineDefinition.from_dict(definition_document),
            int(document["random_seed"]), _from_json_value(document.get("configuration_snapshot", {})),
            [StageRun.from_dict(item) for item in document.get("stage_runs", [])], metrics,
            document.get("final_model_id"), _from_json_value(document.get("artifacts", [])), str(document.get("created_at", _now())),
        )

    @classmethod
    def load(cls, path: Path) -> "ExperimentRun":
        return cls.from_dict(json.loads(path.read_text(encoding="utf-8")))


def _serialize_output(output: Any) -> dict[str, Any]:
    if isinstance(output, (SpectrumSet, LatentFeatureSet, SelectedFeatureSet)):
        data = {
            "kind": output.kind, "X": output.X, "sample_ids": output.sample_ids,
            "y": output.y, "metadata": output.metadata,
        }
        if isinstance(output, SpectrumSet):
            data["wavelengths"] = output.wavelengths
        elif isinstance(output, LatentFeatureSet):
            data.update(feature_names=output.feature_names, loadings=output.loadings)
        else:
            data.update(feature_names=output.feature_names, selected_indices=output.selected_indices)
        return _json_value(data)
    if isinstance(output, FeatureAnalysisResult):
        data = _json_value({
            "kind": output.kind, "method_id": output.method_id, "feature_names": output.feature_names,
            "selected_indices": output.selected_indices, "scores": output.scores, "loadings": output.loadings,
            "statistics": output.statistics, "metadata": output.metadata,
        })
        data["source"] = _serialize_output(output.source)
        return data
    if isinstance(output, ModelResult):
        return {
            "kind": output.kind.value, "method_id": output.method_id,
            "predictions": _serialize_prediction(output.predictions),
            "evaluation": output.evaluation.to_dict(), "model_metadata": _json_value(output.model_metadata),
        }
    raise TypeError(f"cannot serialize workflow output: {type(output).__name__}")


def _serialize_prediction(output: PredictionSet) -> dict[str, Any]:
    return _json_value({
        "sample_ids": output.sample_ids, "y_true": output.y_true, "y_pred": output.y_pred,
        "residuals": output.residuals, "split": output.split, "fold_ids": output.fold_ids,
        "metadata": output.metadata,
    })


def _deserialize_output(document: Mapping[str, Any]) -> Any:
    kind = DataKind(document["kind"])
    if kind is DataKind.FEATURE_ANALYSIS:
        return FeatureAnalysisResult(
            document["method_id"], _deserialize_output(document["source"]),
            tuple(document["feature_names"]), _from_json_value(document.get("selected_indices")),
            _from_json_value(document.get("scores")), _from_json_value(document.get("loadings")),
            _from_json_value(document.get("statistics", {})), _from_json_value(document.get("metadata", {})),
        )
    if kind is DataKind.MODEL_RESULT:
        fields = _from_json_value(document["predictions"])
        fields["fold_ids"] = tuple(fields.get("fold_ids", ()))
        return ModelResult(
            document["method_id"], PredictionSet(**fields),
            EvaluationResult(**_from_json_value(document["evaluation"])),
            _from_json_value(document.get("model_metadata", {})),
        )
    common = {
        "X": _from_json_value(document["X"]), "sample_ids": tuple(document["sample_ids"]),
        "y": _from_json_value(document.get("y")), "metadata": _from_json_value(document.get("metadata", {})),
    }
    if kind is DataKind.SPECTRUM_SET:
        return SpectrumSet(wavelengths=_from_json_value(document["wavelengths"]), **common)
    names = tuple(document["feature_names"])
    if kind is DataKind.LATENT_FEATURE_SET:
        return LatentFeatureSet(feature_names=names, loadings=_from_json_value(document.get("loadings")), **common)
    return SelectedFeatureSet(feature_names=names, selected_indices=_from_json_value(document["selected_indices"]),
                              **common)


def serialize_workflow_output(output: Any) -> dict[str, Any]:
    return _serialize_output(output)


def deserialize_workflow_output(document: Mapping[str, Any]) -> Any:
    return _deserialize_output(document)


class StageCache:
    """In-memory cache for stage switching; optional disk persistence is explicit."""

    def __init__(self) -> None:
        self._items: dict[str, StageRun] = {}

    def get(self, key: str) -> StageRun | None:
        item = self._items.get(key)
        if item is None:
            return None
        cached = copy.deepcopy(item)
        cached.cache_hit = True
        return cached

    def put(self, item: StageRun) -> None:
        self._items[item.cache_key] = item
        cache_key = item.execution_metadata.get("cache_key")
        if isinstance(cache_key, str):
            self._items[cache_key] = item


def _fingerprint(value: Any) -> str:
    if isinstance(value, SpectrumSet):
        document = {
            "kind": value.kind.value,
            "X": _json_value(value.X),
            "wavelengths": _json_value(value.wavelengths),
            "sample_ids": value.sample_ids,
            "y": _json_value(value.y),
            "computational_metadata": _json_value(value.computational_metadata),
        }
    elif isinstance(value, LatentFeatureSet):
        document = {
            "kind": value.kind.value, "X": _json_value(value.X), "feature_names": value.feature_names,
            "sample_ids": value.sample_ids, "y": _json_value(value.y), "loadings": _json_value(value.loadings),
            "computational_metadata": _json_value({key: item for key, item in value.metadata.items() if key != "display"}),
        }
    elif isinstance(value, SelectedFeatureSet):
        document = {
            "kind": value.kind.value, "X": _json_value(value.X), "feature_names": value.feature_names,
            "selected_indices": _json_value(value.selected_indices), "sample_ids": value.sample_ids,
            "y": _json_value(value.y),
            "computational_metadata": _json_value({key: item for key, item in value.metadata.items() if key != "display"}),
        }
    elif isinstance(value, FeatureAnalysisResult):
        document = {
            "kind": value.kind.value, "method_id": value.method_id, "source": _fingerprint(value.source),
            "feature_names": value.feature_names, "selected_indices": _json_value(value.selected_indices),
            "scores": _json_value(value.scores), "loadings": _json_value(value.loadings),
            "statistics": _json_value(value.statistics),
            "computational_metadata": _json_value({key: item for key, item in value.metadata.items() if key != "display"}),
        }
    elif isinstance(value, ModelResult):
        document = _serialize_output(value)
        document["model_metadata"] = _json_value({key: item for key, item in value.model_metadata.items() if key != "display"})
    else:
        document = _json_value(value)
    return hashlib.sha256(json.dumps(document, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
