import path from "path";
import { createReadStream } from "fs";
import { stat } from "fs/promises";
import { Readable } from "stream";

function json(data, init = {}) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers || {}) },
  });
}

function resolveSceneFile(scene) {
  const s = String(scene || "").trim();
  const n = s === "1" || s === "scene_1" || s === "scene1" ? 1 : s === "2" || s === "scene_2" || s === "scene2" ? 2 : s === "3" || s === "scene_3" || s === "scene3" ? 3 : null;
  if (!n) return null;
  return path.join(process.cwd(), ".tmp_pixverse_concat", `scene_${n}.mp4`);
}

export async function GET(_request, context) {
  const scene = context?.params?.scene ? String(context.params.scene) : "";
  const filePath = resolveSceneFile(scene);
  if (!filePath) return json({ error: "scene is invalid" }, { status: 400 });

  let size = null;
  try {
    const s = await stat(filePath);
    size = s.size;
  } catch {
    return json({ error: "Demo video file missing" }, { status: 404 });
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

