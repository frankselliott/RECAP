import { probe, type ProbeInfo } from "./probe.js";
import { FFMPEG, run } from "./proc.js";

/**
 * Automatic material checks. Two kinds of finding:
 *  - "failure": the file definitely cannot be used (corrupt, no video, too short).
 *  - "warning": a subjective concern a person should look at. Phrased as practical advice,
 *    never as a score.
 */
export type CheckSeverity = "failure" | "warning";

export interface CheckFinding {
  code: string;
  severity: CheckSeverity;
  message: string;
  /** Practical next step for the contributor. */
  advice?: string;
  atSec?: number;
}

export interface MaterialReport {
  usable: boolean;
  probe?: ProbeInfo;
  findings: CheckFinding[];
  metrics: {
    meanVolumeDb?: number;
    maxVolumeDb?: number;
    silentFraction?: number;
    darkFraction?: number;
  };
}

export interface CheckOptions {
  expectSpeech?: boolean;
  minDurationSec?: number;
  maxDurationSec?: number;
  timeoutMs?: number;
}

export async function checkMaterial(path: string, opts: CheckOptions = {}): Promise<MaterialReport> {
  const { expectSpeech = false, minDurationSec = 1, maxDurationSec = 3 * 3600, timeoutMs = 5 * 60_000 } = opts;
  const findings: CheckFinding[] = [];
  const metrics: MaterialReport["metrics"] = {};

  let info: ProbeInfo;
  try {
    info = await probe(path);
  } catch {
    return {
      usable: false,
      findings: [
        {
          code: "unreadable",
          severity: "failure",
          message: "This file could not be opened as video.",
          advice: "Try uploading it again. If it keeps failing, export it from your phone or camera as MP4.",
        },
      ],
      metrics,
    };
  }

  if (!info.video) {
    findings.push({
      code: "no-video",
      severity: expectSpeech ? "warning" : "failure",
      message: "This file has no picture.",
      advice: expectSpeech ? "Audio-only interviews can be used, but a video recording is better." : undefined,
    });
  }
  if (info.durationSec < minDurationSec) {
    findings.push({ code: "too-short", severity: "failure", message: "This clip is too short to use." });
  }
  if (info.durationSec > maxDurationSec) {
    findings.push({ code: "too-long", severity: "failure", message: "This file is longer than the processing limit." });
  }
  if (info.video) {
    const short = Math.min(info.video.displayWidth, info.video.displayHeight);
    if (short < 480) {
      findings.push({
        code: "low-resolution",
        severity: "warning",
        message: "The picture is quite small and may look soft on large screens.",
        advice: "If you can, record at 1080p (Full HD) in your camera settings.",
      });
    }
    if (info.video.fps && info.video.fps < 20) {
      findings.push({ code: "low-frame-rate", severity: "warning", message: "The video looks choppy (low frame rate)." });
    }
  }
  if (!info.audio && expectSpeech) {
    findings.push({
      code: "no-audio",
      severity: "failure",
      message: "This interview has no sound.",
      advice: "Check the microphone is connected and record a short test before the interview.",
    });
  }

  // One decoding pass: integrity, loudness, silence and darkness.
  const args = ["-hide_banner", "-nostats", "-v", "info", "-i", path];
  if (info.audio) {
    args.push("-map", "0:a:0", "-af", "volumedetect,silencedetect=noise=-45dB:d=2", "-f", "null", "-");
  }
  if (info.video) {
    // sample ~2 frames per second at low resolution for picture checks
    args.push(
      "-map",
      "0:v:0",
      "-vf",
      "fps=2,scale=160:-2,blackdetect=d=1:pic_th=0.92:pix_th=0.12",
      "-f",
      "null",
      "-",
    );
  }
  const r = await run(FFMPEG, args, { timeoutMs });
  const decodeErrors = (r.stderr.match(/(Invalid data found|error while decoding|corrupt)/gi) ?? []).length;
  if (r.code !== 0 || decodeErrors > 5) {
    findings.push({
      code: "decode-errors",
      severity: r.code !== 0 ? "failure" : "warning",
      message: "Parts of this file appear damaged.",
      advice: "The upload may have been interrupted. Please upload the original file again.",
    });
  }

  const mean = r.stderr.match(/mean_volume:\s*(-?[\d.]+) dB/);
  const max = r.stderr.match(/max_volume:\s*(-?[\d.]+) dB/);
  if (mean) metrics.meanVolumeDb = Number(mean[1]);
  if (max) metrics.maxVolumeDb = Number(max[1]);

  const silences = [...r.stderr.matchAll(/silence_duration:\s*([\d.]+)/g)].map((m) => Number(m[1]));
  const silent = silences.reduce((s, x) => s + x, 0);
  if (info.durationSec > 0 && info.audio) metrics.silentFraction = Math.min(1, silent / info.durationSec);

  const blacks = [...r.stderr.matchAll(/black_duration:\s*([\d.]+)/g)].map((m) => Number(m[1]));
  const dark = blacks.reduce((s, x) => s + x, 0);
  if (info.durationSec > 0 && info.video) metrics.darkFraction = Math.min(1, dark / info.durationSec);

  if (info.audio && expectSpeech) {
    if (metrics.maxVolumeDb !== undefined && metrics.maxVolumeDb >= -0.1) {
      findings.push({
        code: "clipping",
        severity: "warning",
        message: "The sound may be distorted in loud moments.",
        advice: "Move the microphone a little further from the speaker, or ask them to speak slightly softer.",
      });
    }
    if (metrics.meanVolumeDb !== undefined && metrics.meanVolumeDb < -38) {
      findings.push({
        code: "quiet-speech",
        severity: "warning",
        message: "The speaker is difficult to hear.",
        advice: "Try moving the microphone closer or recording somewhere quieter.",
      });
    }
    if ((metrics.silentFraction ?? 0) > 0.6) {
      findings.push({
        code: "mostly-silent",
        severity: "warning",
        message: "Most of this recording is silent.",
        advice: "Check this is the interview recording and that the microphone was switched on.",
      });
    }
  }
  if ((metrics.darkFraction ?? 0) > 0.5) {
    findings.push({
      code: "mostly-dark",
      severity: "warning",
      message: "Much of this clip is very dark.",
      advice: "Film facing the light, or move somewhere brighter. Avoid filming towards a window.",
    });
  }

  return {
    usable: !findings.some((f) => f.severity === "failure"),
    probe: info,
    findings,
    metrics,
  };
}
