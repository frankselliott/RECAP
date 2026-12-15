"""Builds the sample film's voice track with Piper TTS and records where each answer sits.

Voice: Piper "en_US-joe-medium" (its dataset is CC0). It is a synthetic voice and the film says so.
  python3 -m venv .venv-piper && .venv-piper/bin/pip install piper-tts
  python3 scripts/studio/sketch/voice.py <work> [voice.onnx] [piper-binary]
Reads the answers from snapshot.json; writes <work>/voice/ex<n>.wav, voice.wav and offsets.json.
"""
import json, subprocess, sys, wave, os

work = sys.argv[1] if len(sys.argv) > 1 else "/tmp/sk3"
model = sys.argv[2] if len(sys.argv) > 2 else "/tmp/voices/en_US-joe-medium.onnx"
piper = sys.argv[3] if len(sys.argv) > 3 else "piper"
snap = json.load(open("apps/web/public/sample/solar-pump-technicians/snapshot.json"))
os.makedirs(f"{work}/voice", exist_ok=True)
frames, offsets, rate = b"", [], None
for e in snap["cut"]["excerpts"]:
    path = f"{work}/voice/ex{e['n']}.wav"
    subprocess.run([piper, "--model", model, "--length-scale", "1.08", "--sentence-silence", "0.35", "--output_file", path], input=e["text"].encode(), check=True)
    w = wave.open(path); rate = rate or w.getframerate(); data = w.readframes(w.getnframes())
    if not frames: frames = b"\x00\x00" * int(rate * 0.5)
    start = len(frames) / 2 / rate; frames += data
    offsets.append({"n": e["n"], "in": round(start, 3), "out": round(len(frames) / 2 / rate, 3)})
    frames += b"\x00\x00" * rate  # a second between answers
out = wave.open(f"{work}/voice/voice.wav", "wb"); out.setnchannels(1); out.setsampwidth(2); out.setframerate(rate); out.writeframes(frames); out.close()
json.dump(offsets, open(f"{work}/voice/offsets.json", "w"))
print(offsets)
