"""Method parameters, invocation identity and pipeline validation."""

from __future__ import annotations

import copy
import re
from dataclasses import dataclass, field
from typing import Any, Callable, Mapping

from .workflow_types import DataKind, MethodExecutionResult, Stage, _from_json_value, _json_value


MethodExecutor = Callable[[Any, Mapping[str, Any], int], MethodExecutionResult]
ParameterValidator = Callable[[Mapping[str, Any]], None]


@dataclass(frozen=True)
class ParameterDefinition:
    default: Any
    value_type: type | tuple[type, ...]
    minimum: float | None = None
    maximum: float | None = None

    def validate(self, name: str, value: Any) -> Any:
        # bool is an int subclass but is never a useful numerical method value.
        if isinstance(value, bool) or not isinstance(value, self.value_type):
            expected = self.value_type if isinstance(self.value_type, tuple) else (self.value_type,)
            names = "/".join(item.__name__ for item in expected)
            raise ValueError(f"parameter {name} must be {names}")
        if self.minimum is not None and value < self.minimum:
            raise ValueError(f"parameter {name} must be >= {self.minimum}")
        if self.maximum is not None and value > self.maximum:
            raise ValueError(f"parameter {name} must be <= {self.maximum}")
        return value


@dataclass(frozen=True)
class MethodSpec:
    method_id: str
    parameters: dict[str, Any] = field(default_factory=dict)
    resolved_parameters: dict[str, Any] = field(default_factory=dict)
    invocation_id: str | None = None

    def __post_init__(self) -> None:
        object.__setattr__(self, "method_id", str(self.method_id))
        object.__setattr__(self, "parameters", copy.deepcopy(dict(self.parameters)))
        object.__setattr__(self, "resolved_parameters", copy.deepcopy(dict(self.resolved_parameters)))
        invocation_id = self.method_id if self.invocation_id is None else str(self.invocation_id)
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", invocation_id):
            raise ValueError(
                "invocation_id must start with an alphanumeric character and contain only "
                "letters, numbers, '.', '_' or '-'"
            )
        object.__setattr__(self, "invocation_id", invocation_id)

    @property
    def node_id(self) -> str:
        """Graph/UI alias for the stable invocation identity."""
        return str(self.invocation_id)

    def computational_dict(self) -> dict[str, Any]:
        """Return fields that affect output, excluding graph-node identity."""
        return {
            "method_id": self.method_id,
            "parameters": _json_value(self.parameters),
            "resolved_parameters": _json_value(self.resolved_parameters),
        }

    def to_dict(self) -> dict[str, Any]:
        return {
            "method_id": self.method_id,
            "invocation_id": self.invocation_id,
            "parameters": _json_value(self.parameters),
            "resolved_parameters": _json_value(self.resolved_parameters),
        }

    @classmethod
    def from_dict(cls, document: Mapping[str, Any]) -> "MethodSpec":
        return cls(
            str(document["method_id"]),
            _from_json_value(document.get("parameters", {})),
            _from_json_value(document.get("resolved_parameters", {})),
            document.get("invocation_id", document.get("node_id")),
        )


def _method_spec(value: str | MethodSpec | Mapping[str, Any]) -> MethodSpec:
    if isinstance(value, MethodSpec):
        return value
    if isinstance(value, str):
        return MethodSpec(value)
    if isinstance(value, Mapping):
        return MethodSpec.from_dict(value)
    raise TypeError(f"invalid method specification: {type(value).__name__}")


@dataclass(frozen=True)
class FeatureSelectionSpec:
    method: MethodSpec = field(default_factory=lambda: MethodSpec("cars.select"))
    source_invocation_id: str = "cars"

    def __post_init__(self) -> None:
        object.__setattr__(self, "method", _method_spec(self.method))
        object.__setattr__(self, "source_invocation_id", str(self.source_invocation_id))

    @property
    def source_analysis_id(self) -> str:
        """Backward-compatible alias; the value now identifies an invocation."""
        return self.source_invocation_id

    def to_dict(self) -> dict[str, Any]:
        return {"method": self.method.to_dict(), "source_invocation_id": self.source_invocation_id}

    @classmethod
    def from_dict(cls, document: Mapping[str, Any]) -> "FeatureSelectionSpec":
        source = document.get("source_invocation_id", document.get("source_analysis_id"))
        if source is None:
            raise ValueError("feature selection requires source_invocation_id")
        return cls(_method_spec(document["method"]), str(source))


