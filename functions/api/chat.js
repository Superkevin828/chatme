// functions/api/chat.js
//
// Cloudflare Pages Function — replaces your Express /api/chat route.
// Lives at: https://your-project.pages.dev/api/chat
// No separate backend needed — this runs on Cloudflare's edge alongside your static site.
//
// Request body expected from the frontend:
// {
//   "provider": "groq" | "gemini" | "anthropic",   // optional, defaults to "groq"
//   "messages": [{ "role": "user", "content": "hello" }, ...]
// }

export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch (err) {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  const { messages, provider = "groq" } = body;

  if (!Array.isArray(messages) || messages.length === 0) {
    return jsonResponse({ error: "'messages' must be a non-empty array" }, 400);
  }

  try {
    let reply;
    switch (provider) {
      case "groq":
        reply = await callGroq(messages, env);
        break;
      case "gemini":
        reply = await callGemini(messages, env);
        break;
      case "anthropic":
        reply = await callAnthropic(messages, env);
        break;
      default:
        return jsonResponse({ error: `Unknown provider: ${provider}` }, 400);
    }

    return jsonResponse({ reply, provider });
  } catch (err) {
    console.error("chat function error:", err);
    return jsonResponse({ error: err.message || "Upstream AI request failed" }, 502);
  }
}

// Cloudflare Pages Functions require an explicit handler per method.
// This rejects anything that isn't POST with a clean 405 (instead of the
// confusing static-asset 405 you were getting before).
export async function onRequestGet() {
  return jsonResponse({ error: "Use POST for /api/chat" }, 405);
}

// ---------------- Provider adapters ----------------

async function callGroq(messages, env) {
  if (!env.GROQ_API_KEY) throw new Error("GROQ_API_KEY is not set");

  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      messages,
    }),
  });

  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || "Groq request failed");

  return data.choices?.[0]?.message?.content ?? "";
}

async function callGemini(messages, env) {
  if (!env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not set");

  // Gemini uses "contents" with role user/model instead of user/assistant
  const contents = messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${env.GEMINI_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents }),
    }
  );

  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || "Gemini request failed");

  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
}

async function callAnthropic(messages, env) {
  if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
      max_tokens: 1024,
      messages,
    }),
  });

  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || "Anthropic request failed");

  return data.content?.[0]?.text ?? "";
}

// ---------------- Helper ----------------

function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
