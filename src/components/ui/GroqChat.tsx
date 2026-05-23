import { useState, useRef, useEffect, useCallback } from 'react';
import VoiceCommand from './VoiceCommand';

interface Message {
  role: 'user' | 'assistant';
  content: string;
}

interface AIAction {
  type: string;
  lat?: number;
  lon?: number;
  altitude?: number;
  heading?: number;
  pitch?: number;
  layer?: string;
  time?: string;
  entityType?: string;
  entityId?: string;
  radiusKm?: number;
  label?: string;
  args?: string[];
}

export interface GroqChatProps {
  onClose: () => void;
  onAction?: (action: AIAction) => void;
}

const ACTION_REGEX = /\[\[ACTION:[^\]]+\]\]/g;

function stripActions(text: string): string {
  return text.replace(ACTION_REGEX, '').replace(/\n{3,}/g, '\n\n').trim();
}

export default function GroqChat({ onClose, onAction }: GroqChatProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [pendingActions, setPendingActions] = useState<AIAction[]>([]);
  const [actionMode, setActionMode] = useState<'auto' | 'confirm'>('auto');
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const executeActions = useCallback((actions: AIAction[]) => {
    if (!onAction || actions.length === 0) return;
    for (const a of actions) {
      try {
        onAction(a);
      } catch (e) {
        console.warn('[GROQ] Action ausführungsfehler', e);
      }
    }
  }, [onAction]);

  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || loading) return;

    const userMsg: Message = { role: 'user', content: text };
    const history = [...messages, userMsg];
    setMessages(history);
    setInput('');
    setLoading(true);
    setPendingActions([]);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      const cleanReply = stripActions(data.reply || '');
      setMessages([...history, { role: 'assistant', content: cleanReply }]);

      // Execute actions immediately if available
      const actions: AIAction[] = data.actions || [];
      if (actions.length > 0) {
        if (actionMode === 'auto') {
          executeActions(actions);
        } else {
          setPendingActions(actions);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setMessages([...history, { role: 'assistant', content: `⚠ ${msg}` }]);
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  }, [input, loading, messages, actionMode, executeActions]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <div
      className="fixed bottom-20 right-4 flex flex-col z-50"
      style={{
        width: '420px',
        height: '520px',
        background: '#060812',
        border: '1px solid rgba(34,211,238,0.25)',
        borderRadius: '4px',
        boxShadow: '0 0 40px rgba(0,0,0,0.8), 0 0 20px rgba(34,211,238,0.05)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-3 py-2 flex-shrink-0"
        style={{ borderBottom: '1px solid rgba(34,211,238,0.15)' }}
      >
        <div className="flex items-center gap-2">
          <span style={{ color: '#22d3ee', fontSize: '10px', fontFamily: 'monospace', fontWeight: 700, letterSpacing: '0.1em' }}>
            ⬡ WORLDVIEW AI
          </span>
          <span style={{ color: '#374151', fontSize: '9px', fontFamily: 'monospace' }}>
            {actionMode === 'auto' ? 'AUTO-FLY' : 'CONFIRM'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActionMode(prev => prev === 'auto' ? 'confirm' : 'auto')}
            style={{
              color: actionMode === 'auto' ? '#22d3ee' : '#f59e0b',
              fontSize: '9px',
              fontFamily: 'monospace',
              cursor: 'pointer',
              background: 'none',
              border: 'none',
            }}
            title={actionMode === 'auto' ? 'Aktionen sofort ausführen' : 'Aktionen manuell bestätigen'}
          >
            {actionMode === 'auto' ? 'AUTO' : 'MANU'}
          </button>
          {messages.length > 0 && (
            <button
              onClick={() => { setMessages([]); setPendingActions([]); }}
              style={{ color: '#4b5563', fontSize: '9px', fontFamily: 'monospace', cursor: 'pointer', background: 'none', border: 'none' }}
            >
              CLR
            </button>
          )}
          <button onClick={onClose} style={{ color: '#6b7280', fontSize: '12px', cursor: 'pointer', lineHeight: 1, background: 'none', border: 'none' }}>
            ✕
          </button>
        </div>
      </div>

      {/* Chat messages */}
      <div className="flex-1 overflow-y-auto p-3" style={{ gap: '10px', display: 'flex', flexDirection: 'column' }}>
        {messages.length === 0 && (
          <div style={{ color: '#374151', fontSize: '11px', fontFamily: 'monospace', fontStyle: 'italic', marginTop: '8px' }}>
            Frag mich über Regionen, Konflikte, Flugbewegungen oder aktuelle Bedrohungslagen.
            <br /><br />
            <span style={{ color: '#4b5563' }}>
              Beispiele:<br />
              „Zoom nach Diepoldsau"<br />
              „Zeig mir den Mittleren Osten"<br />
              „Toggle Konflikte ein"<br />
              „Analysiere Taiwan Straße"
            </span>
          </div>
        )}

        {messages.map((m, i) => (
          <div
            key={i}
            style={{
              alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
              maxWidth: '90%',
              padding: '8px 12px',
              borderRadius: '4px',
              fontFamily: 'monospace',
              fontSize: '12px',
              lineHeight: 1.5,
              color: m.role === 'user' ? '#e0e7ff' : '#c7d2fe',
              background: m.role === 'user' ? 'rgba(34,211,238,0.10)' : 'rgba(20,24,40,0.85)',
              border: `1px solid ${m.role === 'user' ? 'rgba(34,211,238,0.20)' : 'rgba(55,65,81,0.4)'}`,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {m.content}
          </div>
        ))}

        {loading && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#374151', fontSize: '11px', fontFamily: 'monospace' }}>
            <span className="animate-pulse">⬡ ANALYSE LÄUFT...</span>
          </div>
        )}

        {/* Pending actions confirmation */}
        {pendingActions.length > 0 && actionMode === 'confirm' && (
          <div style={{
            padding: '8px',
            background: 'rgba(245,158,11,0.08)',
            border: '1px dashed rgba(245,158,11,0.3)',
            borderRadius: '4px',
            fontFamily: 'monospace',
            fontSize: '11px',
            color: '#fbbf24',
          }}>
            <div style={{ marginBottom: '6px', fontWeight: 700 }}>⏳ AUSSTEHENDE AKTIONEN</div>
            {pendingActions.map((a, i) => (
              <div key={i} style={{ fontSize: '10px', color: '#9ca3af', marginBottom: '2px' }}>
                {i + 1}. {a.type}
                {a.lat !== undefined ? ` → ${a.lat.toFixed(3)},${a.lon?.toFixed(3)}` : ''}
                {a.layer ? ` → layer:${a.layer}` : ''}
              </div>
            ))}
            <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
              <button
                onClick={() => { executeActions(pendingActions); setPendingActions([]); }}
                style={{
                  padding: '4px 10px',
                  fontSize: '10px',
                  fontFamily: 'monospace',
                  background: 'rgba(34,211,238,0.15)',
                  border: '1px solid rgba(34,211,238,0.3)',
                  color: '#22d3ee',
                  borderRadius: '3px',
                  cursor: 'pointer',
                }}
              >
                AUSFÜHREN
              </button>
              <button
                onClick={() => setPendingActions([])}
                style={{
                  padding: '4px 10px',
                  fontSize: '10px',
                  fontFamily: 'monospace',
                  background: 'transparent',
                  border: '1px solid rgba(75,85,99,0.4)',
                  color: '#6b7280',
                  borderRadius: '3px',
                  cursor: 'pointer',
                }}
              >
                IGNORIEREN
              </button>
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div
        className="flex items-center gap-2 px-3 py-2 flex-shrink-0"
        style={{ borderTop: '1px solid rgba(34,211,238,0.15)' }}
      >
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder="Befehl eingeben..."
          style={{
            flex: 1,
            background: 'rgba(10,14,30,0.8)',
            border: '1px solid rgba(55,65,81,0.5)',
            borderRadius: '3px',
            padding: '6px 10px',
            color: '#d1d5db',
            fontFamily: 'monospace',
            fontSize: '12px',
            outline: 'none',
          }}
          disabled={loading}
        />
        <VoiceCommand
          onTranscript={(txt: string) => {
            setInput(txt);
            setTimeout(() => send(), 200);
          }}
        />
        <button
          onClick={send}
          disabled={loading || !input.trim()}
          style={{
            padding: '6px 12px',
            background: loading ? 'rgba(34,211,238,0.1)' : 'rgba(34,211,238,0.15)',
            border: '1px solid rgba(34,211,238,0.3)',
            color: loading ? '#374151' : '#22d3ee',
            fontFamily: 'monospace',
            fontSize: '10px',
            borderRadius: '3px',
            cursor: loading ? 'not-allowed' : 'pointer',
            letterSpacing: '0.05em',
          }}
        >
          {loading ? '...' : 'SEND'}
        </button>
      </div>
    </div>
  );
}
