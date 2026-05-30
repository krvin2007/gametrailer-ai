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

function buildMockScript({ gameName, description, genre, mood }) {
  const baseTaglines = {
    Epic: "Forge the legend. Shatter the sky.",
    Dark: "Every light has a cost.",
    Cute: "Tiny hero. Huge trouble.",
    Cyberpunk: "Neon streets. Broken codes.",
    Mysterious: "Follow the silence between clues.",
    Intense: "No breathing room. No second chances.",
  };

  const flavor = {
    RPG: "party silhouettes, spell sigils, ancient ruins",
    Horror: "flickering corridor, distant whispers, sudden cuts",
    Platformer: "speed trails, precision jumps, kinetic camera",
    "Sci-Fi": "starship glow, holograms, cosmic scale",
    Fantasy: "mythic beasts, runes, moonlit forests",
    Action: "impact sparks, close combat, chaotic battlefield",
  };

  const tagline =
    baseTaglines[mood] ||
    `${gameName || "Your Game"}: a ${mood} ${genre} adventure`;

  const cleanName = gameName || "Untitled";
  const hook = description
    ? description.slice(0, 140).replace(/\s+/g, " ").trim()
    : "A world built on a single dangerous promise.";

  const f = flavor[genre] || "cinematic gameplay montage";

  return {
    tagline,
    scenes: [
      {
        title: "The Spark",
        description: `Open on a signature image of ${cleanName}. Establish the core fantasy: ${hook}`,
        pixversePrompt: `Cinematic game trailer opener, ${f}, moody lighting, high contrast, film grain, dramatic push-in, 16:9, ultra-detailed, ${mood} tone`,
        duration: 5,
        caption: `Welcome to ${cleanName}.`,
      },
      {
        title: "The Twist",
        description:
          "Escalate with mechanics and a threat reveal. Show momentum: systems, enemies, traversal, and one unexpected moment.",
        pixversePrompt: `Mid-trailer escalation montage, dynamic camera, fast cuts, gameplay-inspired shots, ${genre} aesthetic, purple neon accents, cinematic motion blur, 16:9, ${mood} mood`,
        duration: 6,
        caption: "The world fights back.",
      },
      {
        title: "The Hook",
        description:
          "Hit a climax beat, then end on title + call-to-action. Leave one question unanswered.",
        pixversePrompt: `Trailer climax, heroic silhouette, big reveal, title-card style lighting, glowing particles, dramatic wide shot, 16:9, studio-grade cinematic look, ${mood}`,
        duration: 5,
        caption: "Wishlist now.",
      },
    ],
  };
}

async function callOpenAICompatible({ gameName, description, genre, mood }) {
  const baseUrl = (process.env.AI_API_BASE_URL || "https://api.openai.com/v1")
    .replace(/\/+$/, "")
    .trim();
  const model = process.env.AI_MODEL || "gpt-4o-mini";

  const system = [
    "You generate a 3-scene game trailer script in JSON.",
    "Return only valid JSON with this exact shape:",
    `{ "tagline": string, "scenes": [{ "title": string, "description": string, "pixversePrompt": string, "duration": number, "caption": string }] }`,
    "Rules:",
    "- Exactly 3 scenes.",
    "- duration is seconds (integer 4-8).",
    "- pixversePrompt must be cinematic and specific for text-to-video generation.",
    "- No markdown, no code fences, no extra keys.",
  ].join("\n");

  const user = [
    `Game name: ${gameName}`,
    `Description: ${description}`,
    `Genre: ${genre}`,
    `Mood: ${mood}`,
  ].join("\n");

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.AI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0.8,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      response_format: { type: "json_object" },
    }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg =
      data?.error?.message || data?.message || "AI API request failed";
    throw new Error(msg);
  }

  const content = data?.choices?.[0]?.message?.content;
  if (!content || typeof content !== "string") {
    throw new Error("AI returned empty content");
  }

  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("AI returned invalid JSON");
  }

  return parsed;
}

function normalizeScript(script) {
  const tagline = safeString(script?.tagline);
  const scenes = Array.isArray(script?.scenes) ? script.scenes : [];
  const normalizedScenes = scenes.slice(0, 3).map((s) => ({
    title: safeString(s?.title) || "Scene",
    description: safeString(s?.description),
    pixversePrompt: safeString(s?.pixversePrompt),
    duration: Number.isFinite(Number(s?.duration)) ? Number(s.duration) : 5,
    caption: safeString(s?.caption),
  }));

  while (normalizedScenes.length < 3) {
    normalizedScenes.push({
      title: "Scene",
      description: "",
      pixversePrompt: "",
      duration: 5,
      caption: "",
    });
  }

  return { tagline, scenes: normalizedScenes };
}

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const gameName = safeString(body?.gameName);
  const description = safeString(body?.description);
  const genre = safeString(body?.genre);
  const mood = safeString(body?.mood);

  if (!gameName || !description) {
    return json({ error: "gameName and description are required" }, { status: 400 });
  }

  if (!process.env.AI_API_KEY) {
    return json(normalizeScript(buildMockScript({ gameName, description, genre, mood })));
  }

  try {
    const script = await callOpenAICompatible({ gameName, description, genre, mood });
    return json(normalizeScript(script));
  } catch (e) {
    return json(
      {
        error:
          e?.message ||
          "Failed to generate script. Check AI_API_KEY and API compatibility.",
      },
      { status: 500 },
    );
  }
}