@dataclass
class Method:
    id: str
    name: str
    stage: Stage
    input_type: DataKind
    output_type: DataKind
    parameter_schema: dict[str, ParameterDefinition]
    execute: MethodExecutor
    metadata: dict[str, Any] = field(default_factory=dict)
    runtime_parameters: tuple[str, ...] = ()
    seed_sensitive: bool = False
    parameter_validator: ParameterValidator | None = None

    def resolve_parameters(
        self,
        explicit: Mapping[str, Any],
        runtime: Mapping[str, Any] | None = None,
        saved_resolved: Mapping[str, Any] | None = None,
    ) -> dict[str, Any]:
        unknown = set(explicit) - set(self.parameter_schema)
        if unknown:
            raise ValueError(f"unknown parameters for {self.id}: {sorted(unknown)}")
        resolved = {name: copy.deepcopy(rule.default) for name, rule in self.parameter_schema.items()}
        if saved_resolved:
            saved_user = {key: value for key, value in saved_resolved.items() if key in self.parameter_schema}
            resolved.update(copy.deepcopy(saved_user))
        resolved.update(copy.deepcopy(dict(explicit)))
        for name, rule in self.parameter_schema.items():
            resolved[name] = rule.validate(name, resolved[name])
        runtime = dict(runtime or {})
        disallowed_runtime = set(runtime) - set(self.runtime_parameters)
        if disallowed_runtime:
            raise ValueError(f"runtime parameters not accepted by {self.id}: {sorted(disallowed_runtime)}")
        resolved.update(copy.deepcopy(runtime))
        if self.parameter_validator is not None:
            self.parameter_validator(resolved)
        return resolved


class MethodRegistry:
    def __init__(self) -> None:
        self._methods: dict[str, Method] = {}

    def register(self, method: Method) -> None:
        if method.id in self._methods:
            raise ValueError(f"method already registered: {method.id}")
        self._methods[method.id] = method

    def get(self, method_id: str) -> Method:
        try:
            return self._methods[method_id]
        except KeyError as exc:
            raise ValueError(f"unknown method: {method_id}") from exc

    def ids(self) -> tuple[str, ...]:
        return tuple(sorted(self._methods))


