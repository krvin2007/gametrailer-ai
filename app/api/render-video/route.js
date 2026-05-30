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

function makeMockVideoUrl(sceneIndex) {
  const idx = Number.isFinite(Number(sceneIndex)) ? Number(sceneIndex) : 0;
  const n = (Math.abs(idx) % 3) + 1;
  return `/api/demo-video/${n}`;
}

async function createPixVerseJob({ prompt, duration }) {
  const res = await fetch("https://app-api.pixverse.ai/openapi/v2/video/text/generate", {
    method: "POST",
    headers: {
      "API-KEY": process.env.PIXVERSE_API_KEY,
      "Ai-trace-id": randomUUID(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      aspect_ratio: "16:9",
      duration: Math.max(1, Math.min(15, Math.round(Number(duration) || 5))),
      model: "v6",
      prompt,
      quality: "720p",
      seed: 0,
    }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.ErrMsg || data?.message || "PixVerse request failed";
    throw new Error(msg);
  }

  if (data?.ErrCode && data.ErrCode !== 0) {
    const msg = data?.ErrMsg || "PixVerse request failed";
    throw new Error(`PixVerse ErrCode ${data.ErrCode}: ${msg}`);
  }

  const videoId = data?.Resp?.video_id;
  if (videoId === undefined || videoId === null) {
    throw new Error("PixVerse response missing video_id");
  }

  return String(videoId);
}

async function createMockJobs(scenes) {
  await new Promise((r) => setTimeout(r, 3000));
  const store = ensureMockStore();
  const jobs = scenes.map((s, idx) => {
    const videoId = `pv_mock_${Date.now()}_${Math.random().toString(16).slice(2)}_${s.sceneIndex ?? 0}`;
    store[videoId] = {
      createdAt: Date.now(),
      durationMs: 800,
      videoUrl: makeMockVideoUrl(s?.sceneIndex ?? idx),
    };
    return { sceneIndex: s.sceneIndex ?? 0, videoId };
  });
  return jobs;
}

function shouldFallbackToMock(err) {
  const msg = String(err?.message || "");
  return (
    msg.includes("ErrCode 10005") ||
    msg.includes("apiKey is not registered") ||
    msg.toLowerCase().includes("invalid api") ||
    msg.toLowerCase().includes("unauthorized") ||
    msg.toLowerCase().includes("forbidden")
  );
}

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const scenes = Array.isArray(body?.scenes) ? body.scenes : [];
  if (!scenes.length) return json({ error: "scenes is required" }, { status: 400 });

  const forceMock =
    process.env.PIXVERSE_MOCK_MODE === "1" || process.env.NEXT_PUBLIC_MOCK_MODE === "1";

  if (forceMock || !process.env.PIXVERSE_API_KEY) {
    const jobs = await createMockJobs(scenes);
    return json({ jobs });
  }

  try {
    const jobs = [];
    for (const s of scenes) {
      const prompt =
        typeof s?.pixversePrompt === "string" ? s.pixversePrompt.trim() : "";
      if (!prompt) throw new Error("pixversePrompt is required for each scene");
      const videoId = await createPixVerseJob({
        prompt,
        duration: s?.duration,
      });
      jobs.push({ sceneIndex: s.sceneIndex ?? 0, videoId });
    }
    return json({ jobs });
  } catch (e) {
    if (shouldFallbackToMock(e)) {
      const jobs = await createMockJobs(scenes);
      return json({ jobs });
    }
    return json(
      {
        error:
          e?.message ||
          "Failed to create PixVerse jobs. Check PIXVERSE_API_KEY and request format.",
      },
      { status: 500 },
    );
  }
}
