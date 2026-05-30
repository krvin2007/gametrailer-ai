"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import PixVerseBalanceBadge from "../components/PixVerseBalanceBadge";

export default function Home() {
  const router = useRouter();
  const [step, setStep] = useState(1);

  const genres = useMemo(
    () => ["RPG", "Horror", "Platformer", "Sci-Fi", "Fantasy", "Action"],
    [],
  );
  const moods = useMemo(
    () => ["Epic", "Dark", "Cute", "Cyberpunk", "Mysterious", "Intense"],
    [],
  );

  const [gameName, setGameName] = useState("");
  const [description, setDescription] = useState("");
  const [genre, setGenre] = useState(genres[0]);
  const [mood, setMood] = useState(moods[0]);

  const [tagline, setTagline] = useState("");
  const [scenes, setScenes] = useState([]);
  const [jobsBySceneIndex, setJobsBySceneIndex] = useState({});
  const [isGenerating, setIsGenerating] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [error, setError] = useState("");
  const [mergedTrailerUrl, setMergedTrailerUrl] = useState("");

  const pollAbortRef = useRef(false);
  const mergeAttemptRef = useRef(false);

  async function copyText(text) {
    const value = String(text || "");
    if (!value) return false;

    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {}

    try {
      const el = document.createElement("textarea");
      el.value = value;
      el.setAttribute("readonly", "");
      el.style.position = "fixed";
      el.style.left = "-9999px";
      el.style.top = "-9999px";
      document.body.appendChild(el);
      el.select();
      el.setSelectionRange(0, el.value.length);
      const ok = document.execCommand("copy");
      document.body.removeChild(el);
      if (ok) return true;
    } catch {}

    try {
      window.prompt("Copy text (Ctrl+C, Enter):", value);
    } catch {}
    return false;
  }

  function collapseOneLine(text) {
    if (typeof text !== "string") return "";
    return text.replace(/\r?\n/g, " ").trim();
  }

  function escapeForBashDoubleQuotes(text) {
    return collapseOneLine(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }

  function escapeForPowerShellSingleQuotes(text) {
    return collapseOneLine(text).replace(/'/g, "''");
  }

  function buildPixVerseCliCommands(scene) {
    const prompt =
      typeof scene?.pixversePrompt === "string" ? scene.pixversePrompt : "";
    const duration = Math.max(1, Math.min(15, Math.round(Number(scene?.duration) || 5)));
    const powerShellRunAll = [
      `powershell -NoProfile -Command "$prompt='${escapeForPowerShellSingleQuotes(prompt)}'; $out = npx -y pixverse create video --prompt $prompt --model v6 --quality 720p --aspect-ratio 16:9 --duration ${duration} --json | ConvertFrom-Json; $id = $out.video_id; if (-not $id) { $id = $out.videoId }; if (-not $id) { $id = $out.id }; if (-not $id -and $out.Resp -and $out.Resp.video_id) { $id = $out.Resp.video_id }; if (-not $id) { throw 'Missing video id' }; npx -y pixverse task wait $id --json; npx -y pixverse asset download $id"`,
    ].join("\n");
    const bash = [
      `npx -y pixverse create video --prompt "${escapeForBashDoubleQuotes(prompt)}" --model v6 --quality 720p --aspect-ratio 16:9 --duration ${duration} --json`,
      "",
      "npx -y pixverse task wait <video_id> --json",
      "npx -y pixverse asset download <video_id>",
    ].join("\n");
    return { bash, powerShellRunAll };
  }

  useEffect(() => {
    pollAbortRef.current = false;
    return () => {
      pollAbortRef.current = true;
    };
  }, []);

  async function generateScript() {
    setError("");
    setIsGenerating(true);
    setJobsBySceneIndex({});

    try {
      const res = await fetch("/api/generate-script", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gameName, description, genre, mood }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to generate script");
      setTagline(data.tagline || "");
      setScenes(Array.isArray(data.scenes) ? data.scenes : []);
      setStep(2);
    } catch (e) {
      setError(e?.message || "Something went wrong");
    } finally {
      setIsGenerating(false);
    }
  }

  function saveProjectToLocalStorage(finalJobs, trailerUrl) {
    const payload = {
      version: 1,
      createdAt: Date.now(),
      gameName,
      description,
      genre,
      mood,
      tagline,
      scenes,
      trailerUrl: trailerUrl || "",
      videos: Object.values(finalJobs || {}).map((j) => ({
        sceneIndex: j.sceneIndex,
        videoId: j.videoId,
        status: j.status,
        videoUrl: j.videoUrl,
      })),
    };
    try {
      localStorage.setItem("gta:lastProject", JSON.stringify(payload));
    } catch {}
  }

  async function mergeTrailer(finalJobs) {
    const ordered = [0, 1, 2].map((i) => finalJobs?.[i]).filter(Boolean);
    const urls = ordered.map((j) => j.videoUrl).filter(Boolean);
    if (urls.length !== 3) throw new Error("Missing clip URLs to merge");

    const res = await fetch("/api/render-trailer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clips: ordered.map((j) => ({ sceneIndex: j.sceneIndex, url: j.videoUrl })),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || "Failed to merge trailer");
    const trailerUrl = typeof data?.trailerUrl === "string" ? data.trailerUrl : "";
    if (!trailerUrl) throw new Error("Trailer URL missing");
    return trailerUrl;
  }

  async function pollVideoStatus(sceneIndex, videoId, attempt = 0) {
    if (pollAbortRef.current) return;

    try {
      const res = await fetch(`/api/video-status/${encodeURIComponent(videoId)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to poll status");

      setJobsBySceneIndex((prev) => {
        const next = { ...prev };
        const existing = next[sceneIndex] || { sceneIndex, videoId };
        next[sceneIndex] = {
          ...existing,
          sceneIndex,
          videoId,
          status: data.status,
          progress: typeof data.progress === "number" ? data.progress : null,
          videoUrl: data.videoUrl || null,
        };
        return next;
      });

      if (data.status === "done" || data.status === "failed") return;
    } catch (e) {
      setJobsBySceneIndex((prev) => {
        const next = { ...prev };
        const existing = next[sceneIndex] || { sceneIndex, videoId };
        next[sceneIndex] = { ...existing, status: "rendering", progress: null };
        return next;
      });
    }

    const nextAttempt = attempt + 1;
    if (nextAttempt > 60) {
      setJobsBySceneIndex((prev) => {
        const next = { ...prev };
        const existing = next[sceneIndex] || { sceneIndex, videoId };
        next[sceneIndex] = { ...existing, status: "failed" };
        return next;
      });
      return;
    }

    const delay = Math.min(5000, 2000 + nextAttempt * 150);
    setTimeout(() => pollVideoStatus(sceneIndex, videoId, nextAttempt), delay);
  }

  async function startRender() {
    setError("");
    setIsRendering(true);

    try {
      const scenePayload = scenes.map((s, idx) => ({
        sceneIndex: idx,
        pixversePrompt: s.pixversePrompt,
        duration: s.duration,
      }));

      const res = await fetch("/api/render-video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenes: scenePayload }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to render video");

      const jobs = {};
      for (const j of data.jobs || []) {
        jobs[j.sceneIndex] = {
          sceneIndex: j.sceneIndex,
          videoId: j.videoId,
          status: "queued",
          progress: 0,
          videoUrl: null,
        };
      }
      setJobsBySceneIndex(jobs);
      setStep(3);

      for (const j of Object.values(jobs)) {
        pollVideoStatus(j.sceneIndex, j.videoId);
      }
    } catch (e) {
      setError(e?.message || "Something went wrong");
    } finally {
      setIsRendering(false);
    }
  }

  const allRendered =
    scenes.length === 3 &&
    Object.keys(jobsBySceneIndex).length === 3 &&
    Object.values(jobsBySceneIndex).every((j) => j.status === "done");

  useEffect(() => {
    if (!allRendered) return;
    if (mergeAttemptRef.current) return;
    mergeAttemptRef.current = true;

    (async () => {
      setError("");
      setIsMerging(true);
      try {
        const trailerUrl = await mergeTrailer(jobsBySceneIndex);
        setMergedTrailerUrl(trailerUrl);
        saveProjectToLocalStorage(jobsBySceneIndex, trailerUrl);
      } catch (e) {
        saveProjectToLocalStorage(jobsBySceneIndex, "");
        setMergedTrailerUrl("");
      } finally {
        setIsMerging(false);
        setStep(4);
      }
    })();
  }, [allRendered, jobsBySceneIndex]);

  const mockMode = process.env.NEXT_PUBLIC_MOCK_MODE === "1";

  return (
    <div className="min-h-screen bg-[#0a0a0f] text-[color:var(--foreground)]">
      <div className="pointer-events-none fixed inset-0 opacity-80">
        <div className="absolute inset-0 bg-[radial-gradient(900px_circle_at_12%_18%,rgba(124,92,252,0.22),transparent_60%),radial-gradient(700px_circle_at_82%_30%,rgba(232,100,255,0.12),transparent_55%),radial-gradient(900px_circle_at_40%_92%,rgba(124,92,252,0.10),transparent_58%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(10,10,15,0.65),rgba(10,10,15,1))]" />
      </div>

      <header className="relative mx-auto w-full max-w-6xl px-6 pt-10">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[color:var(--border)] bg-[color:var(--surface)] px-3 py-1 text-xs text-white/80">
              <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--accent)] shadow-[0_0_20px_rgba(124,92,252,0.8)]" />
              TRAE x PixVerse · Gaming Track
            </div>
            <h1 className="mt-4 font-[family-name:var(--font-display)] text-4xl leading-tight tracking-tight sm:text-5xl">
              GameTrailer AI
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-white/70 sm:text-base">
              Generate a 3-scene trailer script, render clips with PixVerse, and
              ship a landing page in minutes.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:items-end">
            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              <PixVerseBalanceBadge />
              {mockMode ? (
                <div className="rounded-full border border-[color:var(--border)] bg-[rgba(124,92,252,0.12)] px-3 py-1 text-xs text-white/80">
                  Mock Mode
                </div>
              ) : null}
            </div>
            <div className="rounded-full border border-[color:var(--border)] bg-[color:var(--surface)] px-3 py-1 text-xs text-white/70">
              Background: #0a0a0f · Accent: #7c5cfc
            </div>
          </div>
        </div>
      </header>

      <main className="relative mx-auto w-full max-w-6xl px-6 pb-16 pt-10">
        <div className="rounded-3xl border border-[color:var(--border)] bg-[color:var(--surface)] p-6 shadow-[0_40px_140px_rgba(0,0,0,0.55)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-white/70">
              {["Input", "Script", "Render", "Landing"].map((label, idx) => {
                const n = idx + 1;
                const active = step === n;
                const done = step > n;
                return (
                  <div key={label} className="flex items-center gap-2">
                    <div
                      className={[
                        "flex h-7 w-7 items-center justify-center rounded-full border text-xs",
                        done
                          ? "border-[color:var(--accent)] bg-[rgba(124,92,252,0.18)] text-white"
                          : active
                            ? "border-[color:var(--accent)] bg-[rgba(124,92,252,0.12)] text-white"
                            : "border-[color:var(--border)] bg-transparent text-white/60",
                      ].join(" ")}
                    >
                      {n}
                    </div>
                    <div className={active ? "text-white" : "text-white/60"}>
                      {label}
                    </div>
                    {idx < 3 ? (
                      <div className="h-px w-8 bg-white/10" />
                    ) : null}
                  </div>
                );
              })}
            </div>

            {error ? (
              <div className="rounded-full border border-[rgba(255,120,120,0.25)] bg-[rgba(255,120,120,0.10)] px-3 py-1 text-xs text-white">
                {error}
              </div>
            ) : null}
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-[color:var(--border)] bg-[rgba(10,10,15,0.55)] p-5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-[family-name:var(--font-display)] text-lg tracking-tight">
                    Step 1 · Your Game
                  </h2>
                  <div className="text-xs text-white/60">
                    {gameName ? "Ready" : "Name required"}
                  </div>
                </div>

                <div className="mt-4 grid gap-4">
                  <label className="grid gap-2">
                    <span className="text-xs text-white/70">Game name</span>
                    <input
                      value={gameName}
                      onChange={(e) => setGameName(e.target.value)}
                      placeholder="e.g., Nebula Bastion"
                      className="h-11 rounded-xl border border-[color:var(--border)] bg-black/30 px-3 text-sm outline-none ring-0 transition focus:border-[color:var(--accent)]"
                    />
                  </label>

                  <label className="grid gap-2">
                    <span className="text-xs text-white/70">Description</span>
                    <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="What’s the hook? Who is the player? What’s the fantasy?"
                      rows={5}
                      className="resize-none rounded-xl border border-[color:var(--border)] bg-black/30 px-3 py-2 text-sm outline-none transition focus:border-[color:var(--accent)]"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="grid gap-2">
                      <span className="text-xs text-white/70">Genre</span>
                      <select
                        value={genre}
                        onChange={(e) => setGenre(e.target.value)}
                        className="h-11 rounded-xl border border-[color:var(--border)] bg-black/30 px-3 text-sm outline-none transition focus:border-[color:var(--accent)]"
                      >
                        {genres.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="grid gap-2">
                      <span className="text-xs text-white/70">Mood</span>
                      <select
                        value={mood}
                        onChange={(e) => setMood(e.target.value)}
                        className="h-11 rounded-xl border border-[color:var(--border)] bg-black/30 px-3 text-sm outline-none transition focus:border-[color:var(--accent)]"
                      >
                        {moods.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <button
                    onClick={generateScript}
                    disabled={
                      isGenerating ||
                      isRendering ||
                      isMerging ||
                      !gameName.trim() ||
                      !description.trim()
                    }
                    className={[
                      "h-11 rounded-xl px-4 text-sm font-medium transition",
                      "bg-[color:var(--accent)] text-white shadow-[0_0_0_1px_rgba(124,92,252,0.45),0_18px_70px_rgba(124,92,252,0.25)]",
                      "hover:brightness-110 active:brightness-95 disabled:cursor-not-allowed disabled:opacity-50",
                    ].join(" ")}
                  >
                    {isGenerating ? "Generating script…" : "Generate trailer script"}
                  </button>
                </div>
              </div>

              <div className="mt-6 rounded-2xl border border-[color:var(--border)] bg-[rgba(10,10,15,0.55)] p-5">
                <h3 className="font-[family-name:var(--font-display)] text-sm tracking-wide text-white/80">
                  What you’ll get
                </h3>
                <ul className="mt-3 grid gap-2 text-sm text-white/70">
                  <li className="flex items-center justify-between gap-3">
                    <span>3-scene script (JSON)</span>
                    <span className="text-white/50">~30 seconds total</span>
                  </li>
                  <li className="flex items-center justify-between gap-3">
                    <span>PixVerse prompts per scene</span>
                    <span className="text-white/50">cinematic + actionable</span>
                  </li>
                  <li className="flex items-center justify-between gap-3">
                    <span>Landing page preview</span>
                    <span className="text-white/50">wishlist + comments</span>
                  </li>
                </ul>
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="rounded-2xl border border-[color:var(--border)] bg-[rgba(10,10,15,0.55)] p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-[family-name:var(--font-display)] text-lg tracking-tight">
                    {step < 2 ? "Step 2 · Script" : step === 2 ? "Step 2 · Script" : step === 3 ? "Step 3 · Render" : "Step 4 · Landing"}
                  </h2>
                  {step >= 2 && scenes.length ? (
                    <div className="text-xs text-white/60">
                      {tagline ? `Tagline: ${tagline}` : "Tagline pending"}
                    </div>
                  ) : null}
                </div>

                {step < 2 ? (
                  <div className="mt-4 rounded-2xl border border-[color:var(--border)] bg-black/30 p-5 text-sm text-white/60">
                    Generate a script to unlock scene cards, PixVerse prompts, and
                    the render pipeline.
                  </div>
                ) : null}

                {step >= 2 ? (
                  <>
                    {step === 2 ? (
                      <div className="mt-4 rounded-2xl border border-[color:var(--border)] bg-black/30 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="text-sm font-medium text-white">
                            PixVerse Web/CLI (demo theo prompt)
                          </div>
                          <a
                            href="https://pixverse.ai/"
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs text-[color:var(--accent)] hover:underline"
                          >
                            Mở PixVerse
                          </a>
                        </div>
                        <div className="mt-2 text-xs leading-5 text-white/60">
                          Copy prompt từng scene bên dưới sang PixVerse Create → Video
                          (Text-to-Video). Gợi ý: model v6, 16:9, 720p, duration theo
                          scene.
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            onClick={() =>
                              copyText(
                                scenes
                                  .map(
                                    (s, idx) =>
                                      `Scene ${idx + 1} (${s.duration}s)\n${s.pixversePrompt}`,
                                  )
                                  .join("\n\n"),
                              )
                            }
                            className="h-9 rounded-xl border border-[color:var(--border)] bg-black/30 px-3 text-xs text-white/80 transition hover:bg-black/40"
                          >
                            Copy all prompts
                          </button>
                          <button
                            onClick={() =>
                              copyText(
                                scenes
                                  .map((s) => buildPixVerseCliCommands(s).powerShellRunAll)
                                  .join("\n\n"),
                              )
                            }
                            className="h-9 rounded-xl border border-[color:var(--border)] bg-black/30 px-3 text-xs text-white/80 transition hover:bg-black/40"
                          >
                            Copy CLI (PowerShell)
                          </button>
                        </div>
                      </div>
                    ) : null}
                  <div className="mt-5 grid gap-4">
                    {scenes.map((s, idx) => (
                      <div
                        key={idx}
                        className="rounded-2xl border border-[color:var(--border)] bg-black/30 p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[rgba(124,92,252,0.15)] text-xs text-white">
                              {idx + 1}
                            </div>
                            <div className="font-medium text-white">
                              {s.title}
                            </div>
                          </div>
                          <div className="rounded-full border border-[color:var(--border)] bg-[rgba(255,255,255,0.04)] px-3 py-1 text-xs text-white/70">
                            {s.duration}s
                          </div>
                        </div>
                        <p className="mt-2 text-sm leading-6 text-white/70">
                          {s.description}
                        </p>
                        <div className="mt-3 text-xs text-white/60">
                          Caption:{" "}
                          <span className="text-white/80">{s.caption}</span>
                        </div>
                        <div className="mt-3 rounded-xl border border-[color:var(--border)] bg-black/40 p-3 text-xs text-white/70">
                          <div className="text-white/50">PixVerse prompt</div>
                          <div className="mt-1 whitespace-pre-wrap">
                            {s.pixversePrompt}
                          </div>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            onClick={() => copyText(s.pixversePrompt)}
                            className="h-9 rounded-xl border border-[color:var(--border)] bg-black/30 px-3 text-xs text-white/80 transition hover:bg-black/40"
                          >
                            Copy prompt
                          </button>
                          <button
                            onClick={() =>
                              copyText(buildPixVerseCliCommands(s).powerShellRunAll)
                            }
                            className="h-9 rounded-xl border border-[color:var(--border)] bg-black/30 px-3 text-xs text-white/80 transition hover:bg-black/40"
                          >
                            Copy CLI (PS)
                          </button>
                          <button
                            onClick={() => copyText(buildPixVerseCliCommands(s).bash)}
                            className="h-9 rounded-xl border border-[color:var(--border)] bg-black/30 px-3 text-xs text-white/80 transition hover:bg-black/40"
                          >
                            Copy CLI (bash)
                          </button>
                        </div>

                        {step >= 3 ? (
                          <div className="mt-3 flex items-center justify-between gap-3">
                            <div className="text-xs text-white/60">
                              Status:{" "}
                              <span className="text-white/80">
                                {jobsBySceneIndex?.[idx]?.status || "queued"}
                              </span>
                            </div>
                            {jobsBySceneIndex?.[idx]?.videoUrl ? (
                              <a
                                className="text-xs text-[color:var(--accent)] hover:underline"
                                href={jobsBySceneIndex[idx].videoUrl}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Open clip
                              </a>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                  </>
                ) : null}

                <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-white/60">
                    {step === 2
                      ? "Looks good? Start rendering the 3 scenes."
                      : step === 3
                        ? allRendered
                          ? isMerging
                            ? "All scenes rendered. Merging into 1 trailer…"
                            : mergedTrailerUrl
                              ? "Trailer ready. Landing page is ready."
                              : "All scenes rendered."
                          : "Polling PixVerse status until all scenes are ready."
                        : step === 4
                          ? "Your landing page is ready to share."
                          : ""}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {step === 2 ? (
                      <>
                        <button
                          onClick={() => generateScript()}
                          disabled={isGenerating}
                          className="h-10 rounded-xl border border-[color:var(--border)] bg-black/30 px-4 text-sm text-white/80 transition hover:bg-black/40 disabled:opacity-50"
                        >
                          Regenerate
                        </button>
                        <button
                          onClick={startRender}
                          disabled={isRendering || scenes.length !== 3}
                          className="h-10 rounded-xl bg-[color:var(--accent)] px-4 text-sm font-medium text-white transition hover:brightness-110 disabled:opacity-50"
                        >
                          {isRendering ? "Starting…" : "Render scenes"}
                        </button>
                      </>
                    ) : null}

                    {step === 3 && allRendered ? (
                      <button
                        onClick={() => router.push("/landing")}
                        className="h-10 rounded-xl bg-[color:var(--accent)] px-4 text-sm font-medium text-white transition hover:brightness-110"
                      >
                        View landing page
                      </button>
                    ) : null}

                    {step === 4 ? (
                      <button
                        onClick={() => router.push("/landing")}
                        className="h-10 rounded-xl bg-[color:var(--accent)] px-4 text-sm font-medium text-white transition hover:brightness-110"
                      >
                        Open landing page
                      </button>
                    ) : null}
                  </div>
                </div>

                {step >= 3 && allRendered && isMerging ? (
                  <div className="mt-3 rounded-2xl border border-[color:var(--border)] bg-black/30 p-4 text-xs text-white/70">
                    Merging 3 clips into 1 trailer mp4 on server…
                  </div>
                ) : null}
              </div>

              <div className="mt-6 grid gap-3 rounded-2xl border border-[color:var(--border)] bg-[rgba(10,10,15,0.55)] p-5 text-sm text-white/70">
                <div className="flex items-center justify-between gap-3">
                  <div className="font-[family-name:var(--font-display)] text-sm tracking-wide text-white/80">
                    Script JSON (for export)
                  </div>
                  {scenes.length ? (
                    <button
                      onClick={() => {
                        try {
                          navigator.clipboard.writeText(
                            JSON.stringify({ tagline, scenes }, null, 2),
                          );
                        } catch {}
                      }}
                      className="rounded-lg border border-[color:var(--border)] bg-black/30 px-3 py-1 text-xs text-white/80 transition hover:bg-black/40"
                    >
                      Copy
                    </button>
                  ) : null}
                </div>
                <pre className="overflow-auto rounded-xl border border-[color:var(--border)] bg-black/30 p-3 text-xs leading-5 text-white/70">
                  {scenes.length
                    ? JSON.stringify({ tagline, scenes }, null, 2)
                    : "{\n  \"tagline\": \"\",\n  \"scenes\": []\n}"}
                </pre>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
