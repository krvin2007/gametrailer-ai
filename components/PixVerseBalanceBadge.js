"use client";

import { useEffect, useMemo, useState } from "react";

export default function PixVerseBalanceBadge() {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState("loading");

  async function refresh() {
    setStatus((s) => (s === "ready" ? "refreshing" : "loading"));
    try {
      const res = await fetch("/api/pixverse-balance", { cache: "no-store" });
      const next = await res.json();
      if (!res.ok) throw new Error(next?.error || "Failed to fetch balance");
      setData(next);
      setStatus("ready");
    } catch (e) {
      setData({ error: e?.message || "Failed to fetch balance" });
      setStatus("error");
    }
  }

  useEffect(() => {
    refresh();
    const id = setInterval(() => refresh(), 60000);
    return () => clearInterval(id);
  }, []);

  const badge = useMemo(() => {
    if (status === "loading") return { label: "PixVerse credits…", tone: "neutral" };
    if (status === "refreshing") return { label: "Updating…", tone: "neutral" };

    if (data?.status === "missing_key") {
      return { label: "PixVerse: key missing", tone: "warn" };
    }

    if (status === "error" || data?.error) {
      return { label: "PixVerse: error", tone: "error" };
    }

    const monthly = Number(data?.creditMonthly ?? 0);
    const pack = Number(data?.creditPackage ?? 0);
    const total = (Number.isFinite(monthly) ? monthly : 0) + (Number.isFinite(pack) ? pack : 0);
    return { label: `PixVerse credits: ${total}`, tone: "ok", monthly, pack };
  }, [data, status]);

  const className =
    badge.tone === "error"
      ? "border-[rgba(255,120,120,0.25)] bg-[rgba(255,120,120,0.10)] text-white"
      : badge.tone === "warn"
        ? "border-[rgba(255,200,120,0.25)] bg-[rgba(255,200,120,0.10)] text-white"
        : "border-[color:var(--border)] bg-[color:var(--surface)] text-white/80";

  const title =
    badge.tone === "ok"
      ? `Monthly: ${badge.monthly} · Package: ${badge.pack}`
      : typeof data?.error === "string"
        ? data.error
        : "";

  return (
    <button
      type="button"
      onClick={() => refresh()}
      title={title}
      className={[
        "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs transition",
        "hover:bg-[rgba(255,255,255,0.08)]",
        className,
      ].join(" ")}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--accent)] shadow-[0_0_20px_rgba(124,92,252,0.8)]" />
      <span>{badge.label}</span>
      <span className="text-white/50">Refresh</span>
    </button>
  );
}

