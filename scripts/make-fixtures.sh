#!/usr/bin/env bash
# Generates SYNTHETIC placeholder media for automated engine tests.
# These are not real footage and must never be presented as an editorial demonstration.
set -euo pipefail
OUT="${1:-fixtures/media}"
mkdir -p "$OUT"
FONT=/usr/share/fonts/opentype/inter/Inter-Bold.otf
ff() { ffmpeg -hide_banner -loglevel error -y "$@"; }

# "Interview": 60 s, 1080p25, tone bursts that mimic speech rhythm with natural pauses.
ff -f lavfi -i "testsrc2=s=1920x1080:r=25:d=60" \
   -f lavfi -i "aevalsrc='0.35*sin(2*PI*190*t)*(0.55+0.45*sin(2*PI*3.1*t))*lt(mod(t\,6.5)\,5.6)':s=48000:d=60" \
   -vf "drawtext=fontfile=$FONT:text='FIXTURE INTERVIEW %{pts\:hms}':x=60:y=60:fontsize=48:fontcolor=white:box=1:boxcolor=black@0.5" \
   -c:v libx264 -preset veryfast -crf 23 -c:a aac -b:a 128k -shortest "$OUT/interview.mp4"

# B-roll 1: landscape with ambient noise (natural sound).
ff -f lavfi -i "mandelbrot=s=1920x1080:r=25" -f lavfi -i "anoisesrc=color=pink:amplitude=0.08:d=15" -t 15 \
   -vf "drawtext=fontfile=$FONT:text='FIXTURE B-ROLL A':x=60:y=60:fontsize=48:fontcolor=white" \
   -c:v libx264 -preset veryfast -crf 23 -c:a aac -shortest "$OUT/broll-wide.mp4"

# B-roll 2: vertical phone clip, HEVC in MOV, no audio.
ff -f lavfi -i "life=s=540x960:r=30:mold=10:ratio=0.2:death_color=#1b3a4b:life_color=#e9c46a,scale=1080:1920:flags=neighbor" -t 12 \
   -vf "drawtext=fontfile=$FONT:text='FIXTURE VERTICAL':x=60:y=120:fontsize=64:fontcolor=white" \
   -c:v libx265 -preset ultrafast -x265-params log-level=error -tag:v hvc1 "$OUT/broll-vertical.mov"

# B-roll 3: detail shot, 720p, with ambience.
ff -f lavfi -i "cellauto=s=1280x720:r=25:rule=110,format=yuv420p" -f lavfi -i "anoisesrc=color=brown:amplitude=0.05:d=10" -t 10 \
   -c:v libx264 -preset veryfast -crf 23 -c:a aac -shortest "$OUT/broll-detail.mp4"

# Corrupt file for failure tests.
head -c 200000 "$OUT/interview.mp4" > "$OUT/truncated.mp4"

# Quiet interview for audio-warning tests.
ff -f lavfi -i "color=c=gray:s=1280x720:r=25:d=8" -f lavfi -i "aevalsrc='0.004*sin(2*PI*200*t)':s=48000:d=8" \
   -c:v libx264 -preset veryfast -c:a aac -shortest "$OUT/quiet.mp4"

# Neutral placeholder logo (not a real organisation's mark).
ff -f lavfi -i "color=c=black@0.0:s=600x200,format=rgba" -frames:v 1 \
   -vf "drawtext=fontfile=$FONT:text='DEMO ASSOCIATION':x=(w-tw)/2:y=(h-th)/2:fontsize=56:fontcolor=white" "$OUT/logo.png"
# Second fictional association's placeholder logo (different identity for repeatability tests).
ff -f lavfi -i "color=c=black@0.0:s=720x200,format=rgba" -frames:v 1 \
   -vf "drawtext=fontfile=$FONT:text='SSA':x=40:y=(h-th)/2:fontsize=44:fontcolor=0x1E2A38:box=1:boxcolor=0xF2C14E:boxborderw=24,drawtext=fontfile=$FONT:text='SAMPLE STORAGE ALLIANCE':x=160:y=(h-th)/2:fontsize=30:fontcolor=white" "$OUT/logo-b.png"

# Synthetic SPEECH interview (computer voice, fictional script) for transcription and
# editorial-selection tests. Needs espeak-ng; skipped when it is not installed.
if command -v espeak-ng >/dev/null; then
  SCRIPT="My name is Placeholder Speaker and this is a fictional test recording made by a computer voice. \
We run a small food processing business, and power cuts were stopping our production lines several times a week. \
Last year we looked at putting solar panels on the factory roof. \
The hardest part was finance. The bank asked for two years of electricity bills and a quote from a certified installer. \
Our association helped us find an installer and explained what the bank needed. \
The panels have been running for six months now. We still have some power cuts, but production rarely stops. \
My advice to other businesses is to collect your bills before the first meeting with the bank. It saves weeks."
  espeak-ng -s 155 -g 8 -w "$OUT/speech.wav" "$SCRIPT"
  ff -f lavfi -i "testsrc2=s=1920x1080:r=25" -i "$OUT/speech.wav" \
     -vf "drawtext=fontfile=$FONT:text='SYNTHETIC VOICE FIXTURE %{pts\:hms}':x=60:y=60:fontsize=48:fontcolor=white:box=1:boxcolor=black@0.5" \
     -c:v libx264 -preset veryfast -crf 23 -c:a aac -b:a 128k -ar 48000 -ac 2 -shortest "$OUT/interview-speech.mp4"
  rm -f "$OUT/speech.wav"
  # A second fictional speaker for the second association (different voice, story and format).
  SCRIPT_B="This is a fictional test recording made by a computer voice for a demonstration. \
I manage operations at a small cold storage company. \
We wanted to add a battery to store power from our solar system for the evening. \
The barrier was the grid connection rules. The network operator asked for a new study that took four months. \
Our association brought several members together and asked the regulator to publish one clear process. \
That process now exists, and our battery has been approved. \
If you are planning storage, ask your association about the connection process before you sign anything."
  espeak-ng -v en-gb -s 150 -p 35 -g 8 -w "$OUT/speech-b.wav" "$SCRIPT_B"
  ff -f lavfi -i "testsrc=s=1920x1080:r=25" -i "$OUT/speech-b.wav" \
     -vf "hue=h=90,drawtext=fontfile=$FONT:text='SYNTHETIC VOICE FIXTURE B %{pts\:hms}':x=60:y=60:fontsize=48:fontcolor=white:box=1:boxcolor=black@0.5" \
     -c:v libx264 -preset veryfast -crf 23 -c:a aac -b:a 128k -ar 48000 -ac 2 -shortest "$OUT/interview-speech-b.mp4"
  rm -f "$OUT/speech-b.wav"
fi
echo "fixtures written to $OUT"
