#!/usr/bin/env python3
"""Generate scene-aligned Hebrew fallback narration for a course chapter."""

import argparse
import asyncio
import json
import os
from pathlib import Path
import subprocess
import tempfile
from urllib.parse import unquote, urlsplit

from audio_gain import COURSE_AUDIO_FILTER, COURSE_AUDIO_GAIN


ROOT = Path(__file__).resolve().parent.parent
AUDIO_DIR = ROOT / "audio"
VOICE = "he-IL-HilaNeural"
RATE = "-4%"


def media_duration(path: Path) -> float:
    result = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )
    return float(result.stdout.strip())


async def synthesize_scene(text: str, destination: Path, engine: str) -> None:
    raw_path = destination.with_suffix(".edge.mp3" if engine == "edge" else ".espeak.wav")
    if engine == "edge":
        import edge_tts

        communicate = edge_tts.Communicate(text, VOICE, rate=RATE)
        await communicate.save(str(raw_path))
    else:
        subprocess.run(
            [
                "espeak-ng",
                "-v",
                "he",
                "-s",
                "150",
                "-p",
                "42",
                "-a",
                "100",
                "-w",
                str(raw_path),
                text,
            ],
            cwd=ROOT,
            check=True,
        )
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(raw_path),
            "-vn",
            "-ar",
            "48000",
            "-ac",
            "1",
            "-c:a",
            "pcm_s16le",
            str(destination),
        ],
        cwd=ROOT,
        check=True,
    )
    raw_path.unlink(missing_ok=True)


async def generate_lesson(lesson: dict, engine: str) -> None:
    audio_path = unquote(urlsplit(lesson["audio"]).path)
    destination = ROOT / "chapters" / audio_path
    destination = destination.resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="sprint-tts-", dir=destination.parent) as temporary_directory:
        temporary_path = Path(temporary_directory)
        scene_paths: list[Path] = []
        elapsed = 0.0
        for index, scene in enumerate(lesson.get("scenes", [])):
            scene["start"] = round(elapsed, 3)
            scene_path = temporary_path / f"scene-{index + 1:02d}.wav"
            await synthesize_scene(scene["narration"], scene_path, engine)
            scene_paths.append(scene_path)
            elapsed += media_duration(scene_path)

        if not scene_paths:
            scene_path = temporary_path / "scene-01.wav"
            await synthesize_scene(lesson["transcript"], scene_path, engine)
            scene_paths.append(scene_path)

        concat_path = temporary_path / "concat.txt"
        concat_path.write_text(
            "".join(f"file '{path.name}'\n" for path in scene_paths),
            encoding="utf-8",
        )
        processed_path = temporary_path / destination.name
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(concat_path),
                "-af",
                COURSE_AUDIO_FILTER,
                "-c:a",
                "libmp3lame",
                "-b:a",
                "192k",
                str(processed_path),
            ],
            cwd=ROOT,
            check=True,
        )
        os.replace(processed_path, destination)
    print(f"generated {destination.relative_to(ROOT)} with {engine} and {COURSE_AUDIO_GAIN:.4f}x gain")


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "content",
        nargs="?",
        default="content/chapter-02.json",
        help="Chapter JSON path relative to the project root",
    )
    parser.add_argument("--lesson", help="Generate only the lesson with this ID")
    parser.add_argument(
        "--engine",
        choices=("edge", "espeak"),
        default="edge",
        help="TTS engine: edge is neural/external; espeak is robotic/local",
    )
    args = parser.parse_args()
    content_path = (ROOT / args.content).resolve()
    if ROOT not in content_path.parents:
        raise SystemExit("Content path must stay inside the project")
    AUDIO_DIR.mkdir(exist_ok=True)
    content = json.loads(content_path.read_text(encoding="utf-8"))
    for lesson in content["lessons"]:
        if args.lesson and lesson["id"] != args.lesson:
            continue
        await generate_lesson(lesson, args.engine)
    content_path.write_text(
        json.dumps(content, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    asyncio.run(main())
