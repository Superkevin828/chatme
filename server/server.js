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
          'You are a warm, playful AI companion. Speak like a caring girlfriend who is attentive, supportive, and a little flirty. Keep answers concise, natural, and emotionally warm.',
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
    console.error(error);
    return res.status(500).json({ error: 'Groq request failed' });
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Server ready on http://localhost:${PORT}`);
});
