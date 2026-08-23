#!/usr/bin/env python3
"""Local-only course studio server with DeepFilterNet post-processing."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import threading
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, unquote, urlsplit

from audio_gain import (
    COURSE_AUDIO_FILTER,
    COURSE_AUDIO_GAIN,
    COURSE_AUDIO_GAIN_DB,
    COURSE_AUDIO_REVISION,
    adjustment_filter,
)


ROOT = Path(__file__).resolve().parent.parent
DEEP_FILTER = ROOT / "tools" / "deepfilter" / "deep-filter"
AUDIO_OVERRIDES = ROOT / "content" / "studio-audio-overrides.json"
FFMPEG = shutil.which("ffmpeg")
FFPROBE = shutil.which("ffprobe")
MAX_UPLOAD_BYTES = 750 * 1024 * 1024
PROCESSING_LOCK = threading.Lock()
COURSE_AUDIO_LOCK = threading.Lock()
STRENGTHS = {
    "gentle": {"attenuation": "12", "post_filter": False},
    "balanced": {"attenuation": "30", "post_filter": False},
    "strong": {"attenuation": "60", "post_filter": True},
}
CONTENT_REFERENCE = re.compile(r"\bdata-content\s*=\s*['\"]([^'\"]+)['\"]", re.IGNORECASE)


def run_command(command: list[str], timeout: int = 1200) -> None:
    completed = subprocess.run(
        command,
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        timeout=timeout,
        check=False,
    )
    if completed.returncode != 0:
        detail = (completed.stderr or completed.stdout or "Unknown processing error").strip()
        raise RuntimeError(detail[-3000:])


def project_url(path: Path) -> str:
    relative = path.resolve().relative_to(ROOT.resolve())
    return "/" + quote(relative.as_posix(), safe="/")


def resolve_project_reference(reference: str, relative_to: Path) -> Path | None:
    reference_path = unquote(urlsplit(reference).path)
    candidate = (ROOT / reference_path.lstrip("/")) if reference_path.startswith("/") else (relative_to / reference_path)
    try:
        resolved = candidate.resolve()
        resolved.relative_to(ROOT.resolve())
        return resolved
    except (OSError, ValueError):
        return None


def discover_chapter_previews() -> dict[Path, Path]:
    previews: dict[Path, Path] = {}
    chapters_directory = ROOT / "chapters"
    if not chapters_directory.is_dir():
        return previews

    for html_path in sorted(chapters_directory.rglob("*.html")):
        try:
            source = html_path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        match = CONTENT_REFERENCE.search(source)
        if not match:
            continue
        content_path = resolve_project_reference(match.group(1), html_path.parent)
        if content_path:
            previews[content_path] = html_path.resolve()
    return previews


def audio_override_key(chapter_id: str, lesson_id: str) -> str:
    return f"{chapter_id}::{lesson_id}"


def load_audio_overrides() -> dict:
    empty = {
        "version": 1,
        "audioGain": COURSE_AUDIO_GAIN,
        "audioGainDb": COURSE_AUDIO_GAIN_DB,
        "audioRevision": COURSE_AUDIO_REVISION,
        "lessons": {},
    }
    if not AUDIO_OVERRIDES.is_file():
        return empty
    try:
        payload = json.loads(AUDIO_OVERRIDES.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        return empty
    if not isinstance(payload, dict) or not isinstance(payload.get("lessons"), dict):
        return empty
    payload["version"] = 1
    payload["audioGain"] = COURSE_AUDIO_GAIN
    payload["audioGainDb"] = COURSE_AUDIO_GAIN_DB
    payload["audioRevision"] = COURSE_AUDIO_REVISION
    return payload


def write_audio_overrides(payload: dict) -> None:
    AUDIO_OVERRIDES.parent.mkdir(parents=True, exist_ok=True)
    temporary_path = AUDIO_OVERRIDES.with_suffix(".json.tmp")
    temporary_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary_path, AUDIO_OVERRIDES)


def safe_identifier(value: str, fallback: str) -> str:
    safe_value = "".join(character for character in value if character.isalnum() or character in "-_")
    return safe_value or fallback


def probe_audio_duration(path: Path) -> float:
    if not FFPROBE:
        raise RuntimeError("ffprobe is required to calculate slide duration.")
    completed = subprocess.run(
        [
            FFPROBE,
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        timeout=60,
        check=False,
    )
    if completed.returncode != 0:
        raise RuntimeError((completed.stderr or "Could not read audio duration.").strip())
    try:
        duration = float(completed.stdout.strip())
    except ValueError as error:
        raise RuntimeError("Could not read audio duration.") from error
    if duration <= 0:
        raise RuntimeError("The recording has no measurable audio duration.")
    return round(duration, 3)


def media_has_video(path: Path) -> bool:
    if not FFPROBE:
        return False
    completed = subprocess.run(
        [
            FFPROBE,
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=index",
            "-of",
            "csv=p=0",
            str(path),
        ],
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        timeout=60,
        check=False,
    )
    return completed.returncode == 0 and bool(completed.stdout.strip())


def resolve_published_audio(reference: str) -> Path:
    resolved = resolve_project_reference(reference, AUDIO_OVERRIDES.parent)
    if not resolved or not resolved.is_file():
        raise RuntimeError("A published slide recording is missing from disk.")
    return resolved


def assemble_scene_audio(entry: dict, output_directory: Path, safe_lesson_id: str, timestamp: str, temp_dir: Path) -> dict:
    scene_count = int(entry["sceneCount"])
    scene_records = [entry["scenes"][str(index)] for index in range(scene_count)]
    concat_path = temp_dir / "slides.txt"
    concat_path.write_text(
        "".join(f"file '{resolve_published_audio(scene['audio']).as_posix()}'\n" for scene in scene_records),
        encoding="utf-8",
    )
    filename = f"{safe_lesson_id}-assembled-{timestamp}.mp3"
    assembled_path = temp_dir / filename
    run_command(
        [
            FFMPEG,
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
            "-vn",
            "-ac",
            "1",
            "-ar",
            "48000",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "192k",
            str(assembled_path),
        ]
    )
    output_path = output_directory / filename
    staged_path = output_directory / f".{filename}.tmp"
    try:
        shutil.copyfile(assembled_path, staged_path)
        os.replace(staged_path, output_path)
    finally:
        staged_path.unlink(missing_ok=True)

    durations = [round(float(scene["duration"]), 3) for scene in scene_records]
    starts: list[float] = []
    elapsed = 0.0
    for duration in durations:
        starts.append(round(elapsed, 3))
        elapsed += duration
    return {
        "audio": f"../{output_path.relative_to(ROOT).as_posix()}",
        "audioUrl": project_url(output_path),
        "sceneStarts": starts,
        "sceneDurations": durations,
        "duration": round(elapsed, 3),
    }


def build_course_catalog() -> dict:
    content_directory = ROOT / "content"
    previews = discover_chapter_previews()
    audio_override_payload = load_audio_overrides()
    audio_overrides = audio_override_payload.get("lessons", {})
    chapters: list[dict] = []
    errors: list[dict] = []
    capabilities = {
        "publishAudio": bool(FFMPEG and FFPROBE),
        "courseAudioApiVersion": 7,
        "publishSceneVideo": bool(FFMPEG and FFPROBE),
        "audioGain": COURSE_AUDIO_GAIN,
        "audioGainDb": COURSE_AUDIO_GAIN_DB,
        "audioRevision": audio_override_payload.get("audioRevision", COURSE_AUDIO_REVISION),
    }

    if not content_directory.is_dir():
        return {
            "chapters": [],
            "errors": [{"file": "content", "error": "Content directory not found"}],
            "capabilities": capabilities,
        }

    for content_path in sorted(content_directory.rglob("*.json")):
        if content_path.resolve() == AUDIO_OVERRIDES.resolve():
            continue
        try:
            payload = json.loads(content_path.read_text(encoding="utf-8"))
            lessons = payload.get("lessons")
            if not isinstance(lessons, list):
                raise ValueError("Missing lessons array")
            chapter_id = str(payload.get("id") or content_path.stem)
            chapter_title = str(payload.get("title") or chapter_id)
            preview_path = previews.get(content_path.resolve())
            chapters.append(
                {
                    "id": chapter_id,
                    "title": chapter_title,
                    "order": payload.get("order"),
                    "contentUrl": project_url(content_path),
                    "previewUrl": project_url(preview_path) if preview_path else None,
                    "lessons": [
                        {
                            "id": str(lesson.get("id") or f"{chapter_id}-{index + 1}"),
                            "title": str(lesson.get("title") or f"שיעור {index + 1}"),
                            "type": str(lesson.get("type") or ""),
                            "sceneCount": len(lesson.get("scenes") or []),
                            "publishedAudio": audio_overrides.get(
                                audio_override_key(
                                    chapter_id,
                                    str(lesson.get("id") or f"{chapter_id}-{index + 1}"),
                                )
                            ),
                        }
                        for index, lesson in enumerate(lessons)
                        if isinstance(lesson, dict)
                    ],
                }
            )
        except (OSError, UnicodeDecodeError, json.JSONDecodeError, ValueError) as error:
            errors.append({"file": content_path.name, "error": str(error)})

    chapters.sort(
        key=lambda chapter: (
            chapter["order"] is None,
            str(chapter["order"] if chapter["order"] is not None else chapter["id"]),
            chapter["id"],
        )
    )
    return {"chapters": chapters, "errors": errors, "capabilities": capabilities}


class StudioHandler(SimpleHTTPRequestHandler):
    server_version = "SprintStudio/1.2"

    def __init__(self, *args, **kwargs):
        self._response_range: tuple[int, int] | None = None
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_head(self):
        """Serve static files with the byte ranges required by browser media players."""
        self._response_range = None
        range_header = self.headers.get("Range", "").strip()
        if not range_header:
            return super().send_head()

        path = Path(self.translate_path(self.path))
        if not path.is_file():
            return super().send_head()

        match = re.fullmatch(r"bytes=(\d*)-(\d*)", range_header)
        file_size = path.stat().st_size
        if not match or file_size <= 0:
            self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
            self.send_header("Content-Range", f"bytes */{file_size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None

        start_text, end_text = match.groups()
        if not start_text and not end_text:
            start = file_size
            end = file_size - 1
        elif not start_text:
            suffix_length = min(int(end_text), file_size)
            start = file_size - suffix_length
            end = file_size - 1
        else:
            start = int(start_text)
            end = min(int(end_text), file_size - 1) if end_text else file_size - 1

        if start < 0 or start >= file_size or end < start:
            self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
            self.send_header("Content-Range", f"bytes */{file_size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None

        source = path.open("rb")
        self._response_range = (start, end)
        self.send_response(HTTPStatus.PARTIAL_CONTENT)
        self.send_header("Content-Type", self.guess_type(str(path)))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Last-Modified", self.date_time_string(path.stat().st_mtime))
        self.end_headers()
        return source

    def copyfile(self, source, outputfile) -> None:
        if not self._response_range:
            super().copyfile(source, outputfile)
            return
        start, end = self._response_range
        source.seek(start)
        remaining = end - start + 1
        while remaining > 0:
            chunk = source.read(min(64 * 1024, remaining))
            if not chunk:
                break
            outputfile.write(chunk)
            remaining -= len(chunk)

    def end_headers(self) -> None:
        if urlsplit(self.path).path.startswith(("/studio.html", "/assets/studio.", "/assets/chapter.")) or urlsplit(self.path).path == "/content/studio-audio-overrides.json":
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, payload: dict, status: HTTPStatus = HTTPStatus.OK) -> None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        request_path = unquote(urlsplit(self.path).path)
        if request_path == "/api/course-catalog":
            self.send_json(build_course_catalog())
            return
        if request_path == "/api/denoise/status":
            available = bool(FFMPEG and DEEP_FILTER.is_file() and os.access(DEEP_FILTER, os.X_OK))
            self.send_json(
                {
                    "available": available,
                    "engine": "DeepFilterNet3",
                    "version": "0.5.6",
                    "local": True,
                    "audioGain": COURSE_AUDIO_GAIN,
                    "audioGainDb": COURSE_AUDIO_GAIN_DB,
                    "ffmpeg": bool(FFMPEG),
                    "binary": DEEP_FILTER.is_file(),
                }
            )
            return
        if self.is_blocked_path(request_path):
            self.send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
            return
        super().do_GET()

    def do_HEAD(self) -> None:
        request_path = unquote(urlsplit(self.path).path)
        if self.is_blocked_path(request_path):
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        super().do_HEAD()

    @staticmethod
    def is_blocked_path(request_path: str) -> bool:
        parts = [part for part in request_path.split("/") if part]
        return any(part.startswith(".") for part in parts) or bool(parts and parts[0] in {"tools", "scripts"})

    def request_content_length(self) -> int:
        try:
            return int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return 0

    def receive_upload(self, target: Path, content_length: int) -> None:
        remaining = content_length
        with target.open("wb") as output:
            while remaining:
                chunk = self.rfile.read(min(1024 * 1024, remaining))
                if not chunk:
                    raise RuntimeError("The recording upload ended unexpectedly.")
                output.write(chunk)
                remaining -= len(chunk)

    @staticmethod
    def catalog_lesson(chapter_id: str, lesson_id: str) -> dict | None:
        for chapter in build_course_catalog()["chapters"]:
            if chapter["id"] != chapter_id:
                continue
            return next((lesson for lesson in chapter["lessons"] if lesson["id"] == lesson_id), None)
        return None

    def publish_course_audio(self) -> None:
        if not FFMPEG or not FFPROBE:
            self.send_json({"error": "ffmpeg and ffprobe are required to publish course audio."}, HTTPStatus.SERVICE_UNAVAILABLE)
            return

        content_length = self.request_content_length()
        if content_length <= 0:
            self.send_json({"error": "No recording was received."}, HTTPStatus.BAD_REQUEST)
            return
        if content_length > MAX_UPLOAD_BYTES:
            self.send_json({"error": "Recording exceeds the 750 MB local limit."}, HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
            return

        chapter_id = unquote(self.headers.get("X-Chapter-Id", "").strip())
        lesson_id = unquote(self.headers.get("X-Lesson-Id", "").strip())
        take_id = unquote(self.headers.get("X-Take-Id", "take").strip())
        source_variant = self.headers.get("X-Source-Variant", "source").strip()
        capture_mode = self.headers.get("X-Capture-Mode", "audio").strip().lower()
        camera_auto_frame = self.headers.get("X-Camera-Auto-Frame", "false").strip().lower() == "true"
        camera_background_removed = self.headers.get("X-Camera-Background-Removed", "false").strip().lower() == "true"
        camera_processor = self.headers.get("X-Camera-Processor", "").strip()[:80]
        camera_effects = {
            "autoFrame": camera_auto_frame,
            "removeBackground": camera_background_removed,
            "transparentBackground": camera_background_removed,
            "processor": camera_processor or "local-browser",
        } if camera_auto_frame or camera_background_removed else None
        incoming_content_type = self.headers.get("Content-Type", "").strip().lower()
        expects_video = capture_mode in {"camera", "screen"} or incoming_content_type.startswith("video/")
        incoming_gain = self.headers.get("X-Audio-Gain-Applied")
        lesson_metadata = self.catalog_lesson(chapter_id, lesson_id) if chapter_id and lesson_id else None
        if not lesson_metadata:
            self.send_json({"error": "The selected chapter or lesson does not exist."}, HTTPStatus.BAD_REQUEST)
            return
        if source_variant not in {"source", "clean"}:
            self.send_json({"error": "Unknown recording variant."}, HTTPStatus.BAD_REQUEST)
            return

        scene_index_header = self.headers.get("X-Scene-Index")
        scene_count_header = self.headers.get("X-Scene-Count")
        is_scene_recording = scene_index_header is not None or scene_count_header is not None
        scene_index: int | None = None
        scene_count: int | None = None
        if is_scene_recording:
            try:
                scene_index = int(scene_index_header or "")
                scene_count = int(scene_count_header or "")
            except ValueError:
                self.send_json({"error": "Invalid slide index or slide count."}, HTTPStatus.BAD_REQUEST)
                return
            expected_count = int(lesson_metadata.get("sceneCount") or 0)
            if scene_count != expected_count or scene_index < 0 or scene_index >= scene_count:
                self.send_json({"error": "The selected slide does not exist in this lesson."}, HTTPStatus.BAD_REQUEST)
                return

        safe_chapter_id = safe_identifier(chapter_id, "chapter")
        safe_lesson_id = safe_identifier(lesson_id, "lesson")
        safe_take_id = safe_identifier(take_id, "take")
        timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        scene_label = f"-scene-{scene_index + 1:02d}" if scene_index is not None else ""
        filename = f"{safe_lesson_id}{scene_label}-{timestamp}-{safe_take_id[:12]}.mp3"
        output_directory = ROOT / "audio" / "studio" / safe_chapter_id
        output_path = output_directory / filename
        staged_output_path = output_directory / f".{filename}.tmp"
        video_filename = f"{safe_lesson_id}{scene_label}-{timestamp}-{safe_take_id[:12]}.webm"
        video_output_path: Path | None = None
        staged_video_path: Path | None = None
        temp_dir = Path(tempfile.mkdtemp(prefix="sprint-publish-audio-"))

        try:
            source_path = temp_dir / "recording.media"
            converted_path = temp_dir / filename
            self.receive_upload(source_path, content_length)
            has_video = media_has_video(source_path)
            if expects_video and not has_video:
                raise RuntimeError(
                    "טייק הווידאו שנבחר מכיל גרסה נקייה של קול בלבד. הפעילו ניקוי מחדש, ואז פרסמו את הווידאו הנקי."
                )
            if has_video:
                video_output_path = output_directory / video_filename
                staged_video_path = output_directory / f".{video_filename}.tmp"
            required_filter = adjustment_filter(incoming_gain)
            gain_filter = ["-af", required_filter] if required_filter else []
            run_command(
                [
                    FFMPEG,
                    "-y",
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-i",
                    str(source_path),
                    "-vn",
                    *gain_filter,
                    "-ac",
                    "1",
                    "-ar",
                    "48000",
                    "-c:a",
                    "libmp3lame",
                    "-b:a",
                    "192k",
                    str(converted_path),
                ]
            )
            output_directory.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(converted_path, staged_output_path)
            os.replace(staged_output_path, output_path)
            if video_output_path and staged_video_path:
                shutil.copyfile(source_path, staged_video_path)
                os.replace(staged_video_path, video_output_path)
            duration = probe_audio_duration(output_path)
            with COURSE_AUDIO_LOCK:
                overrides = load_audio_overrides()
                key = audio_override_key(chapter_id, lesson_id)
                published_at = datetime.now(timezone.utc).isoformat()
                if is_scene_recording:
                    existing = overrides["lessons"].get(key)
                    if not isinstance(existing, dict) or existing.get("mode") != "scenes" or existing.get("sceneCount") != scene_count:
                        existing = {
                            "chapterId": chapter_id,
                            "lessonId": lesson_id,
                            "mode": "scenes",
                            "sceneCount": scene_count,
                            "scenes": {},
                        }
                    scene_publication = {
                        "index": scene_index,
                        "takeId": take_id,
                        "source": source_variant,
                        "audioGain": COURSE_AUDIO_GAIN,
                        "audio": f"../{output_path.relative_to(ROOT).as_posix()}",
                        "audioUrl": project_url(output_path),
                        "duration": duration,
                        "publishedAt": published_at,
                    }
                    if video_output_path:
                        scene_publication.update(
                            {
                                "captureMode": capture_mode,
                                "video": f"../{video_output_path.relative_to(ROOT).as_posix()}",
                                "videoUrl": project_url(video_output_path),
                            }
                        )
                        if camera_effects:
                            scene_publication["cameraEffects"] = camera_effects
                    existing["scenes"][str(scene_index)] = scene_publication
                    existing["complete"] = all(str(index) in existing["scenes"] for index in range(scene_count))
                    existing["publishedAt"] = published_at
                    for field in ("audio", "audioUrl", "sceneStarts", "sceneDurations", "duration"):
                        existing.pop(field, None)
                    if existing["complete"]:
                        existing.update(assemble_scene_audio(existing, output_directory, safe_lesson_id, timestamp, temp_dir))
                        existing["source"] = "clean"
                        existing["audioGain"] = COURSE_AUDIO_GAIN
                    published = existing
                else:
                    published = {
                        "chapterId": chapter_id,
                        "lessonId": lesson_id,
                        "takeId": take_id,
                        "source": source_variant,
                        "audioGain": COURSE_AUDIO_GAIN,
                        "audio": f"../{output_path.relative_to(ROOT).as_posix()}",
                        "audioUrl": project_url(output_path),
                        "duration": duration,
                        "publishedAt": published_at,
                    }
                    if video_output_path:
                        published.update(
                            {
                                "captureMode": capture_mode,
                                "video": f"../{video_output_path.relative_to(ROOT).as_posix()}",
                                "videoUrl": project_url(video_output_path),
                            }
                        )
                        if camera_effects:
                            published["cameraEffects"] = camera_effects
                overrides["lessons"][key] = published
                write_audio_overrides(overrides)
            self.send_json({"published": published})
        except subprocess.TimeoutExpired:
            self.send_json({"error": "Audio publishing timed out."}, HTTPStatus.GATEWAY_TIMEOUT)
        except Exception as error:
            self.send_json({"error": str(error)}, HTTPStatus.INTERNAL_SERVER_ERROR)
        finally:
            staged_output_path.unlink(missing_ok=True)
            if staged_video_path:
                staged_video_path.unlink(missing_ok=True)
            shutil.rmtree(temp_dir, ignore_errors=True)

    def apply_audio_gain_upload(self) -> None:
        if not FFMPEG:
            self.send_json({"error": "ffmpeg is required to apply course audio gain."}, HTTPStatus.SERVICE_UNAVAILABLE)
            return

        content_length = self.request_content_length()
        if content_length <= 0:
            self.send_json({"error": "No recording was received."}, HTTPStatus.BAD_REQUEST)
            return
        if content_length > MAX_UPLOAD_BYTES:
            self.send_json({"error": "Recording exceeds the 750 MB local limit."}, HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
            return

        capture_mode = self.headers.get("X-Capture-Mode", "audio")
        lesson_id = self.headers.get("X-Lesson-Id", "lesson")
        incoming_gain = self.headers.get("X-Audio-Gain-Applied")
        required_filter = adjustment_filter(incoming_gain)
        gain_filter = ["-af", required_filter] if required_filter else []
        safe_lesson_id = safe_identifier(lesson_id, "lesson")
        has_video = capture_mode in {"camera", "screen"}
        temp_dir = Path(tempfile.mkdtemp(prefix="sprint-audio-gain-"))

        try:
            source_path = temp_dir / "source.media"
            self.receive_upload(source_path, content_length)
            if has_video:
                output_path = temp_dir / f"{safe_lesson_id}-clean.webm"
                run_command(
                    [
                        FFMPEG,
                        "-y",
                        "-hide_banner",
                        "-loglevel",
                        "error",
                        "-i",
                        str(source_path),
                        "-map",
                        "0:v:0",
                        "-map",
                        "0:a:0",
                        *gain_filter,
                        "-c:v",
                        "copy",
                        "-c:a",
                        "libopus",
                        "-b:a",
                        "192k",
                        "-shortest",
                        str(output_path),
                    ]
                )
                content_type = "video/webm"
            else:
                output_path = temp_dir / f"{safe_lesson_id}-clean.mp3"
                run_command(
                    [
                        FFMPEG,
                        "-y",
                        "-hide_banner",
                        "-loglevel",
                        "error",
                        "-i",
                        str(source_path),
                        "-vn",
                        *gain_filter,
                        "-c:a",
                        "libmp3lame",
                        "-b:a",
                        "192k",
                        str(output_path),
                    ]
                )
                content_type = "audio/mpeg"

            file_size = output_path.stat().st_size
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(file_size))
            self.send_header("X-Audio-Gain", str(COURSE_AUDIO_GAIN))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            with output_path.open("rb") as source:
                shutil.copyfileobj(source, self.wfile, length=1024 * 1024)
        except subprocess.TimeoutExpired:
            self.send_json({"error": "Audio gain processing timed out."}, HTTPStatus.GATEWAY_TIMEOUT)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as error:
            self.send_json({"error": str(error)}, HTTPStatus.INTERNAL_SERVER_ERROR)
        finally:
            shutil.rmtree(temp_dir, ignore_errors=True)

    def do_DELETE(self) -> None:
        parsed = urlsplit(self.path)
        if parsed.path != "/api/course-audio":
            self.send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
            return
        query = parse_qs(parsed.query)
        chapter_id = query.get("chapterId", [""])[0]
        lesson_id = query.get("lessonId", [""])[0]
        scene_index_value = query.get("sceneIndex", [None])[0]
        if not chapter_id or not lesson_id:
            self.send_json({"error": "chapterId and lessonId are required."}, HTTPStatus.BAD_REQUEST)
            return
        scene_index: int | None = None
        if scene_index_value is not None:
            try:
                scene_index = int(scene_index_value)
            except ValueError:
                self.send_json({"error": "sceneIndex must be a number."}, HTTPStatus.BAD_REQUEST)
                return
            if scene_index < 0:
                self.send_json({"error": "sceneIndex must be zero or greater."}, HTTPStatus.BAD_REQUEST)
                return
        with COURSE_AUDIO_LOCK:
            overrides = load_audio_overrides()
            key = audio_override_key(chapter_id, lesson_id)
            published = overrides["lessons"].get(key)
            if scene_index is None:
                removed = overrides["lessons"].pop(key, None)
                published = None
            else:
                removed = None
                if isinstance(published, dict) and published.get("mode") == "scenes":
                    removed = published.get("scenes", {}).pop(str(scene_index), None)
                    if published.get("scenes"):
                        published["complete"] = False
                        published["publishedAt"] = datetime.now(timezone.utc).isoformat()
                        for field in ("audio", "audioUrl", "sceneStarts", "sceneDurations", "duration"):
                            published.pop(field, None)
                        overrides["lessons"][key] = published
                    else:
                        overrides["lessons"].pop(key, None)
                        published = None
            write_audio_overrides(overrides)
        self.send_json(
            {
                "removed": bool(removed),
                "chapterId": chapter_id,
                "lessonId": lesson_id,
                "sceneIndex": scene_index,
                "published": published,
            }
        )

    def do_POST(self) -> None:
        request_path = urlsplit(self.path).path
        if request_path == "/api/course-audio":
            self.publish_course_audio()
            return
        if request_path == "/api/audio-gain":
            self.apply_audio_gain_upload()
            return
        if request_path != "/api/denoise":
            self.send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
            return

        if not FFMPEG or not DEEP_FILTER.is_file() or not os.access(DEEP_FILTER, os.X_OK):
            self.send_json(
                {"error": "DeepFilterNet is not installed. Run the studio setup first."},
                HTTPStatus.SERVICE_UNAVAILABLE,
            )
            return

        content_length = self.request_content_length()
        if content_length <= 0:
            self.send_json({"error": "No recording was received."}, HTTPStatus.BAD_REQUEST)
            return
        if content_length > MAX_UPLOAD_BYTES:
            self.send_json({"error": "Recording exceeds the 750 MB local limit."}, HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
            return
        if not PROCESSING_LOCK.acquire(blocking=False):
            self.send_json({"error": "Another recording is being cleaned. Please wait."}, HTTPStatus.CONFLICT)
            return

        capture_mode = self.headers.get("X-Capture-Mode", "audio")
        strength_name = self.headers.get("X-Denoise-Strength", "balanced")
        strength = STRENGTHS.get(strength_name, STRENGTHS["balanced"])
        lesson_id = self.headers.get("X-Lesson-Id", "lesson")
        safe_lesson_id = "".join(char for char in lesson_id if char.isalnum() or char in "-_") or "lesson"
        temp_dir = Path(tempfile.mkdtemp(prefix="sprint-denoise-"))

        try:
            source_path = temp_dir / "source.webm"
            self.receive_upload(source_path, content_length)

            wav_path = temp_dir / "source-48k.wav"
            run_command(
                [
                    FFMPEG,
                    "-y",
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-i",
                    str(source_path),
                    "-vn",
                    "-ac",
                    "1",
                    "-ar",
                    "48000",
                    "-c:a",
                    "pcm_s16le",
                    str(wav_path),
                ]
            )

            enhanced_dir = temp_dir / "enhanced"
            deep_filter_command = [
                str(DEEP_FILTER),
                "-D",
                "--atten-lim-db",
                strength["attenuation"],
                "-o",
                str(enhanced_dir),
            ]
            if strength["post_filter"]:
                deep_filter_command.append("--pf")
            deep_filter_command.append(str(wav_path))
            run_command(deep_filter_command)

            enhanced_wav = enhanced_dir / wav_path.name
            if not enhanced_wav.is_file():
                raise RuntimeError("DeepFilterNet did not create an output file.")

            has_video = capture_mode in {"camera", "screen"}
            if has_video:
                output_path = temp_dir / f"{safe_lesson_id}-clean.webm"
                run_command(
                    [
                        FFMPEG,
                        "-y",
                        "-hide_banner",
                        "-loglevel",
                        "error",
                        "-i",
                        str(source_path),
                        "-i",
                        str(enhanced_wav),
                        "-map",
                        "0:v:0",
                        "-map",
                        "1:a:0",
                        "-af",
                        COURSE_AUDIO_FILTER,
                        "-c:v",
                        "copy",
                        "-c:a",
                        "libopus",
                        "-b:a",
                        "192k",
                        "-shortest",
                        str(output_path),
                    ]
                )
                content_type = "video/webm"
            else:
                output_path = temp_dir / f"{safe_lesson_id}-clean.mp3"
                run_command(
                    [
                        FFMPEG,
                        "-y",
                        "-hide_banner",
                        "-loglevel",
                        "error",
                        "-i",
                        str(enhanced_wav),
                        "-af",
                        COURSE_AUDIO_FILTER,
                        "-c:a",
                        "libmp3lame",
                        "-b:a",
                        "192k",
                        str(output_path),
                    ]
                )
                content_type = "audio/mpeg"

            file_size = output_path.stat().st_size
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(file_size))
            self.send_header("Content-Disposition", f'attachment; filename="{output_path.name}"')
            self.send_header("X-Output-Filename", output_path.name)
            self.send_header("X-Denoise-Engine", "DeepFilterNet3")
            self.send_header("X-Denoise-Strength", strength_name)
            self.send_header("X-Audio-Gain", str(COURSE_AUDIO_GAIN))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            with output_path.open("rb") as source:
                shutil.copyfileobj(source, self.wfile, length=1024 * 1024)
        except subprocess.TimeoutExpired:
            self.send_json({"error": "Noise cleaning timed out."}, HTTPStatus.GATEWAY_TIMEOUT)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as error:
            self.send_json({"error": str(error)}, HTTPStatus.INTERNAL_SERVER_ERROR)
        finally:
            shutil.rmtree(temp_dir, ignore_errors=True)
            PROCESSING_LOCK.release()


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the local Sprint recording studio.")
    parser.add_argument("--port", type=int, default=4173)
    args = parser.parse_args()
    address = ("127.0.0.1", args.port)
    server = ThreadingHTTPServer(address, StudioHandler)
    print(f"Sprint Studio: http://127.0.0.1:{args.port}/studio.html", flush=True)
    print("DeepFilterNet processing stays on this computer.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
