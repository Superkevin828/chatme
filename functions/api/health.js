// functions/api/health.js
//
// Quick sanity-check endpoint: https://your-project.pages.dev/api/health
// Confirms the Function is deployed and which API keys are actually set,
// without ever revealing the key values themselves.

export async function onRequestGet(context) {
  const { env } = context;

  return new Response(
    JSON.stringify({
      status: "ok",
      groqKeySet: Boolean(env.GROQ_API_KEY),
      geminiKeySet: Boolean(env.GEMINI_API_KEY),
      anthropicKeySet: Boolean(env.ANTHROPIC_API_KEY),
    }),
    { headers: { "Content-Type": "application/json" } }
  );
}
