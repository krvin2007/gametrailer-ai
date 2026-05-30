import { randomUUID } from "crypto";

function json(data, init = {}) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers || {}) },
  });
}

function ensureMockStore() {
  if (!globalThis.__gta_mock_jobs) globalThis.__gta_mock_jobs = {};
  return globalThis.__gta_mock_jobs;
}

function mapPixVerseStatus(code) {
  if (code === 1) return "done";
  if (code === 5) return "rendering";
  if (code === 7) return "failed";
  if (code === 8) return "failed";
  return "rendering";
}

export async function GET(_request, context) {
  const videoId = context?.params?.videoId ? String(context.params.videoId) : "";
  if (!videoId) return json({ error: "videoId is required" }, { status: 400 });

  if (videoId.startsWith("pv_mock_")) {
    const store = ensureMockStore();
    const job = store[videoId];
    if (!job) {
      return json(
        { videoId, status: "failed", progress: 1, videoUrl: null },
        { status: 404 },
      );
    }

    const elapsed = Date.now() - job.createdAt;
    const progress = Math.max(0, Math.min(1, elapsed / job.durationMs));
    const status = progress >= 1 ? "done" : "rendering";
    return json({
      videoId,
      status,
      progress,
      videoUrl: status === "done" ? job.videoUrl : null,
    });
  }

  if (!process.env.PIXVERSE_API_KEY) {
    return json(
      {
        videoId,
        status: "failed",
        progress: 1,
        videoUrl: null,
        error: "PIXVERSE_API_KEY is missing",
      },
      { status: 400 },
    );
  }

  try {
    const res = await fetch(
      `https://app-api.pixverse.ai/openapi/v2/video/result/${encodeURIComponent(videoId)}`,
      {
        method: "GET",
        headers: {
          "API-KEY": process.env.PIXVERSE_API_KEY,
          "Ai-trace-id": randomUUID(),
        },
      },
    );

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = data?.ErrMsg || data?.message || "PixVerse status request failed";
      return json({ error: msg }, { status: 500 });
    }

    if (data?.ErrCode && data.ErrCode !== 0) {
      const msg = data?.ErrMsg || "PixVerse status request failed";
      return json({ error: `PixVerse ErrCode ${data.ErrCode}: ${msg}` }, { status: 500 });
    }

    const statusCode = data?.Resp?.status;
    const status = mapPixVerseStatus(statusCode);
    const videoUrl =
      status === "done" && typeof data?.Resp?.url === "string"
        ? data.Resp.url
        : null;

    return json({
      videoId,
      status,
      progress: status === "done" ? 1 : null,
      videoUrl,
    });
  } catch (e) {
    return json(
      { error: e?.message || "Failed to poll PixVerse status" },
      { status: 500 },
    );
  }
}
