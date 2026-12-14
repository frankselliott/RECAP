import { spawn } from "node:child_process";

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export class ProcessError extends Error {
  constructor(
    message: string,
    public readonly result?: RunResult,
  ) {
    super(message);
  }
}

/**
 * Run a binary with an argument array (never a shell string) and a hard timeout.
 * Output is capped so a misbehaving process cannot exhaust memory.
 */
export function run(
  bin: string,
  args: string[],
  opts: { timeoutMs?: number; cwd?: string; maxOutputBytes?: number } = {},
): Promise<RunResult> {
  const { timeoutMs = 10 * 60_000, cwd, maxOutputBytes = 8 * 1024 * 1024 } = opts;
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, shell: false, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const cap = (buf: string, chunk: Buffer) =>
      buf.length > maxOutputBytes ? buf : buf + chunk.toString("utf8");
    child.stdout.on("data", (c: Buffer) => (stdout = cap(stdout, c)));
    child.stderr.on("data", (c: Buffer) => (stderr = cap(stderr, c)));
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new ProcessError(`${bin} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new ProcessError(`${bin} failed to start: ${e.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

export async function runOk(bin: string, args: string[], opts?: Parameters<typeof run>[2]) {
  const r = await run(bin, args, opts);
  if (r.code !== 0) {
    throw new ProcessError(`${bin} exited ${r.code}: ${r.stderr.slice(-2000)}`, r);
  }
  return r;
}

export const FFMPEG = process.env.FFMPEG_PATH ?? "ffmpeg";
export const FFPROBE = process.env.FFPROBE_PATH ?? "ffprobe";
