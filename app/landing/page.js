"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import PixVerseBalanceBadge from "../../components/PixVerseBalanceBadge";

function loadProject() {
  try {
    const raw = localStorage.getItem("gta:lastProject");
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function loadWishlistCount(gameName) {
  try {
    const raw = localStorage.getItem(`gta:wishlist:${gameName}`);
    const n = Number(raw);
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

function saveWishlistCount(gameName, count) {
  try {
    localStorage.setItem(`gta:wishlist:${gameName}`, String(count));
  } catch {}
}

function loadComments(gameName) {
  try {
    const raw = localStorage.getItem(`gta:comments:${gameName}`);
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveComments(gameName, comments) {
  try {
    localStorage.setItem(`gta:comments:${gameName}`, JSON.stringify(comments));
  } catch {}
}

function getTrailerStorageKey(project) {
  const base = project?.createdAt
    ? String(project.createdAt)
    : project?.gameName
      ? String(project.gameName)
      : "default";
  return `trailer:${base}`;
}

function openGtaDb() {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (!("indexedDB" in window)) return Promise.resolve(null);

  return new Promise((resolve) => {
    const req = indexedDB.open("gta-db", 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("files")) {
        db.createObjectStore("files");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function idbGet(key) {
  const db = await openGtaDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction("files", "readonly");
    const store = tx.objectStore("files");
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => resolve(null);
  });
}

async function idbPut(key, value) {
  const db = await openGtaDb();
  if (!db) return false;
  return new Promise((resolve) => {
    const tx = db.transaction("files", "readwrite");
    const store = tx.objectStore("files");
    const req = store.put(value, key);
    req.onsuccess = () => resolve(true);
    req.onerror = () => resolve(false);
  });
}

async function idbDel(key) {
  const db = await openGtaDb();
  if (!db) return false;
  return new Promise((resolve) => {
    const tx = db.transaction("files", "readwrite");
    const store = tx.objectStore("files");
    const req = store.delete(key);
    req.onsuccess = () => resolve(true);
    req.onerror = () => resolve(false);
  });
}

export default function LandingPage() {
  const [project, setProject] = useState(null);
  const [activeSceneIndex, setActiveSceneIndex] = useState(0);
  const [wishlistCount, setWishlistCount] = useState(0);
  const [commentText, setCommentText] = useState("");
  const [comments, setComments] = useState([]);
  const [uploadedTrailer, setUploadedTrailer] = useState(null);
  const [uploadError, setUploadError] = useState("");
  const [videoLoadError, setVideoLoadError] = useState("");
  const uploadedTrailerUrlRef = useRef(null);
  const videoRef = useRef(null);

  useEffect(() => {
    const p = loadProject();
    setProject(p);
    if (p?.gameName) {
      setWishlistCount(loadWishlistCount(p.gameName));
      setComments(loadComments(p.gameName));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadUploaded() {
      if (!project) return;
      setUploadError("");
      const key = getTrailerStorageKey(project);
      const stored = await idbGet(key);
      if (cancelled) return;
      const blob = stored?.blob instanceof Blob ? stored.blob : null;
      if (!blob) {
        setUploadedTrailer(null);
        return;
      }

      if (uploadedTrailerUrlRef.current) {
        URL.revokeObjectURL(uploadedTrailerUrlRef.current);
        uploadedTrailerUrlRef.current = null;
      }

      const url = URL.createObjectURL(blob);
      uploadedTrailerUrlRef.current = url;
      setUploadedTrailer({
        url,
        name: typeof stored?.name === "string" ? stored.name : "trailer.mp4",
      });
    }

    loadUploaded();
    return () => {
      cancelled = true;
    };
  }, [project?.createdAt, project?.gameName]);

  useEffect(() => {
    return () => {
      if (uploadedTrailerUrlRef.current) {
        URL.revokeObjectURL(uploadedTrailerUrlRef.current);
        uploadedTrailerUrlRef.current = null;
      }
    };
  }, []);

  const videos = useMemo(() => {
    if (!project?.videos) return [];
    return project.videos
      .filter((v) => v?.videoUrl)
      .sort((a, b) => (a.sceneIndex ?? 0) - (b.sceneIndex ?? 0));
  }, [project]);

  const activeVideoUrl = videos.find(
    (v) => v.sceneIndex === activeSceneIndex,
  )?.videoUrl;

  const isPlaylistTrailer =
    !uploadedTrailer?.url && !project?.trailerUrl && videos.length === 3;

  const displayVideoUrl =
    uploadedTrailer?.url || project?.trailerUrl || activeVideoUrl;
  const displayVideoLabel = uploadedTrailer?.url
    ? "Uploaded trailer"
    : project?.trailerUrl
      ? "Merged trailer"
      : activeVideoUrl
        ? isPlaylistTrailer
          ? `Trailer playlist (Scene ${activeSceneIndex + 1}/3)`
          : `Scene ${activeSceneIndex + 1}`
        : "";

  useEffect(() => {
    if (isPlaylistTrailer) setActiveSceneIndex(0);
  }, [isPlaylistTrailer]);

  async function uploadTrailerFile(file) {
    if (!project) return;
    setUploadError("");
    setVideoLoadError("");

    const key = getTrailerStorageKey(project);
    const ok = await idbPut(key, {
      blob: file,
      name: file?.name || "trailer.mp4",
      savedAt: Date.now(),
    });
    if (!ok) {
      setUploadError("Không lưu được file (IndexedDB bị chặn).");
      return;
    }

    if (uploadedTrailerUrlRef.current) {
      URL.revokeObjectURL(uploadedTrailerUrlRef.current);
      uploadedTrailerUrlRef.current = null;
    }

    const url = URL.createObjectURL(file);
    uploadedTrailerUrlRef.current = url;
    setUploadedTrailer({ url, name: file?.name || "trailer.mp4" });
  }

  async function clearUploadedTrailer() {
    if (!project) return;
    setUploadError("");
    setVideoLoadError("");
    const key = getTrailerStorageKey(project);
    await idbDel(key);
    if (uploadedTrailerUrlRef.current) {
      URL.revokeObjectURL(uploadedTrailerUrlRef.current);
      uploadedTrailerUrlRef.current = null;
    }
    setUploadedTrailer(null);
  }

  function incWishlist() {
    if (!project?.gameName) return;
    setWishlistCount((c) => {
      const next = c + 1;
      saveWishlistCount(project.gameName, next);
      return next;
    });
  }

  function submitComment(e) {
    e.preventDefault();
    if (!project?.gameName) return;
    const text = commentText.trim();
    if (!text) return;
    const next = [
      {
        id: `${Date.now()}_${Math.random().toString(16).slice(2)}`,
        text,
        createdAt: Date.now(),
      },
      ...comments,
    ];
    setComments(next);
    saveComments(project.gameName, next);
    setCommentText("");
  }

  if (!project) {
    return (
      <div className="min-h-screen bg-[#0a0a0f] text-white">
        <div className="pointer-events-none fixed inset-0 opacity-80">
          <div className="absolute inset-0 bg-[radial-gradient(900px_circle_at_12%_18%,rgba(124,92,252,0.22),transparent_60%),radial-gradient(700px_circle_at_82%_30%,rgba(232,100,255,0.12),transparent_55%),radial-gradient(900px_circle_at_40%_92%,rgba(124,92,252,0.10),transparent_58%)]" />
          <div className="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(10,10,15,0.65),rgba(10,10,15,1))]" />
        </div>

        <main className="relative mx-auto w-full max-w-4xl px-6 py-14">
          <div className="rounded-3xl border border-[color:var(--border)] bg-[color:var(--surface)] p-8">
            <h1 className="font-[family-name:var(--font-display)] text-2xl tracking-tight">
              No trailer found
            </h1>
            <p className="mt-3 text-sm text-white/70">
              Build a trailer first, then come back to this landing page.
            </p>
            <div className="mt-6">
              <Link
                href="/"
                className="inline-flex h-10 items-center justify-center rounded-xl bg-[color:var(--accent)] px-4 text-sm font-medium text-white transition hover:brightness-110"
              >
                Back to builder
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0a0f] text-white">
      <div className="pointer-events-none fixed inset-0 opacity-80">
        <div className="absolute inset-0 bg-[radial-gradient(900px_circle_at_12%_18%,rgba(124,92,252,0.22),transparent_60%),radial-gradient(700px_circle_at_82%_30%,rgba(232,100,255,0.12),transparent_55%),radial-gradient(900px_circle_at_40%_92%,rgba(124,92,252,0.10),transparent_58%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(10,10,15,0.65),rgba(10,10,15,1))]" />
      </div>

      <main className="relative mx-auto w-full max-w-6xl px-6 py-12">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div>
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-full border border-[color:var(--border)] bg-[color:var(--surface)] px-3 py-1 text-xs text-white/70 hover:bg-[rgba(255,255,255,0.08)]"
            >
              ← Back to builder
            </Link>
            <h1 className="mt-5 font-[family-name:var(--font-display)] text-4xl tracking-tight sm:text-5xl">
              {project.gameName}
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-white/70 sm:text-base">
              {project.tagline || "A new world waits at the edge of the screen."}
            </p>
          </div>

          <div className="flex items-start gap-3">
            <PixVerseBalanceBadge />
            <button
              onClick={incWishlist}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[color:var(--accent)] px-4 text-sm font-medium text-white transition hover:brightness-110"
            >
              Wishlist
              <span className="rounded-full bg-black/25 px-2 py-0.5 text-xs">
                {wishlistCount}
              </span>
            </button>
            <div className="rounded-xl border border-[color:var(--border)] bg-[color:var(--surface)] px-4 py-2 text-xs text-white/70">
              {project.genre} · {project.mood}
            </div>
          </div>
        </div>

        <div className="mt-10 grid gap-6 lg:grid-cols-12">
          <section className="lg:col-span-8">
            <div className="rounded-3xl border border-[color:var(--border)] bg-[color:var(--surface)] p-5">
              <div className="flex items-center justify-between gap-3">
                <div className="font-[family-name:var(--font-display)] text-lg tracking-tight">
                  Trailer
                </div>
                <div className="text-xs text-white/60">
                  {uploadedTrailer
                    ? `Uploaded: ${uploadedTrailer.name}`
                    : videos.length
                      ? `${videos.length} clips`
                      : "No clips yet"}
                </div>
              </div>

              <div className="mt-4 rounded-2xl border border-[color:var(--border)] bg-black/30 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-sm font-medium text-white">
                    Upload trailer (mp4)
                  </div>
                  {uploadedTrailer ? (
                    <button
                      onClick={clearUploadedTrailer}
                      className="rounded-lg border border-[color:var(--border)] bg-black/30 px-3 py-1 text-xs text-white/80 transition hover:bg-black/40"
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <input
                    type="file"
                    accept="video/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) uploadTrailerFile(f);
                      e.target.value = "";
                    }}
                    className="block w-full text-xs text-white/70 file:mr-3 file:rounded-lg file:border-0 file:bg-[color:var(--accent)] file:px-3 file:py-2 file:text-xs file:font-medium file:text-white"
                  />
                </div>
                {uploadError ? (
                  <div className="mt-2 text-xs text-[rgba(255,120,120,0.95)]">
                    {uploadError}
                  </div>
                ) : null}
                <div className="mt-2 text-xs text-white/60">
                  Nếu bạn render bằng PixVerse CLI và đã ghép thành 1 file
                  (pixverse_trailer.mp4), upload lên đây để xem trực tiếp trên web.
                </div>
              </div>

              <div className="mt-4 overflow-hidden rounded-2xl border border-[color:var(--border)] bg-black/40">
                {displayVideoUrl ? (
                  <div className="relative">
                    <video
                      ref={videoRef}
                      key={displayVideoUrl}
                      src={displayVideoUrl}
                      controls
                      playsInline
                      className="aspect-video w-full"
                      onLoadStart={() => setVideoLoadError("")}
                      onEnded={() => {
                        if (!isPlaylistTrailer) return;
                        setActiveSceneIndex((i) => (i + 1) % 3);
                      }}
                      onError={() => {
                        setVideoLoadError(
                          "Không load được video. URL có thể hết hạn hoặc bị chặn. Hãy upload file mp4 đã ghép, hoặc render lại trong web để tạo trailer merge.",
                        );
                      }}
                    />
                    {videoLoadError ? (
                      <div className="absolute inset-x-0 bottom-0 bg-[rgba(0,0,0,0.55)] p-3 text-xs text-white/90">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>{videoLoadError}</div>
                          <a
                            href={displayVideoUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[color:var(--accent)] hover:underline"
                          >
                            Open URL
                          </a>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="flex aspect-video w-full items-center justify-center text-sm text-white/60">
                    No video yet. Upload a trailer mp4, or re-render from the builder.
                  </div>
                )}
              </div>

              {displayVideoUrl ? (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-white/60">
                  <div>
                    Now playing: <span className="text-white/80">{displayVideoLabel}</span>
                  </div>
                  <a
                    href={displayVideoUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[color:var(--accent)] hover:underline"
                  >
                    Open video
                  </a>
                </div>
              ) : null}

              {videos.length ? (
                <div className="mt-4 grid gap-2 sm:grid-cols-3">
                  {videos.map((v) => (
                    <button
                      key={v.sceneIndex}
                      onClick={() => setActiveSceneIndex(v.sceneIndex)}
                      className={[
                        "rounded-2xl border px-3 py-3 text-left text-sm transition",
                        v.sceneIndex === activeSceneIndex
                          ? "border-[color:var(--accent)] bg-[rgba(124,92,252,0.12)]"
                          : "border-[color:var(--border)] bg-black/30 hover:bg-black/40",
                      ].join(" ")}
                    >
                      <div className="text-xs text-white/60">
                        Scene {v.sceneIndex + 1}
                      </div>
                      <div className="mt-1 font-medium text-white">
                        {project.scenes?.[v.sceneIndex]?.title || "Scene"}
                      </div>
                      <div className="mt-2 text-xs leading-5 text-white/60">
                        {project.scenes?.[v.sceneIndex]?.caption || ""}
                      </div>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="mt-6 rounded-3xl border border-[color:var(--border)] bg-[color:var(--surface)] p-6">
              <div className="font-[family-name:var(--font-display)] text-lg tracking-tight">
                About the game
              </div>
              <p className="mt-3 text-sm leading-7 text-white/70">
                {project.description}
              </p>
            </div>
          </section>

          <aside className="lg:col-span-4">
            <div className="rounded-3xl border border-[color:var(--border)] bg-[color:var(--surface)] p-6">
              <div className="flex items-center justify-between gap-3">
                <div className="font-[family-name:var(--font-display)] text-lg tracking-tight">
                  Comments
                </div>
                <div className="text-xs text-white/60">{comments.length}</div>
              </div>

              <form onSubmit={submitComment} className="mt-4 grid gap-3">
                <textarea
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  rows={4}
                  placeholder="Leave feedback, reactions, or wishlisted hype…"
                  className="resize-none rounded-2xl border border-[color:var(--border)] bg-black/30 px-3 py-2 text-sm text-white outline-none transition focus:border-[color:var(--accent)]"
                />
                <button
                  type="submit"
                  className="h-10 rounded-xl bg-[color:var(--accent)] px-4 text-sm font-medium text-white transition hover:brightness-110"
                >
                  Submit
                </button>
              </form>

              <div className="mt-5 grid gap-3">
                {comments.length ? (
                  comments.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-2xl border border-[color:var(--border)] bg-black/30 p-3"
                    >
                      <div className="text-xs text-white/50">
                        {new Date(c.createdAt).toLocaleString()}
                      </div>
                      <div className="mt-1 text-sm leading-6 text-white/80">
                        {c.text}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="rounded-2xl border border-[color:var(--border)] bg-black/20 p-3 text-sm text-white/60">
                    Be the first to comment.
                  </div>
                )}
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
