import { createReadStream } from "fs";
import { stat } from "fs/promises";
import { Readable } from "stream";

function json(data, init = {}) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers || {}) },
  });
}

function ensureTrailerStore() {
  if (!globalThis.__gta_trailers) globalThis.__gta_trailers = {};
  return globalThis.__gta_trailers;
}

export async function GET(_request, context) {
  const trailerId = context?.params?.trailerId
    ? String(context.params.trailerId)
    : "";
  if (!trailerId) return json({ error: "trailerId is required" }, { status: 400 });

  const store = ensureTrailerStore();
  const entry = store[trailerId];
  const filePath = entry?.path ? String(entry.path) : "";
  if (!filePath) return json({ error: "Trailer not found" }, { status: 404 });

  let size = null;
  try {
    const s = await stat(filePath);
    size = s.size;
  } catch {
    return json({ error: "Trailer file missing" }, { status: 404 });
  }

  const stream = createReadStream(filePath);
  return new Response(Readable.toWeb(stream), {
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(size),
      "Cache-Control": "no-store",
    },
  });
}

