#!/usr/bin/env bash
# Turns the PNG frames into clips: 8 drawings a second, looped. The interview clip carries the voice.
# The voice is a Piper TTS voice (en_US "joe", CC0 dataset); see voice.sh.
# Usage: scripts/studio/sketch/make-clips.sh <work-dir> <voice-audio-file>
set -euo pipefail
W=${1:-/tmp/sketch}; VOICE=$2
mkdir -p "$W/media"
for n in paddy panels channel hands harvest road; do
  ffmpeg -nostdin -v error -y -stream_loop 9 -framerate 8 -i "$W/png/${n}_%02d.png" -t 12 -vf "fps=25,format=yuv420p" -c:v libx264 -preset fast -crf 20 "$W/media/$n.mp4"
done
ffmpeg -nostdin -v error -y -stream_loop 80 -framerate 8 -i "$W/png/interview_%02d.png" -i "$VOICE" -map 0:v -map 1:a -vf "fps=25,format=yuv420p" -c:v libx264 -preset fast -crf 20 -c:a aac -b:a 160k -shortest "$W/media/interview.mp4"
