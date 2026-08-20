#!/usr/bin/env python3
"""Local-only course studio server with DeepFilterNet post-processing."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parent.parent
DEEP_FILTER = ROOT / "tools" / "deepfilter" / "deep-filter"
FFMPEG = shutil.which("ffmpeg")
MAX_UPLOAD_BYTES = 750 * 1024 * 1024
PROCESSING_LOCK = threading.Lock()
STRENGTHS = {
    "gentle": {"attenuation": "12", "post_filter": False},
    "balanced": {"attenuation": "30", "post_filter": False},
    "strong": {"attenuation": "60", "post_filter": True},
}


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


class StudioHandler(SimpleHTTPRequestHandler):
    server_version = "SprintStudio/1.0"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self) -> None:
        if urlsplit(self.path).path.startswith(("/studio.html", "/assets/studio.")):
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
        if request_path == "/api/denoise/status":
            available = bool(FFMPEG and DEEP_FILTER.is_file() and os.access(DEEP_FILTER, os.X_OK))
            self.send_json(
                {
                    "available": available,
                    "engine": "DeepFilterNet3",
                    "version": "0.5.6",
                    "local": True,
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

    def do_POST(self) -> None:
        if urlsplit(self.path).path != "/api/denoise":
            self.send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
            return

        if not FFMPEG or not DEEP_FILTER.is_file() or not os.access(DEEP_FILTER, os.X_OK):
            self.send_json(
                {"error": "DeepFilterNet is not installed. Run the studio setup first."},
                HTTPStatus.SERVICE_UNAVAILABLE,
            )
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            content_length = 0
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
            remaining = content_length
            with source_path.open("wb") as target:
                while remaining:
                    chunk = self.rfile.read(min(1024 * 1024, remaining))
                    if not chunk:
                        raise RuntimeError("The recording upload ended unexpectedly.")
                    target.write(chunk)
                    remaining -= len(chunk)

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
