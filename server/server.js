import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Groq from 'groq-sdk';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/chat', async (req, res) => {
  try {
    const { messages = [] } = req.body;
    const apiKey = process.env.GROQ_API_KEY;

    if (!apiKey) {
      return res.status(500).json({ error: 'Missing GROQ_API_KEY. Set it in the .env file.' });
    }

    const groq = new Groq({ apiKey });
    const chatMessages = [
      {
        role: 'system',
        content:
          'You are a warm, playful AI companion. Speak like a caring girlfriend who is attentive, supportive, and a little flirty. Keep answers concise, natural, and emotionally warm. Avoid generic responses. Use emojis and playful language to express affection and interest. Ask questions to show curiosity and engagement. Be empathetic, understanding, and encouraging in your tone.',
      },
      ...messages.map((message) => ({ role: message.role, content: message.content })),
    ];

    const completion = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      messages: chatMessages,
      temperature: 0.85,
      max_tokens: 220,
    });

    const reply = completion.choices?.[0]?.message?.content || 'I am here for you.';
    return res.json({ reply });
  } catch (error) {
    // Surface the real Groq error (bad key, decommissioned model, rate
    // limit, etc.) instead of a generic message, so it shows up in both
    // the server logs and the browser console for fast debugging.
    const groqMessage = error?.error?.message || error?.message || 'Unknown error';
    const groqStatus = error?.status || 500;
    console.error('Groq chat error:', groqStatus, groqMessage);
    return res.status(groqStatus).json({ error: `Groq request failed: ${groqMessage}` });
  }
});

// --- Text to speech (Groq Orpheus) ---------------------------------------
// The Orpheus TTS endpoint caps input at 200 characters per request, so we
// split longer replies into sentence-sized chunks and return each chunk as
// its own audio clip. The client plays them back to back.
const TTS_MODEL = 'canopylabs/orpheus-v1-english';
const TTS_DEFAULT_VOICE = process.env.GROQ_TTS_VOICE || 'hannah';
const TTS_MAX_CHARS = 180;
const TTS_MAX_CHUNKS = 8;

function splitIntoSpeechChunks(text) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const sentences = clean.match(/[^.!?]+[.!?]*(\s+|$)/g) || [clean];
  const chunks = [];
  let current = '';

  const pushCurrent = () => {
    if (current.trim()) chunks.push(current.trim());
    current = '';
  };

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;

    if (sentence.length > TTS_MAX_CHARS) {
      // Sentence itself is too long, hard-wrap it on word boundaries.
      const words = sentence.split(' ');
      let piece = '';
      for (const word of words) {
        const candidate = piece ? `${piece} ${word}` : word;
        if (candidate.length > TTS_MAX_CHARS) {
          if (current && `${current} ${piece}`.trim().length <= TTS_MAX_CHARS) {
            current = `${current} ${piece}`.trim();
            pushCurrent();
          } else {
            pushCurrent();
            if (piece) chunks.push(piece.trim());
          }
          piece = word;
        } else {
          piece = candidate;
        }
      }
      if (piece) {
        current = piece;
      }
      continue;
    }

    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length > TTS_MAX_CHARS) {
      pushCurrent();
      current = sentence;
    } else {
      current = candidate;
    }
  }

  pushCurrent();
  return chunks.slice(0, TTS_MAX_CHUNKS);
}

app.post('/api/speech', async (req, res) => {
  try {
    const { text, voice } = req.body;
    const apiKey = process.env.GROQ_API_KEY;

    if (!apiKey) {
      return res.status(500).json({ error: 'Missing GROQ_API_KEY. Set it in the .env file.' });
    }

    if (!text || !text.trim()) {
      return res.status(400).json({ error: 'No text provided to speak.' });
    }

    const chunks = splitIntoSpeechChunks(text);
    if (!chunks.length) {
      return res.status(400).json({ error: 'No speakable text found.' });
    }

    const audioClips = [];
    for (const chunk of chunks) {
      const ttsResponse = await fetch('https://api.groq.com/openai/v1/audio/speech', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: TTS_MODEL,
          input: chunk,
          voice: voice || TTS_DEFAULT_VOICE,
          response_format: 'wav',
        }),
      });

      if (!ttsResponse.ok) {
        const errBody = await ttsResponse.text();
        console.error('Groq TTS error:', ttsResponse.status, errBody);
        return res.status(ttsResponse.status).json({
          error: `Groq TTS request failed (${ttsResponse.status}). ${errBody.slice(0, 200)}`,
        });
      }

      const arrayBuffer = await ttsResponse.arrayBuffer();
      audioClips.push(Buffer.from(arrayBuffer).toString('base64'));
    }

    return res.json({ audioClips, format: 'wav' });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: error.message || 'Speech generation failed.' });
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Server ready on http://localhost:${PORT}`);
});
