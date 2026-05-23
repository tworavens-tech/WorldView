import { useState, useRef, useEffect, useCallback } from 'react';
import { useEntitySearch, type Entity } from '../../hooks/useEntitySearch';

interface IntelligencePanelProps {
  ships: Entity[];
  flights: Entity[];
  onEntitySelect?: (entity: Entity) => void;
}

interface Message {
  role: 'user' | 'assistant';
  content: string;
}

export function IntelligencePanel({
  ships,
  flights,
  onEntitySelect,
}: IntelligencePanelProps) {
  const [activeTab, setActiveTab] = useState<'search' | 'ai'>('search');
  const [searchQuery, setSearchQuery] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const allEntities = [...ships, ...flights];
  const { results, filter, setFilter } = useEntitySearch(allEntities);

  const handleSearch = (query: string) => {
    setSearchQuery(query);
    setFilter({ ...filter, query });
  };

  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || loading) return;

    const userMsg: Message = { role: 'user', content: text };
    const history = [...messages, userMsg];
    setMessages(history);
    setInput('');
    setLoading(true);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setMessages([...history, { role: 'assistant', content: data.reply || data.analysis || '(keine Antwort)' }]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setMessages([...history, { role: 'assistant', content: `Fehler: ${msg}` }]);
    } finally {
      setLoading(false);
    }
  }, [input, loading, messages]);

  const handleAnalyzeEntity = useCallback(async (entity: Entity) => {
    const query = `Analysiere ${entity.name} (${entity.type}) bei ${entity.latitude.toFixed(2)}, ${entity.longitude.toFixed(2)}`;
    const userMsg: Message = { role: 'user', content: query };
    setMessages(prev => [...prev, userMsg]);
    setLoading(true);

    try {
      const res = await fetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType: entity.type === 'ship' ? 'ships' : 'flights',
          query,
          context: entity,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      const parts: string[] = [];
      if (data.analysis) parts.push(data.analysis);
      if (data.risk) parts.push(`Risiko: ${data.risk.toUpperCase()}`);
      if (data.flags?.length) parts.push(`Warnungen: ${data.flags.join(', ')}`);
      if (data.recommendations?.length) parts.push(`Empfehlungen: ${data.recommendations.join(', ')}`);

      setMessages(prev => [...prev, { role: 'assistant', content: parts.join('\n\n') || '(keine Analyse)' }]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setMessages(prev => [...prev, { role: 'assistant', content: `Fehler: ${msg}` }]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  return (
    <div className="wv-intelligence-panel bg-black/80 backdrop-blur border border-cyan-500/30 rounded-lg" style={{ maxHeight: '80vh', display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <div className="border-b border-cyan-500/20 p-3 flex-shrink-0">
        <h2 className="text-cyan-400 text-sm font-mono">INTELLIGENCE CENTER</h2>
        <p className="text-xs text-gray-400">Entity Tracking & KI-Analyse</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 px-3 pt-3 border-b border-cyan-500/10 flex-shrink-0">
        {(['search', 'ai'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-3 py-1 text-xs font-mono transition ${
              activeTab === tab
                ? 'bg-cyan-500/30 text-cyan-300 border-b-2 border-cyan-400'
                : 'text-gray-400 hover:text-cyan-300'
            }`}
          >
            {tab === 'ai' ? 'KI CHAT' : tab.toUpperCase()}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="p-3 flex-1 overflow-y-auto" style={{ minHeight: 0 }}>
        {/* SEARCH TAB */}
        {activeTab === 'search' && (
          <div className="space-y-3">
            <input
              type="text"
              placeholder="Schiffe, Flüge, MMSI, Callsign suchen..."
              value={searchQuery}
              onChange={(e) => handleSearch(e.target.value)}
              className="w-full px-2 py-1 bg-gray-900 border border-cyan-500/30 text-cyan-300 text-xs rounded focus:outline-none focus:border-cyan-400"
            />

            <div className="grid grid-cols-2 gap-2 text-xs">
              <select
                value={filter.type || ''}
                onChange={(e) => setFilter({ ...filter, type: (e.target.value as Entity['type']) || undefined })}
                className="px-2 py-1 bg-gray-900 border border-cyan-500/30 text-cyan-300 rounded focus:outline-none"
              >
                <option value="">Alle Typen</option>
                <option value="ship">Schiffe</option>
                <option value="flight">Flüge</option>
              </select>
              <input
                type="text"
                placeholder="Ländercode..."
                onChange={(e) => setFilter({ ...filter, country: e.target.value || undefined })}
                className="px-2 py-1 bg-gray-900 border border-cyan-500/30 text-cyan-300 rounded focus:outline-none text-xs"
              />
            </div>

            <div className="space-y-1">
              <p className="text-cyan-400 text-xs font-mono">{results.length} ENTITÄTEN GEFUNDEN</p>
              {results.slice(0, 8).map((entity) => (
                <div
                  key={entity.id}
                  onClick={() => {
                    handleAnalyzeEntity(entity);
                    onEntitySelect?.(entity);
                  }}
                  className="px-2 py-1 bg-gray-900/50 border-l-2 border-cyan-500/50 cursor-pointer hover:border-cyan-400 hover:bg-gray-800 text-xs text-gray-300 transition"
                >
                  <p className="font-mono text-cyan-300">{entity.name}</p>
                  <p className="text-gray-500">
                    {entity.type} &bull; {entity.latitude.toFixed(2)}, {entity.longitude.toFixed(2)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* AI CHAT TAB — unified Ollama chat */}
        {activeTab === 'ai' && (
          <div className="flex flex-col gap-3" style={{ minHeight: 0, maxHeight: '50vh' }}>
            <div className="flex-1 overflow-y-auto space-y-2" style={{ minHeight: 0 }}>
              {messages.length === 0 && (
                <p style={{ color: '#374151', fontSize: '11px', fontFamily: 'monospace', fontStyle: 'italic' }}>
                  Frag mich über Regionen, Konflikte, Flugbewegungen oder aktuelle Bedrohungslagen.
                </p>
              )}
              {messages.map((m, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start' }}>
                  <div
                    style={{
                      maxWidth: '88%',
                      padding: '6px 10px',
                      borderRadius: '3px',
                      fontSize: '11px',
                      fontFamily: 'monospace',
                      lineHeight: '1.5',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      ...(m.role === 'user'
                        ? { background: 'rgba(34,211,238,0.08)', color: '#a5f3fc', border: '1px solid rgba(34,211,238,0.2)' }
                        : { background: '#0d1117', color: '#d1d5db', border: '1px solid rgba(255,255,255,0.06)' }),
                    }}
                  >
                    {m.role === 'assistant' && <span style={{ color: '#22d3ee', marginRight: '4px' }}>&#x2B21;</span>}
                    {m.content}
                  </div>
                </div>
              ))}
              {loading && (
                <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
                  <div style={{ padding: '6px 10px', borderRadius: '3px', fontSize: '11px', fontFamily: 'monospace', background: '#0d1117', color: '#22d3ee', border: '1px solid rgba(255,255,255,0.06)', animation: 'pulse 1.5s ease-in-out infinite' }}>
                    &#x2B21; Analysiere...
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            <div className="flex gap-2 flex-shrink-0">
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
                placeholder="Anfrage eingeben..."
                style={{
                  flex: 1, background: '#0d1117', color: '#d1d5db', fontSize: '11px', fontFamily: 'monospace',
                  padding: '5px 8px', borderRadius: '2px', border: '1px solid rgba(255,255,255,0.08)', outline: 'none',
                }}
                onFocus={(e) => { e.currentTarget.style.borderColor = 'rgba(34,211,238,0.4)'; }}
                onBlur={(e) => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.08)'; }}
              />
              <button
                onClick={send}
                disabled={loading || !input.trim()}
                style={{
                  padding: '5px 12px',
                  background: loading || !input.trim() ? 'rgba(34,211,238,0.05)' : 'rgba(34,211,238,0.15)',
                  color: loading || !input.trim() ? '#374151' : '#22d3ee',
                  fontSize: '10px', fontFamily: 'monospace', fontWeight: 700, borderRadius: '2px',
                  border: '1px solid rgba(34,211,238,0.2)', cursor: loading || !input.trim() ? 'not-allowed' : 'pointer',
                  letterSpacing: '0.05em', transition: 'all 0.15s',
                }}
              >
                SENDEN
              </button>
            </div>

            {messages.length > 0 && (
              <button
                onClick={() => setMessages([])}
                style={{ color: '#4b5563', fontSize: '9px', fontFamily: 'monospace', cursor: 'pointer', background: 'none', border: 'none', padding: 0 }}
              >
                VERLAUF LÖSCHEN
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}