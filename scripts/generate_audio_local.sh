#!/usr/bin/env bash
set -euo pipefail

project_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
audio_dir="$project_dir/audio"
mkdir -p "$audio_dir"

index=0
jq -r '.lessons[] | [.audio, .transcript] | @tsv' "$project_dir/content/chapter-02.json" |
while IFS=$'\t' read -r relative_audio transcript; do
  index=$((index + 1))
  filename="$(basename "$relative_audio")"
  wav_path="/tmp/sprint-linux-pilot-${index}.wav"
  espeak-ng -v he -s 150 -p 42 -a 145 -w "$wav_path" "$transcript"
  ffmpeg -hide_banner -loglevel error -y -i "$wav_path" -codec:a libmp3lame -b:a 128k "$audio_dir/$filename"
  printf 'generated audio/%s\n' "$filename"
done
