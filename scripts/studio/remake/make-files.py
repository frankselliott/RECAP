"""Builds the drawn replacement for every file of the held demo stories.

Each new file is as long as the file it replaces. Interviews keep their (synthetic) voice; supporting
clips go silent, because their stand-in sound can carry real people's voices. The picture becomes
drawings over a real, people-free frame. Writes <export>/<key>/new/*.mp4 and manifest.json for replace.ts.

  python3 scripts/studio/remake/make-files.py <export-dir> <png-dir>
"""
import json, os, subprocess, sys

export, png = sys.argv[1], sys.argv[2]
SCENES = {
    "pumps": {"e8e6a64c": "interview", "893180f4": "channel", "b79e81e1": "panels", "33b7395a": "paddy", "0a4131a8": "hands", "f629b2ce": "harvest"},
    "factory": {"9dae527f": "f_interview", "7f063021": "f_roof", "a3079678": "f_floor", "0b74ce57": "f_sewing", "b1e9b2d7": "f_aerial"},
    "bakery": {"26e7ad61": "b_interview", "f94ccf20": "b_roof", "d7ff3023": "b_establishing", "0e116e3a": "b_street"},
    "installers": {"1cb7c78a": "i_interview", "55a763b8": "i_checklist", "94fbf7c7": "i_aerial", "950e2744": "i_array", "9d76702d": "i_connector"},
}
for key, scenes in SCENES.items():
    media = json.load(open(f"{export}/{key}/media.json"))["media"]
    os.makedirs(f"{export}/{key}/new", exist_ok=True)
    manifest = {"replace": [], "drop": []}
    for m in media:
        scene = scenes.get(m["id"][:8])
        if not scene:
            raise SystemExit(f"{key}: no drawing for {m['file']}")
        src = f"{export}/{key}/files/{m['file']}"
        dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src]))
        has_audio = m["role"] == "interview"
        out = f"{m['file'][9:].rsplit('.', 1)[0]}-drawn.mp4"
        cmd = ["ffmpeg", "-nostdin", "-v", "error", "-y", "-stream_loop", "-1", "-framerate", "8", "-i", f"{png}/{scene}_%02d.png"]
        cmd += ["-i", src, "-map", "0:v", "-map", "1:a"] if has_audio else ["-map", "0:v"]
        cmd += ["-t", f"{dur:.3f}", "-vf", "fps=25,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "24", "-movflags", "+faststart"]
        cmd += ["-c:a", "aac", "-b:a", "128k"] if has_audio else []
        subprocess.run(cmd + [f"{export}/{key}/new/{out}"], check=True)
        manifest["replace"].append({"mediaId": m["id"], "file": out, "note": f"drawn over a real frame ({scene}), interview voice kept" if has_audio else f"drawn over a real frame ({scene}), silent"})
        print(key, m["file"], "->", out, f"{dur:.1f}s", "with sound" if has_audio else "silent")
    json.dump(manifest, open(f"{export}/{key}/new/manifest.json", "w"), indent=1)
