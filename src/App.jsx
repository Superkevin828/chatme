import { useEffect, useMemo, useRef, useState } from 'react';

const starterMessages = [
  {
    role: 'assistant',
    content:
      'Hey love, I am ready to talk with you. Switch to voice mode and I will listen and respond out loud.',
  },
];

// Picks a warm, natural-sounding browser voice as a fallback for when the
// Groq TTS API call fails (offline, rate limited, bad key, etc).
function pickFallbackVoice() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  const preferred = voices.find((v) => /female|samantha|victoria|zira|jenny|aria/i.test(v.name));
  return preferred || voices.find((v) => v.lang?.startsWith('en')) || voices[0];
}

function App() {
  const [messages, setMessages] = useState(starterMessages);
  const [input, setInput] = useState('');
  const [mode, setMode] = useState('chat');
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState('Ready to chat');

  const recognitionRef = useRef(null);
  const bottomRef = useRef(null);
  const orbRef = useRef(null);

  // Refs that always hold the latest value so the SpeechRecognition
  // handlers (registered once) never read stale state/closures.
  const messagesRef = useRef(messages);
  const modeRef = useRef(mode);
  const isSpeakingRef = useRef(false);
  const manualStopRef = useRef(false);

  // Mic-input visualizer (separate lightweight getUserMedia stream just for
  // driving the orb rings while listening; SpeechRecognition itself doesn't
  // expose raw audio levels).
  const micStreamRef = useRef(null);
  const micCtxRef = useRef(null);
  const micRafRef = useRef(null);

  // TTS playback + its own analyser so the orb reacts to the AI's voice.
  const audioElRef = useRef(null);
  const speakCtxRef = useRef(null);
  const speakRafRef = useRef(null);
  const audioQueueRef = useRef([]);

  const speechSupported = useMemo(
    () => typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window),
    []
  );

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  // ---------------------------------------------------------------------
  // Orb ring level helper: writes a CSS variable directly on the DOM node
  // instead of going through React state, so we can update ~60x/sec without
  // triggering re-renders.
  // ---------------------------------------------------------------------
  const setOrbLevel = (value) => {
    if (orbRef.current) {
      orbRef.current.style.setProperty('--level', value.toFixed(3));
    }
  };

  const stopMicVisualizer = () => {
    if (micRafRef.current) cancelAnimationFrame(micRafRef.current);
    micRafRef.current = null;
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;
    }
    if (micCtxRef.current) {
      micCtxRef.current.close().catch(() => {});
      micCtxRef.current = null;
    }
    setOrbLevel(0);
  };

  const startMicVisualizer = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      micCtxRef.current = ctx;

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((sum, v) => sum + v, 0) / data.length;
        if (modeRef.current === 'voice' && !isSpeakingRef.current) {
          setOrbLevel(Math.min(1, avg / 90));
        }
        micRafRef.current = requestAnimationFrame(tick);
      };
      tick();
      return true;
    } catch (error) {
      console.error('Mic visualizer error:', error);
      return false;
    }
  };

  // ---------------------------------------------------------------------
  // Speech recognition setup (registered once)
  // ---------------------------------------------------------------------
  useEffect(() => {
    if (!speechSupported) return;

    const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SpeechRecognitionCtor();
    recognition.lang = 'en-US';
    recognition.continuous = false;
    recognition.interimResults = true;

    recognition.onstart = () => {
      setIsListening(true);
      setStatus('Listening…');
    };

    recognition.onerror = (event) => {
      setIsListening(false);
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setStatus('Microphone access is blocked. Allow it in your browser\u2019s site settings and try again.');
        manualStopRef.current = true;
      } else if (event.error === 'no-speech') {
        setStatus('Didn\u2019t catch that \u2014 still listening…');
      } else if (event.error === 'network') {
        setStatus('Speech recognition needs an internet connection.');
      } else {
        setStatus(`Voice error: ${event.error}`);
      }
    };

    recognition.onend = () => {
      setIsListening(false);
      // Keep the mic "always on" in voice mode: restart automatically
      // unless the user turned voice mode off or the AI is talking
      // (avoids the mic hearing the AI's own reply).
      if (modeRef.current === 'voice' && !isSpeakingRef.current && !manualStopRef.current) {
        setTimeout(() => {
          if (modeRef.current === 'voice' && !isSpeakingRef.current && !manualStopRef.current) {
            try {
              recognition.start();
            } catch {
              // already started; ignore
            }
          }
        }, 250);
      } else if (!manualStopRef.current) {
        setStatus('Voice stopped');
      }
    };

    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((result) => result[0].transcript)
        .join('')
        .trim();

      if (event.results[event.results.length - 1].isFinal) {
        setInput('');
        void handleSend(transcript);
      } else {
        setInput(transcript);
      }
    };

    recognitionRef.current = recognition;

    return () => {
      recognition.onend = null;
      recognition.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speechSupported]);

  // ---------------------------------------------------------------------
  // Text to speech: calls our /api/speech route (Groq Orpheus TTS), plays
  // the returned clips back to back, and drives the orb from real playback
  // volume. Falls back to the browser's built-in voice if the API call
  // fails, so voice mode still works without breaking the whole flow.
  // ---------------------------------------------------------------------
  const stopSpeakVisualizer = () => {
    if (speakRafRef.current) cancelAnimationFrame(speakRafRef.current);
    speakRafRef.current = null;
    if (speakCtxRef.current) {
      speakCtxRef.current.close().catch(() => {});
      speakCtxRef.current = null;
    }
  };

  const speakWithBrowserFallback = (text) =>
    new Promise((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        resolve();
        return;
      }
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-US';
      utterance.rate = 1.02;
      utterance.pitch = 1.08;
      const voice = pickFallbackVoice();
      if (voice) utterance.voice = voice;
      utterance.onboundary = () => setOrbLevel(0.55 + Math.random() * 0.45);
      utterance.onend = () => {
        setOrbLevel(0);
        resolve();
      };
      utterance.onerror = () => {
        setOrbLevel(0);
        resolve();
      };
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    });

  const playClipsWithVisualizer = (base64Clips) =>
    new Promise((resolve, reject) => {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      speakCtxRef.current = ctx;

      const audio = new Audio();
      audioElRef.current = audio;
      const sourceNode = ctx.createMediaElementSource(audio);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      sourceNode.connect(analyser);
      analyser.connect(ctx.destination);

      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((sum, v) => sum + v, 0) / data.length;
        setOrbLevel(Math.min(1, (avg / 80) * 1.1));
        speakRafRef.current = requestAnimationFrame(tick);
      };

      const urls = base64Clips.map(
        (b64) => URL.createObjectURL(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'audio/wav' }))
      );

      let index = 0;
      const playNext = () => {
        if (index >= urls.length) {
          urls.forEach((url) => URL.revokeObjectURL(url));
          resolve();
          return;
        }
        audio.src = urls[index];
        index += 1;
        audio.play().catch(reject);
      };

      audio.onended = playNext;
      audio.onerror = () => reject(new Error('Audio playback failed'));

      tick();
      playNext();
    });

  const speakReply = async (text) => {
    setIsSpeaking(true);
    isSpeakingRef.current = true;
    setStatus('Speaking…');
    // Pause the mic while the AI talks so it doesn't hear itself.
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }

    try {
      const response = await fetch('/api/speech', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'TTS request failed');
      await playClipsWithVisualizer(data.audioClips);
    } catch (error) {
      console.error('Groq TTS failed, falling back to browser voice:', error);
      setStatus('Using device voice (API voice unavailable right now)');
      await speakWithBrowserFallback(text);
    } finally {
      stopSpeakVisualizer();
      setOrbLevel(0);
      setIsSpeaking(false);
      isSpeakingRef.current = false;

      if (modeRef.current === 'voice' && !manualStopRef.current) {
        setStatus('Listening…');
        try {
          recognitionRef.current?.start();
        } catch {
          // already running; ignore
        }
      }
    }
  };

  const handleSend = async (textOverride) => {
    const trimmed = (textOverride ?? input).trim();
    if (!trimmed) return;

    const userMessage = { role: 'user', content: trimmed };
    const conversation = [...messagesRef.current, userMessage];

    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);
    setStatus('Thinking…');

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: conversation }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to get a reply');

      const assistantMessage = { role: 'assistant', content: data.reply };
      setMessages((prev) => [...prev, assistantMessage]);
      setIsLoading(false);

      if (modeRef.current === 'voice') {
        await speakReply(assistantMessage.content);
      } else {
        setStatus('Reply sent');
      }
    } catch (error) {
      const fallback = {
        role: 'assistant',
        content: 'I am having trouble right now. Please try again in a moment.',
      };
      setMessages((prev) => [...prev, fallback]);
      setStatus(error.message || 'Something went wrong');
      setIsLoading(false);
    }
  };

  const toggleVoiceMode = async () => {
    if (!speechSupported) {
      setStatus('Your browser does not support speech recognition. Try Chrome or Edge.');
      return;
    }

    if (mode === 'voice') {
      manualStopRef.current = true;
      setMode('chat');
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      if (audioElRef.current) audioElRef.current.pause();
      window.speechSynthesis?.cancel();
      stopMicVisualizer();
      stopSpeakVisualizer();
      setIsSpeaking(false);
      isSpeakingRef.current = false;
      setStatus('Voice mode off');
      return;
    }

    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      setStatus('Voice mode needs HTTPS (or localhost) to access your microphone.');
      return;
    }

    setStatus('Requesting microphone access…');
    const micOk = await startMicVisualizer();
    if (!micOk) {
      setStatus('Microphone access was denied or unavailable. Check your browser permissions and try again.');
      return;
    }

    manualStopRef.current = false;
    setMode('voice');
    setStatus('Voice mode on \u2014 listening…');
    try {
      recognitionRef.current?.start();
    } catch {
      // ignore double-start
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    void handleSend();
  };

  const isVoiceView = mode === 'voice';
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');

  const orbState = isSpeaking ? 'speaking' : isListening ? 'listening' : isLoading ? 'thinking' : 'idle';

  return (
    <div className="app-shell">
      <div className={`card ${isVoiceView ? 'card--voice' : ''}`}>
        <div className="hero">
          <div>
            <p className="eyebrow">AI Companion</p>
            <h1>Your personal chat bot</h1>
            <p className="subtext">
              Chat normally or switch to voice mode so it listens through your microphone and replies out loud.
            </p>
          </div>
          <button className="mode-toggle" onClick={toggleVoiceMode}>
            {isVoiceView ? 'Switch to chat mode' : 'Switch to voice mode'}
          </button>
        </div>

        <div className="status-row">
          <span>{status}</span>
          <span className={`pill ${isListening ? 'listening' : ''} ${isSpeaking ? 'speaking' : ''}`}>
            {isVoiceView ? (isSpeaking ? 'Speaking' : isListening ? 'Listening' : 'Ready') : 'Chat'}
          </span>
        </div>

        {isVoiceView ? (
          <div className="voice-stage">
            <div ref={orbRef} className={`orb orb--${orbState}`} style={{ '--level': 0 }}>
              <span className="orb-ring orb-ring--1" />
              <span className="orb-ring orb-ring--2" />
              <span className="orb-ring orb-ring--3" />
              <span className="orb-core" />
            </div>

            <div className="voice-captions">
              {lastUser ? <p className="caption caption--user">You: {lastUser.content}</p> : null}
              <p className="caption caption--assistant">
                {isLoading ? 'Thinking…' : lastAssistant?.content}
              </p>
            </div>
          </div>
        ) : (
          <div className="message-list">
            {messages.map((message, index) => (
              <div key={`${message.role}-${index}`} className={`bubble ${message.role}`}>
                {message.content}
              </div>
            ))}
            {isLoading ? <div className="bubble assistant">Thinking...</div> : null}
            <div ref={bottomRef} />
          </div>
        )}

        <form className="composer" onSubmit={handleSubmit}>
          <input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={isVoiceView ? 'Say something or type here...' : 'Type your message...'}
            disabled={isLoading}
          />
          <button type="submit" disabled={isLoading || !input.trim()}>
            Send
          </button>
        </form>
      </div>
    </div>
  );
}

export default App;
