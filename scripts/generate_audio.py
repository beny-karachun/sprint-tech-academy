#!/usr/bin/env python3
"""Generate the pilot lesson narration from the chapter source file."""

import asyncio
import json
from pathlib import Path

import edge_tts


ROOT = Path(__file__).resolve().parent.parent
CONTENT_PATH = ROOT / "content" / "chapter-02.json"
AUDIO_DIR = ROOT / "audio"
VOICE = "he-IL-HilaNeural"
RATE = "-4%"


async def generate_lesson(lesson: dict) -> None:
    destination = ROOT / "chapters" / lesson["audio"]
    destination = destination.resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)
    communicate = edge_tts.Communicate(lesson["transcript"], VOICE, rate=RATE)
    await communicate.save(str(destination))
    print(f"generated {destination.relative_to(ROOT)}")


async def main() -> None:
    AUDIO_DIR.mkdir(exist_ok=True)
    content = json.loads(CONTENT_PATH.read_text(encoding="utf-8"))
    for lesson in content["lessons"]:
        await generate_lesson(lesson)


if __name__ == "__main__":
    asyncio.run(main())
