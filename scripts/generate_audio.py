#!/usr/bin/env python3
"""Generate the pilot lesson narration from the chapter source file."""

import asyncio
import json
import os
from pathlib import Path
import subprocess
import tempfile
from urllib.parse import unquote, urlsplit

import edge_tts

from audio_gain import COURSE_AUDIO_FILTER, COURSE_AUDIO_GAIN


ROOT = Path(__file__).resolve().parent.parent
CONTENT_PATH = ROOT / "content" / "chapter-02.json"
AUDIO_DIR = ROOT / "audio"
VOICE = "he-IL-HilaNeural"
RATE = "-4%"


async def generate_lesson(lesson: dict) -> None:
    audio_path = unquote(urlsplit(lesson["audio"]).path)
    destination = ROOT / "chapters" / audio_path
    destination = destination.resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="sprint-tts-", dir=destination.parent) as temporary_directory:
        raw_path = Path(temporary_directory) / "raw.mp3"
        processed_path = Path(temporary_directory) / destination.name
        communicate = edge_tts.Communicate(lesson["transcript"], VOICE, rate=RATE)
        await communicate.save(str(raw_path))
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
    print(f"generated {destination.relative_to(ROOT)} with {COURSE_AUDIO_GAIN:.1f}x gain")


async def main() -> None:
    AUDIO_DIR.mkdir(exist_ok=True)
    content = json.loads(CONTENT_PATH.read_text(encoding="utf-8"))
    for lesson in content["lessons"]:
        await generate_lesson(lesson)


if __name__ == "__main__":
    asyncio.run(main())
