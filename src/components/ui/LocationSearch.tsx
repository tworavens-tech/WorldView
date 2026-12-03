import { useState, useRef, useCallback, useEffect } from 'react';

interface Result {
  name: string;
  lat: number;
  lon: number;
}

interface LocationSearchProps {
  onFlyTo: (lat: number, lon: number) => void;
}

export default function LocationSearch({ onFlyTo }: LocationSearchProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const search = useCallback(async (q: string) => {
    if (q.length < 2) { setResults([]); return; }
    setLoading(true);
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);
      const r = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (!r.ok) { setResults([]); return; }
      const data: Result[] = await r.json();
      setResults(data.slice(0, 5));
    } catch { setResults([]); } finally {
      setLoading(false);
    }
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setQuery(val);
    setOpen(true);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => search(val), 350);
  };

  const handleSelect = (r: Result) => {
    onFlyTo(r.lat, r.lon);
    setQuery('');
    setResults([]);
    setOpen(false);
  };

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '220px' }}>
      <div style={{ display: 'flex', alignItems: 'center', background: 'rgba(6,8,18,0.85)', border: '1px solid rgba(34,211,238,0.25)', borderRadius: '3px', padding: '0 8px', gap: 6 }}>
        <span style={{ color: '#22d3ee', fontSize: '11px', flexShrink: 0 }}>⌖</span>
        <input
          type="text"
          value={query}
          onChange={handleChange}
          onFocus={() => setOpen(true)}
          placeholder="Search for a place..."
          style={{
            flex: 1, background: 'transparent', color: '#d1d5db', fontSize: '11px',
            fontFamily: 'monospace', padding: '5px 0', border: 'none', outline: 'none',
          }}
        />
        {loading && <span style={{ color: '#374151', fontSize: '9px', fontFamily: 'monospace' }}>...</span>}
      </div>

      {open && results.length > 0 && (
        <div
          style={{
            position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 2,
            background: '#060812', border: '1px solid rgba(34,211,238,0.2)',
            borderRadius: '3px', zIndex: 200, maxHeight: 200, overflowY: 'auto',
          }}
        >
          {results.map((r, i) => (
            <button
              key={i}
              onClick={() => handleSelect(r)}
              style={{
                display: 'block', width: '100%', textAlign: 'left',
                padding: '6px 10px', fontSize: '10px', fontFamily: 'monospace',
                color: '#9ca3af', background: 'transparent', border: 'none', cursor: 'pointer',
                borderBottom: i < results.length - 1 ? '1px solid rgba(255,255,255,0.04)' : 'none',
              }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.background = 'rgba(34,211,238,0.08)'; (e.currentTarget as HTMLButtonElement).style.color = '#22d3ee'; }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent'; (e.currentTarget as HTMLButtonElement).style.color = '#9ca3af'; }}
            >
              {r.name.length > 50 ? r.name.slice(0, 50) + '…' : r.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
