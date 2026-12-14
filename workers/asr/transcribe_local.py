"""Local speech-to-text with word timestamps (faster-whisper, CPU).

Used by the engine's `local-whisper` transcription adapter. Reads one audio or
video file and prints a single JSON object to stdout:

  {"language": "en", "durationSec": 12.3, "provider": "local-whisper",
   "model": "base", "words": [{"start": 0.1, "end": 0.4, "text": "We", "confidence": 0.98}],
   "segments": [{"start": 0.1, "end": 4.2, "text": "..."}]}

No network access is needed once the model is cached (WHISPER_CACHE_DIR).
"""
import argparse
import json
import os
import subprocess
import sys


def decode_audio(path: str):
    """Decode to 16 kHz mono float32 with the system FFmpeg (argument list, no shell).

    Avoids faster-whisper's PyAV decoder, whose API differs between versions.
    """
    import numpy as np

    raw = subprocess.run(
        ["ffmpeg", "-nostdin", "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "-"],
        check=True,
        capture_output=True,
        timeout=600,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("input")
    ap.add_argument("--model", default=os.environ.get("WHISPER_MODEL", "base"))
    ap.add_argument("--language", default=None)
    args = ap.parse_args()

    from faster_whisper import WhisperModel  # imported late so --help works without it

    model = WhisperModel(
        args.model,
        device="cpu",
        compute_type="int8",
        download_root=os.environ.get("WHISPER_CACHE_DIR"),
    )
    segments, info = model.transcribe(
        decode_audio(args.input),
        language=args.language,
        word_timestamps=True,
        vad_filter=False,
        beam_size=5,
        condition_on_previous_text=False,
    )
    words, segs = [], []
    for s in segments:
        segs.append({"start": round(s.start, 3), "end": round(s.end, 3), "text": s.text.strip()})
        for w in s.words or []:
            text = w.word.strip()
            if text:
                words.append({
                    "start": round(w.start, 3),
                    "end": round(w.end, 3),
                    "text": text,
                    "confidence": round(w.probability, 3),
                })
    json.dump({
        "provider": "local-whisper",
        "model": args.model,
        "language": info.language,
        "durationSec": round(info.duration, 3),
        "words": words,
        "segments": segs,
    }, sys.stdout, ensure_ascii=False)
    return 0


if __name__ == "__main__":
    sys.exit(main())
