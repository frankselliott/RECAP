import { FFPROBE, runOk } from "./proc.js";

export interface ProbeInfo {
  formatName: string;
  durationSec: number;
  sizeBytes: number;
  video?: {
    codec: string;
    width: number;
    height: number;
    /** Display dimensions after rotation metadata is applied. */
    displayWidth: number;
    displayHeight: number;
    rotation: number;
    fps: number;
    pixFmt?: string;
    /** Length of the picture alone. It can be shorter than the file when the sound runs on. */
    durationSec?: number;
  };
  audio?: {
    codec: string;
    sampleRate: number;
    channels: number;
  };
  creationTime?: string;
}

interface RawStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  pix_fmt?: string;
  sample_rate?: string;
  channels?: number;
  duration?: string;
  tags?: Record<string, string>;
  side_data_list?: Array<{ rotation?: number }>;
}

function parseRate(rate?: string): number {
  if (!rate) return 0;
  const [n, d] = rate.split("/").map(Number);
  if (!n || !d) return 0;
  return n / d;
}

export async function probe(path: string): Promise<ProbeInfo> {
  const r = await runOk(
    FFPROBE,
    ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", "--", path],
    { timeoutMs: 60_000 },
  );
  const j = JSON.parse(r.stdout) as {
    format?: { format_name?: string; duration?: string; size?: string; tags?: Record<string, string> };
    streams?: RawStream[];
  };
  const v = j.streams?.find((s) => s.codec_type === "video");
  const a = j.streams?.find((s) => s.codec_type === "audio");
  const info: ProbeInfo = {
    formatName: j.format?.format_name ?? "unknown",
    durationSec: Number(j.format?.duration ?? 0),
    sizeBytes: Number(j.format?.size ?? 0),
    creationTime: j.format?.tags?.creation_time,
  };
  if (v && v.width && v.height) {
    const rotRaw =
      v.side_data_list?.find((s) => typeof s.rotation === "number")?.rotation ??
      Number(v.tags?.rotate ?? 0);
    const rotation = ((Math.round(rotRaw) % 360) + 360) % 360;
    const swap = rotation === 90 || rotation === 270;
    info.video = {
      codec: v.codec_name ?? "unknown",
      width: v.width,
      height: v.height,
      displayWidth: swap ? v.height : v.width,
      displayHeight: swap ? v.width : v.height,
      rotation,
      fps: parseRate(v.avg_frame_rate) || parseRate(v.r_frame_rate),
      pixFmt: v.pix_fmt,
      ...(Number(v.duration) > 0 ? { durationSec: Number(v.duration) } : {}),
    };
  }
  if (a) {
    info.audio = {
      codec: a.codec_name ?? "unknown",
      sampleRate: Number(a.sample_rate ?? 0),
      channels: a.channels ?? 0,
    };
  }
  return info;
}

/**
 * Where a file's picture really ends: the end of its last video packet. A stream's declared duration
 * can overstate it (one stand-in interview claimed 86.4 s of picture but its frames stopped at 78.3 s),
 * and seeking into that missing stretch gives FFmpeg nothing to show. Reads packet headers only, no decoding.
 */
export async function pictureEndSec(path: string): Promise<number | undefined> {
  const r = await runOk(
    FFPROBE,
    ["-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time,duration_time", "-of", "csv=p=0", "--", path],
    { timeoutMs: 120_000 },
  );
  let end = 0;
  let frames = 0;
  for (const line of r.stdout.split("\n")) {
    const [pts = NaN, dur = NaN] = line.split(",").map(Number);
    if (!Number.isFinite(pts)) continue;
    frames++;
    end = Math.max(end, pts + (Number.isFinite(dur) ? dur : 0));
  }
  return frames ? end : undefined;
}
