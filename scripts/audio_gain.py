"""Shared course-audio gain settings and adjustment helpers."""

from __future__ import annotations

import math


BASE_AUDIO_GAIN = 1.2
ADDITIONAL_AUDIO_GAIN_DB = 2.0
ADDITIONAL_AUDIO_GAIN = 10 ** (ADDITIONAL_AUDIO_GAIN_DB / 20)
COURSE_AUDIO_GAIN = BASE_AUDIO_GAIN * ADDITIONAL_AUDIO_GAIN
COURSE_AUDIO_GAIN_DB = 20 * math.log10(COURSE_AUDIO_GAIN)
COURSE_AUDIO_LIMIT = 0.891251  # -1 dBFS
COURSE_AUDIO_REVISION = "gain-1.51071-20260823"


def audio_filter(gain: float) -> str:
    """Build the shared gain-and-limiter filter for an amplitude ratio."""

    return f"volume={gain:.12g},alimiter=limit={COURSE_AUDIO_LIMIT}:level=false:latency=true"


COURSE_AUDIO_FILTER = audio_filter(COURSE_AUDIO_GAIN)


def adjustment_gain(reported_gain: str | None) -> float:
    """Return only the gain still needed to reach the current course target."""

    try:
        applied_gain = float(reported_gain or "")
        if applied_gain <= 0:
            raise ValueError
    except ValueError:
        applied_gain = 1.0
    return COURSE_AUDIO_GAIN / applied_gain


def adjustment_filter(reported_gain: str | None) -> str | None:
    """Return an FFmpeg filter that reaches the target without double gain."""

    remaining_gain = adjustment_gain(reported_gain)
    if math.isclose(remaining_gain, 1.0, rel_tol=0, abs_tol=0.0001):
        return None
    return audio_filter(remaining_gain)
