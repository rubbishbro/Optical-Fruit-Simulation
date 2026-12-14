from __future__ import annotations

import math
import re
from typing import Any


# Mirrors fruitsim_pipeline.contracts.RUN_ID_RE: an identifier may not start with
# a dot and never contains path separators, which blocks "." / ".." / traversal.
RUN_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$")
RESERVED_RUN_IDS = {".", ".."}
DEFAULT_SEED = 20260919
DEFAULT_SAMPLES = 120
MAX_SEED = 2**31 - 1
# MathSyntheticConfig defaults batch_count=6 and requires batch_count <= samples,
# so samples below 6 would only fail later inside the pipeline.
MIN_SAMPLES = 6
MAX_SAMPLES = 5000


class RunInputError(ValueError):
    """Raised when a run.start / run.cancel command is unsafe or out of range."""


def validate_run_id(value: Any) -> str:
    if not isinstance(value, str) or not value:
        raise RunInputError("run_id 必须是非空字符串")
    if value in RESERVED_RUN_IDS or "/" in value or "\\" in value:
        raise RunInputError("run_id 不允许使用 '.'、'..' 或路径分隔符")
    if not RUN_ID_RE.fullmatch(value):
        raise RunInputError(
            "run_id 只能包含字母、数字、下划线、点和连字符，且以字母或数字开头（最长 120 字符）"
        )
    return value


def coerce_integer(value: Any, *, name: str, minimum: int, maximum: int) -> int:
    if isinstance(value, bool):
        raise RunInputError(f"{name} 必须是整数")
    if isinstance(value, int):
        number = value
    elif isinstance(value, float):
        if not math.isfinite(value) or not value.is_integer():
            raise RunInputError(f"{name} 必须是整数")
        number = int(value)
    elif isinstance(value, str):
        text = value.strip()
        if not re.fullmatch(r"[+-]?\d+", text):
            raise RunInputError(f"{name} 必须是整数")
        number = int(text)
    else:
        raise RunInputError(f"{name} 必须是整数")
    if number < minimum or number > maximum:
        raise RunInputError(f"{name} 必须在 {minimum} 到 {maximum} 之间")
    return number
