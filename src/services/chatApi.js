// src/services/chatApi.js
//
// Frontend call site — no VITE_API_URL, no CORS setup needed, since the
// function now lives on the same domain as your static React build.

export async function sendChatMessage(messages, provider = "groq") {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages, provider }),
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data?.error || `Request failed with status ${res.status}`);
  }

  return data.reply;
}

/* Example usage inside a component:

import { sendChatMessage } from "../services/chatApi";

async function handleSend(userText) {
  const messages = [{ role: "user", content: userText }];
  try {
    const reply = await sendChatMessage(messages, "groq");
    console.log("AI reply:", reply);
  } catch (err) {
    console.error("Chat error:", err.message);
  }
}

*/