@dataclass(frozen=True)
class PipelineDefinition:
    preprocessing: tuple[MethodSpec, ...] = field(default_factory=lambda: (MethodSpec("snv"),))
    feature_analysis: tuple[MethodSpec, ...] = field(default_factory=lambda: (MethodSpec("pca"), MethodSpec("cars")))
    feature_selection: FeatureSelectionSpec = field(default_factory=FeatureSelectionSpec)
    modeling: tuple[MethodSpec, ...] = field(default_factory=lambda: (MethodSpec("plsr"),))

    def __post_init__(self) -> None:
        object.__setattr__(self, "preprocessing", tuple(_method_spec(item) for item in self.preprocessing))
        object.__setattr__(self, "feature_analysis", tuple(_method_spec(item) for item in self.feature_analysis))
        selection = self.feature_selection
        if isinstance(selection, str):
            selection = FeatureSelectionSpec(MethodSpec(selection), selection.rsplit(".", 1)[0])
        elif isinstance(selection, Mapping):
            selection = FeatureSelectionSpec.from_dict(selection)
        elif not isinstance(selection, FeatureSelectionSpec):
            raise TypeError("feature_selection must be FeatureSelectionSpec")
        object.__setattr__(self, "feature_selection", selection)
        object.__setattr__(self, "modeling", tuple(_method_spec(item) for item in self.modeling))

    @staticmethod
    def _validated_spec(spec: MethodSpec, registry: MethodRegistry) -> MethodSpec:
        method = registry.get(spec.method_id)
        resolved = method.resolve_parameters(spec.parameters, saved_resolved=spec.resolved_parameters)
        return MethodSpec(spec.method_id, spec.parameters, resolved, spec.invocation_id)

    def validate(self, registry: MethodRegistry) -> None:
        if not self.preprocessing:
            raise ValueError("pipeline requires at least one preprocessing method")
        if not self.feature_analysis:
            raise ValueError("pipeline requires at least one feature analysis method")
        previous = DataKind.SPECTRUM_SET
        for spec in self.preprocessing:
            method = registry.get(spec.method_id)
            self._validated_spec(spec, registry)
            if method.stage is not Stage.PREPROCESSING or method.input_type is not previous or method.output_type is not DataKind.SPECTRUM_SET:
                raise TypeError(f"incompatible preprocessing method: {spec.method_id}")
            previous = method.output_type
        invocation_specs = (
            *self.preprocessing,
            *self.feature_analysis,
            self.feature_selection.method,
            *self.modeling,
        )
        invocation_ids = [str(spec.invocation_id) for spec in invocation_specs]
        duplicates = sorted({item for item in invocation_ids if invocation_ids.count(item) > 1})
        if duplicates:
            raise ValueError(f"duplicate invocation_id values: {duplicates}")

        analyses_by_invocation: dict[str, MethodSpec] = {}
        for spec in self.feature_analysis:
            method = registry.get(spec.method_id)
            self._validated_spec(spec, registry)
            if method.stage is not Stage.FEATURE_ANALYSIS or method.input_type is not DataKind.SPECTRUM_SET:
                raise TypeError(f"feature analysis must consume SpectrumSet: {spec.method_id}")
            analyses_by_invocation[str(spec.invocation_id)] = spec
        selection_spec = self.feature_selection.method
        selection = registry.get(selection_spec.method_id)
        self._validated_spec(selection_spec, registry)
        if selection.stage is not Stage.FEATURE_SELECTION or selection.input_type is not DataKind.FEATURE_ANALYSIS:
            raise TypeError(f"invalid feature selection method: {selection_spec.method_id}")
        source_invocation_id = self.feature_selection.source_invocation_id
        if source_invocation_id not in analyses_by_invocation:
            raise ValueError(f"feature selection source invocation is not defined: {source_invocation_id}")
        source_method_id = analyses_by_invocation[source_invocation_id].method_id
        accepted = selection.metadata.get("accepted_analysis_ids")
        if accepted is not None and source_method_id not in accepted:
            raise TypeError(
                f"{selection_spec.method_id} cannot consume analysis method {source_method_id} "
                f"from invocation {source_invocation_id}; "
                f"accepted sources: {accepted}"
            )
        if not self.modeling:
            raise ValueError("pipeline requires at least one modeling method")
        for spec in self.modeling:
            method = registry.get(spec.method_id)
            self._validated_spec(spec, registry)
            if method.stage is not Stage.MODELING or method.input_type is not DataKind.SELECTED_FEATURE_SET:
                raise TypeError(f"modeling method must consume SelectedFeatureSet: {spec.method_id}")

    def resolved(self, registry: MethodRegistry) -> "PipelineDefinition":
        self.validate(registry)
        return PipelineDefinition(
            tuple(self._validated_spec(spec, registry) for spec in self.preprocessing),
            tuple(self._validated_spec(spec, registry) for spec in self.feature_analysis),
            FeatureSelectionSpec(self._validated_spec(self.feature_selection.method, registry), self.feature_selection.source_invocation_id),
            tuple(self._validated_spec(spec, registry) for spec in self.modeling),
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "preprocessing": [spec.to_dict() for spec in self.preprocessing],
            "feature_analysis": [spec.to_dict() for spec in self.feature_analysis],
            "feature_selection": self.feature_selection.to_dict(),
            "modeling": [spec.to_dict() for spec in self.modeling],
        }

    @classmethod
    def from_dict(cls, document: Mapping[str, Any]) -> "PipelineDefinition":
        # Schema-v1 experiments stored plain method ids.  Keep them loadable,
        # then resolve defaults explicitly when replayed.
        preprocessing = tuple(_method_spec(item) for item in document["preprocessing"])
        analyses = tuple(_method_spec(item) for item in document["feature_analysis"])
        selection_document = document["feature_selection"]
        if isinstance(selection_document, str):
            selection = FeatureSelectionSpec(MethodSpec(selection_document), selection_document.rsplit(".", 1)[0])
        else:
            selection = FeatureSelectionSpec.from_dict(selection_document)
        modeling = tuple(_method_spec(item) for item in document["modeling"])
        return cls(preprocessing, analyses, selection, modeling)
