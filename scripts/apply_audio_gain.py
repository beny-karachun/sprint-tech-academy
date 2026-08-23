#!/usr/bin/env python3
"""Restart-safe migration of existing MP3s to the current course gain."""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from audio_gain import COURSE_AUDIO_GAIN, COURSE_AUDIO_REVISION, audio_filter


ROOT = Path(__file__).resolve().parent.parent
AUDIO_DIRECTORY = ROOT / "audio"
MIGRATION_STATE = AUDIO_DIRECTORY / ".course-audio-gain.json"
FFMPEG = shutil.which("ffmpeg")
PREVIOUS_AUDIO_REVISION = "gain-1.2-20260823"
PREVIOUS_AUDIO_GAIN = 1.2


def file_digest(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_state(state: dict) -> None:
    temporary_path = MIGRATION_STATE.with_suffix(".json.tmp")
    temporary_path.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary_path, MIGRATION_STATE)


def new_state(input_gain: float, previous_state: dict | None = None) -> dict:
    incremental_gain = COURSE_AUDIO_GAIN / input_gain
    state = {
            "revision": COURSE_AUDIO_REVISION,
            "gain": COURSE_AUDIO_GAIN,
            "inputGain": input_gain,
            "incrementalGain": incremental_gain,
            "incrementalGainDb": 20 * math.log10(incremental_gain),
            "filter": audio_filter(incremental_gain),
            "startedAt": datetime.now(timezone.utc).isoformat(),
            "complete": False,
            "files": {},
        }
    if previous_state:
        state["sourceRevision"] = previous_state.get("revision")
        state["sourceCompletedAt"] = previous_state.get("completedAt")
        state["sourceFiles"] = {
            path: details.get("afterSha256")
            for path, details in previous_state.get("files", {}).items()
        }
    return state


def load_state() -> dict:
    if not MIGRATION_STATE.is_file():
        return new_state(1.0)
    state = json.loads(MIGRATION_STATE.read_text(encoding="utf-8"))
    if state.get("revision") == COURSE_AUDIO_REVISION and math.isclose(
        float(state.get("gain") or 0), COURSE_AUDIO_GAIN, rel_tol=0, abs_tol=0.0001
    ):
        return state
    if (
        state.get("revision") == PREVIOUS_AUDIO_REVISION
        and state.get("complete") is True
        and math.isclose(float(state.get("gain") or 0), PREVIOUS_AUDIO_GAIN, rel_tol=0, abs_tol=0.0001)
    ):
        return new_state(PREVIOUS_AUDIO_GAIN, state)
    raise RuntimeError("The existing audio migration state belongs to an unsupported gain revision.")


def amplify(path: Path, filter_value: str) -> None:
    descriptor, temporary_name = tempfile.mkstemp(prefix=f".{path.stem}-gain-", suffix=path.suffix, dir=path.parent)
    os.close(descriptor)
    temporary_path = Path(temporary_name)
    try:
        completed = subprocess.run(
            [
                FFMPEG,
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-i",
                str(path),
                "-vn",
                "-af",
                filter_value,
                "-c:a",
                "libmp3lame",
                "-b:a",
                "192k",
                str(temporary_path),
            ],
            cwd=ROOT,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            check=False,
        )
        if completed.returncode != 0:
            raise RuntimeError((completed.stderr or "ffmpeg failed").strip())
        os.replace(temporary_path, path)
    finally:
        temporary_path.unlink(missing_ok=True)


def main() -> None:
    if not FFMPEG:
        raise SystemExit("ffmpeg is required to migrate course audio.")

    state = load_state()
    if state.get("complete"):
        print(f"Audio gain migration already complete ({len(state['files'])} files).")
        return

    audio_paths = sorted(AUDIO_DIRECTORY.rglob("*.mp3"))
    incremental_gain_db = float(state["incrementalGainDb"])
    for index, audio_path in enumerate(audio_paths, start=1):
        relative_path = audio_path.relative_to(ROOT).as_posix()
        current_digest = file_digest(audio_path)
        existing = state["files"].get(relative_path)
        if existing:
            if current_digest == existing.get("afterSha256"):
                continue
            raise RuntimeError(f"Refusing to re-amplify a changed file: {relative_path}")
        expected_input_digest = state.get("sourceFiles", {}).get(relative_path)
        if expected_input_digest and current_digest != expected_input_digest:
            raise RuntimeError(f"Refusing to adjust an unexpected source file: {relative_path}")

        amplify(audio_path, state["filter"])
        state["files"][relative_path] = {
            "beforeSha256": current_digest,
            "afterSha256": file_digest(audio_path),
        }
        write_state(state)
        print(f"[{index}/{len(audio_paths)}] +{incremental_gain_db:.2f} dB {relative_path}")

    state["complete"] = True
    state["completedAt"] = datetime.now(timezone.utc).isoformat()
    write_state(state)
    print(f"Adjusted {len(audio_paths)} MP3 files to {COURSE_AUDIO_GAIN:.5f}x total gain.")


if __name__ == "__main__":
    main()
