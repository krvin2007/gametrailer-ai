import { randomUUID } from "crypto";
import { mkdir, stat, writeFile } from "fs/promises";
import { createWriteStream } from "fs";
import os from "os";
import path from "path";
import { spawn } from "child_process";
import { pipeline } from "stream/promises";
import { Readable } from "stream";

function json(data, init = {}) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers || {}) },
  });
}

function safeString(v) {
  if (typeof v !== "string") return "";
  return v.trim();
}

function ensureTrailerStore() {
  if (!globalThis.__gta_trailers) globalThis.__gta_trailers = {};
  return globalThis.__gta_trailers;
}

function tempDir() {
  return path.join(os.tmpdir(), "gta-trailers");
}

function toFfmpegListPath(p) {
  return p.replace(/\\/g, "/");
}

async function downloadToFile(url, filePath) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Download failed (${res.status}): ${url}`);
  }
  if (!res.body) {
    throw new Error(`Download returned empty body: ${url}`);
  }
  await pipeline(Readable.fromWeb(res.body), createWriteStream(filePath));
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, { windowsHide: true });
    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("error", (err) => reject(err));
    child.on("close", (code) => {
      if (code === 0) return resolve();
      reject(new Error(stderr || `ffmpeg exited with code ${code}`));
    });
  });
}

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const clips = Array.isArray(body?.clips) ? body.clips : [];
  const origin = new URL(request.url).origin;
  const clipUrls = clips
    .map((c) => safeString(c?.url))
    .filter(Boolean)
    .map((u) => (u.startsWith("/") ? new URL(u, origin).toString() : u))
    .slice(0, 3);

  if (clipUrls.length !== 3) {
    return json(
      { error: "clips must be an array of exactly 3 items with url" },
      { status: 400 },
    );
  }

  const dir = tempDir();
  await mkdir(dir, { recursive: true });

  const trailerId = randomUUID();
  const workDir = path.join(dir, trailerId);
  await mkdir(workDir, { recursive: true });

  const inputFiles = [
    path.join(workDir, "scene_1.mp4"),
    path.join(workDir, "scene_2.mp4"),
    path.join(workDir, "scene_3.mp4"),
  ];

  try {
    await Promise.all(
      clipUrls.map((url, idx) => downloadToFile(url, inputFiles[idx])),
    );
  } catch (e) {
    return json(
      { error: e?.message || "Failed to download clips" },
      { status: 500 },
    );
  }

  const listFile = path.join(workDir, "concat.txt");
  const listContent = inputFiles
    .map((p) => `file '${toFfmpegListPath(p)}'`)
    .join("\n");
  await writeFile(listFile, listContent, "utf8");

  const outFile = path.join(workDir, "trailer.mp4");

  try {
    await runFfmpeg([
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      listFile,
      "-c",
      "copy",
      outFile,
    ]);
  } catch {
    try {
      await runFfmpeg([
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        listFile,
        "-c:v",
        "libx264",
        "-crf",
        "20",
        "-preset",
        "veryfast",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        outFile,
      ]);
    } catch (e) {
      if (e?.code === "ENOENT") {
        return json(
          {
            error:
              "ffmpeg không có trong PATH. Cài ffmpeg rồi thử lại (winget install Gyan.FFmpeg).",
          },
          { status: 500 },
        );
      }
      return json(
        { error: e?.message || "Failed to merge clips with ffmpeg" },
        { status: 500 },
      );
    }
  }

  try {
    await stat(outFile);
  } catch {
    return json({ error: "Trailer output missing" }, { status: 500 });
  }

  const store = ensureTrailerStore();
  store[trailerId] = { path: outFile, createdAt: Date.now() };
  return json({ trailerId, trailerUrl: `/api/trailer/${trailerId}` });
}
