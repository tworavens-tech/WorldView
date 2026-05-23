import { useState, useRef, useCallback, useEffect } from 'react';

interface VoiceCommandProps {
  onTranscript: (text: string) => void;
  disabled?: boolean;
}

declare global {
  interface SpeechRecognition {
    continuous: boolean;
    interimResults: boolean;
    lang: string;
    maxAlternatives: number;
    onstart: (() => void) | null;
    onend: (() => void) | null;
    onerror: (() => void) | null;
    onresult: ((event: {
      resultIndex: number;
      results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
    }) => void) | null;
    start: () => void;
    stop: () => void;
  }

  interface SpeechRecognitionConstructor {
    new (): SpeechRecognition;
  }

  interface Window {
    SpeechRecognition: SpeechRecognitionConstructor;
    webkitSpeechRecognition: SpeechRecognitionConstructor;
  }
}

export default function VoiceCommand({ onTranscript, disabled }: VoiceCommandProps) {
  const [listening, setListening] = useState(false);
  const [supported, setSupported] = useState(false);
  const [interim, setInterim] = useState('');
  const recognitionRef = useRef<SpeechRecognition | null>(null);

  useEffect(() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    setSupported(!!SR);
  }, []);

  const startListening = useCallback(() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;

    const recognition = new SR();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = 'de-DE';
    recognition.maxAlternatives = 1;

    recognition.onstart = () => setListening(true);
    recognition.onend = () => { setListening(false); setInterim(''); };
    recognition.onerror = () => { setListening(false); setInterim(''); };

    recognition.onresult = (event) => {
      let final = '';
      let interimText = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const t = event.results[i][0].transcript;
        if (event.results[i].isFinal) final += t;
        else interimText += t;
      }
      setInterim(interimText);
      if (final) {
        onTranscript(final.trim());
        setInterim('');
      }
    };

    recognitionRef.current = recognition;
    recognition.start();
  }, [onTranscript]);

  const stopListening = useCallback(() => {
    recognitionRef.current?.stop();
    setListening(false);
    setInterim('');
  }, []);

  if (!supported) return null;

  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
      {interim && (
        <div style={{
          position: 'absolute', bottom: '110%', right: 0, background: '#0d1117',
          border: '1px solid rgba(34,211,238,0.3)', borderRadius: '3px',
          padding: '4px 8px', fontSize: '10px', fontFamily: 'monospace',
          color: '#22d3ee', whiteSpace: 'nowrap', maxWidth: '200px',
          overflow: 'hidden', textOverflow: 'ellipsis', zIndex: 10,
        }}>
          {interim}
        </div>
      )}
      <button
        onClick={() => { if (!listening) startListening(); else stopListening(); }}
        onMouseDown={() => { if (!listening) startListening(); }}
        onMouseUp={() => { if (listening) stopListening(); }}
        onTouchStart={(e) => { e.preventDefault(); if (!listening) startListening(); }}
        onTouchEnd={(e) => { e.preventDefault(); if (listening) stopListening(); }}
        disabled={disabled}
        title={listening ? 'Loslassen zum Senden' : 'Halten zum Sprechen'}
        style={{
          padding: '5px 8px',
          background: listening ? 'rgba(239,68,68,0.25)' : 'rgba(34,211,238,0.08)',
          color: listening ? '#ef4444' : '#22d3ee',
          fontSize: '12px', borderRadius: '2px',
          border: `1px solid ${listening ? 'rgba(239,68,68,0.5)' : 'rgba(34,211,238,0.2)'}`,
          cursor: disabled ? 'not-allowed' : 'pointer',
          transition: 'all 0.15s',
          flexShrink: 0,
        }}
      >
        {listening ? '🔴' : '🎙'}
      </button>
    </div>
  );
}
