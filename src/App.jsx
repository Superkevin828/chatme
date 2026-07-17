import { useEffect, useMemo, useRef, useState } from 'react';

const starterMessages = [
  {
    role: 'assistant',
    content:
      'Hey love, I am ready to talk with you. Switch to voice mode and I will listen and respond out loud.',
  },
];

function App() {
  const [messages, setMessages] = useState(starterMessages);
  const [input, setInput] = useState('');
  const [mode, setMode] = useState('chat');
  const [isListening, setIsListening] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState('Ready to chat');
  const recognitionRef = useRef(null);
  const bottomRef = useRef(null);

  const speechSupported = useMemo(() => typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window), []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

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
      setStatus(`Voice error: ${event.error}`);
    };

    recognition.onend = () => {
      setIsListening(false);
      setStatus('Voice stopped');
    };

    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((result) => result[0].transcript)
        .join('')
        .trim();

      if (event.results[event.results.length - 1].isFinal) {
        setInput(transcript);
        void handleSend(transcript);
      } else {
        setInput(transcript);
      }
    };

    recognitionRef.current = recognition;

    return () => {
      recognition.stop();
    };
  }, [speechSupported]);

  const speak = (text) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = 1.02;
    utterance.pitch = 1.08;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  };

  const handleSend = async (textOverride) => {
    const trimmed = (textOverride ?? input).trim();
    if (!trimmed) return;

    const userMessage = { role: 'user', content: trimmed };
    const conversation = [...messages, userMessage];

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
      setStatus('Reply sent');
      if (mode === 'voice') {
        speak(assistantMessage.content);
      }
    } catch (error) {
      const fallback = {
        role: 'assistant',
        content: 'I am having trouble right now. Please try again in a moment.',
      };
      setMessages((prev) => [...prev, fallback]);
      setStatus(error.message || 'Something went wrong');
    } finally {
      setIsLoading(false);
    }
  };

  const toggleVoiceMode = () => {
    if (!speechSupported) {
      setStatus('Your browser does not support speech recognition.');
      return;
    }

    if (mode === 'voice') {
      setMode('chat');
      recognitionRef.current?.stop();
      setStatus('Voice mode off');
      return;
    }

    setMode('voice');
    setStatus('Voice mode on');
    recognitionRef.current?.start();
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    void handleSend();
  };

  return (
    <div className="app-shell">
      <div className="card">
        <div className="hero">
          <div>
            <p className="eyebrow">AI Companion</p>
            <h1>Your personal chat bot</h1>
            <p className="subtext">
              Chat normally or switch to voice mode so it listens through your microphone and replies out loud.
            </p>
          </div>
          <button className="mode-toggle" onClick={toggleVoiceMode}>
            {mode === 'voice' ? 'Switch to chat mode' : 'Switch to voice mode'}
          </button>
        </div>

        <div className="status-row">
          <span>{status}</span>
          <span className={`pill ${isListening ? 'listening' : ''}`}>
            {mode === 'voice' ? (isListening ? 'Listening' : 'Ready') : 'Chat'}
          </span>
        </div>

        <div className="message-list">
          {messages.map((message, index) => (
            <div key={`${message.role}-${index}`} className={`bubble ${message.role}`}>
              {message.content}
            </div>
          ))}
          {isLoading ? <div className="bubble assistant">Thinking...</div> : null}
          <div ref={bottomRef} />
        </div>

        <form className="composer" onSubmit={handleSubmit}>
          <input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={mode === 'voice' ? 'Say something or type here...' : 'Type your message...'}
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
