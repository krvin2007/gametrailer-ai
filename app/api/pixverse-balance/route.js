import { randomUUID } from "crypto";

function json(data, init = {}) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...(init.headers || {}),
    },
  });
}

export const dynamic = "force-dynamic";

export async function GET() {
  if (!process.env.PIXVERSE_API_KEY) {
    return json(
      {
        status: "missing_key",
        accountId: null,
        creditMonthly: null,
        creditPackage: null,
      },
      { status: 200 },
    );
  }

  try {
    const res = await fetch("https://app-api.pixverse.ai/openapi/v2/account/balance", {
      method: "GET",
      headers: {
        "API-KEY": process.env.PIXVERSE_API_KEY,
        "Ai-trace-id": randomUUID(),
      },
      cache: "no-store",
    });

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = data?.ErrMsg || data?.message || "PixVerse balance request failed";
      return json({ error: msg }, { status: 500 });
    }

    if (data?.ErrCode && data.ErrCode !== 0) {
      const msg = data?.ErrMsg || "PixVerse balance request failed";
      return json(
        { error: `PixVerse ErrCode ${data.ErrCode}: ${msg}` },
        { status: 500 },
      );
    }

    return json(
      {
        status: "ok",
        accountId: data?.Resp?.account_id ?? null,
        creditMonthly: data?.Resp?.credit_monthly ?? null,
        creditPackage: data?.Resp?.credit_package ?? null,
        updatedAt: Date.now(),
      },
      { status: 200 },
    );
  } catch (e) {
    return json(
      { error: e?.message || "Failed to fetch PixVerse balance" },
      { status: 500 },
    );
  }
}

