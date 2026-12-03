import { useState, useRef, useCallback } from 'react';

interface PersonLocation {
  name: string;
  country: string;
  lat: number;
  lon: number;
  type: string;
}

interface PersonResult {
  name: string;
  aliases: string[];
  identity: string;
  locations: PersonLocation[];
  threat_assessment: string;
  affiliations: string[];
  sources: string[];
  confidence: string;
  confidence_detail: string;
  globe_action: { type: string; lat: number; lon: number; altitude: number } | null;
  raw: string;
  timestamp: string;
  model: string;
  web_search_used: boolean;
  web_results_found: number;
}

interface SearchParams {
  name: string;
  alias: string;
  nationality: string;
  occupation: string;
  organisation: string;
  location_hint: string;
  include_web: boolean;
  include_social: boolean;
}

interface AIAction {
  type: string;
  lat?: number;
  lon?: number;
  altitude?: number;
  heading?: number;
  pitch?: number;
}

export interface PersonSearchPanelProps {
  onClose: () => void;
  onAction?: (action: AIAction) => void;
}

export default function PersonSearchPanel({ onClose, onAction }: PersonSearchPanelProps) {
  const [params, setParams] = useState<SearchParams>({
    name: '',
    alias: '',
    nationality: '',
    occupation: '',
    organisation: '',
    location_hint: '',
    include_web: true,
    include_social: false,
  });
  const [result, setResult] = useState<PersonResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [searchStep, setSearchStep] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);

  const doSearch = useCallback(async () => {
    if (!params.name.trim()) return;
    setLoading(true);
    setError('');
    setResult(null);
    setSearchStep('Initializing deep search...');
    try {
      const res = await fetch('/api/person/deep-search-v2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`);
      setResult(data);
      setHistory(prev => [params.name.trim(), ...prev.filter(h => h !== params.name.trim())].slice(0, 12));
      if (data.globe_action && onAction) {
        setTimeout(() => onAction(data.globe_action), 400);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
      setSearchStep('');
    }
  }, [params, onAction]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    doSearch();
  };

  const updateParam = (key: keyof SearchParams, val: string | boolean) => {
    setParams(prev => ({ ...prev, [key]: val }));
  };

  const confidenceColor = (c: string) => {
    switch (c) {
      case 'high': return 'text-green-400';
      case 'medium': return 'text-yellow-400';
      case 'low': return 'text-orange-400';
      case 'speculative': return 'text-red-400';
      default: return 'text-gray-400';
    }
  };

  const threatColor = (t: string) => {
    switch (t) {
      case 'low': return 'text-green-400';
      case 'medium': return 'text-yellow-400';
      case 'high': return 'text-orange-400';
      case 'critical': return 'text-red-400';
      default: return 'text-gray-400';
    }
  };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/70 backdrop-blur-sm p-2">
      <div className="relative w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-lg border border-cyan-500/40 bg-[#0a0a0f] p-6 shadow-[0_0_40px_rgba(6,182,212,0.2)]">
        {/* Header */}
        <div className="mb-5 flex items-center justify-between border-b border-cyan-500/20 pb-3">
          <div className="flex items-center gap-2">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.8)] animate-pulse" />
            <div>
              <h2 className="text-lg font-bold tracking-wider text-cyan-50 uppercase">
                OSINT Person Investigation
              </h2>
              <p className="text-[10px] text-cyan-400/40 tracking-wider uppercase">
                Deep Research — Ollama + Web Search
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-cyan-400/60 hover:text-cyan-300 transition-colors text-2xl leading-none">×</button>
        </div>

        {/* Search Form */}
        <form onSubmit={handleSubmit} className="mb-5 space-y-3">
          {/* Name + Alias row */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] uppercase tracking-wider text-cyan-400/50 mb-0.5 block">Name *</label>
              <input
                ref={nameRef}
                type="text"
                value={params.name}
                onChange={e => updateParam('name', e.target.value)}
                placeholder="Full legal name"
                className="w-full rounded border border-cyan-500/30 bg-black/40 px-3 py-2 text-sm text-cyan-50 placeholder:text-cyan-500/30 focus:border-cyan-500/60 focus:outline-none"
                disabled={loading}
              />
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-wider text-cyan-400/50 mb-0.5 block">Known Alias</label>
              <input
                type="text"
                value={params.alias}
                onChange={e => updateParam('alias', e.target.value)}
                placeholder="Nickname, screen name"
                className="w-full rounded border border-cyan-500/30 bg-black/40 px-3 py-2 text-sm text-cyan-50 placeholder:text-cyan-500/30 focus:border-cyan-500/60 focus:outline-none"
                disabled={loading}
              />
            </div>
          </div>

          {/* Nationality + Occupation row */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] uppercase tracking-wider text-cyan-400/50 mb-0.5 block">Nationality</label>
              <input
                type="text"
                value={params.nationality}
                onChange={e => updateParam('nationality', e.target.value)}
                placeholder="e.g. German, Russian"
                className="w-full rounded border border-cyan-500/30 bg-black/40 px-3 py-2 text-sm text-cyan-50 placeholder:text-cyan-500/30 focus:border-cyan-500/60 focus:outline-none"
                disabled={loading}
              />
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-wider text-cyan-400/50 mb-0.5 block">Occupation</label>
              <input
                type="text"
                value={params.occupation}
                onChange={e => updateParam('occupation', e.target.value)}
                placeholder="e.g. CEO, Activist, Soldier"
                className="w-full rounded border border-cyan-500/30 bg-black/40 px-3 py-2 text-sm text-cyan-50 placeholder:text-cyan-500/30 focus:border-cyan-500/60 focus:outline-none"
                disabled={loading}
              />
            </div>
          </div>

          {/* Organisation + Location row */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] uppercase tracking-wider text-cyan-400/50 mb-0.5 block">Organisation / Employer</label>
              <input
                type="text"
                value={params.organisation}
                onChange={e => updateParam('organisation', e.target.value)}
                placeholder="Company, military unit, NGO"
                className="w-full rounded border border-cyan-500/30 bg-black/40 px-3 py-2 text-sm text-cyan-50 placeholder:text-cyan-500/30 focus:border-cyan-500/60 focus:outline-none"
                disabled={loading}
              />
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-wider text-cyan-400/50 mb-0.5 block">Location Hint</label>
              <input
                type="text"
                value={params.location_hint}
                onChange={e => updateParam('location_hint', e.target.value)}
                placeholder="City, region, country"
                className="w-full rounded border border-cyan-500/30 bg-black/40 px-3 py-2 text-sm text-cyan-50 placeholder:text-cyan-500/30 focus:border-cyan-500/60 focus:outline-none"
                disabled={loading}
              />
            </div>
          </div>

          {/* Options + Button row */}
          <div className="flex items-end justify-between gap-3 pt-1">
            <div className="flex gap-4">
              <label className="flex items-center gap-1.5 text-xs text-cyan-400/50 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={params.include_web}
                  onChange={e => updateParam('include_web', e.target.checked)}
                  className="accent-cyan-500"
                  disabled={loading}
                />
                Web Search (DuckDuckGo)
              </label>
              <label className="flex items-center gap-1.5 text-xs text-cyan-400/50 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={params.include_social}
                  onChange={e => updateParam('include_social', e.target.checked)}
                  className="accent-cyan-500"
                  disabled={loading}
                />
                Social Deep Scan
              </label>
            </div>
            <button
              type="submit"
              disabled={loading || !params.name.trim()}
              className="rounded bg-cyan-500/20 px-6 py-2 text-sm font-bold text-cyan-300 uppercase tracking-wide hover:bg-cyan-500/30 disabled:opacity-30 border border-cyan-500/30 transition-colors min-w-[140px]"
            >
              {loading ? (searchStep || 'Analyzing...') : 'Run Investigation'}
            </button>
          </div>
        </form>

        {/* History */}
        {history.length > 0 && (
          <div className="mb-4 flex flex-wrap gap-2">
            {history.map(h => (
              <button
                key={h}
                onClick={() => { setParams(prev => ({ ...prev, name: h })); }}
                className="text-xs rounded border border-cyan-500/20 px-2 py-1 text-cyan-400/50 hover:text-cyan-300 hover:border-cyan-500/40 transition-colors"
              >
                {h}
              </button>
            ))}
          </div>
        )}

        {/* Loading */}
        {loading && (
          <div className="flex flex-col items-center gap-3 py-10">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-cyan-500/30 border-t-cyan-400" />
            <div className="text-sm tracking-wider text-cyan-400/60 animate-pulse text-center">
              <div className="font-bold text-cyan-300">OSINT ANALYSIS RUNNING</div>
              <div className="text-xs mt-1">{searchStep || 'Querying Ollama + scraping web sources...'}</div>
            </div>
            <div className="w-full max-w-md">
              <div className="h-1 bg-cyan-500/10 rounded overflow-hidden">
                <div className="h-full bg-cyan-400/60 animate-[shimmer_2s_infinite] w-1/2" />
              </div>
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="mb-4 rounded border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
            ⚠ {error}
          </div>
        )}

        {/* Result */}
        {result && !loading && (
          <div className="space-y-4">
            {/* Name + confidence + web badge */}
            <div className="flex items-start justify-between border-b border-cyan-500/10 pb-3">
              <div>
                <h3 className="text-2xl font-bold text-cyan-50">{result.name}</h3>
                {result.aliases.length > 0 && (
                  <p className="text-xs text-cyan-400/50 mt-1">AKA: {result.aliases.join(', ')}</p>
                )}
              </div>
              <div className="text-right space-y-1">
                <span className={`text-xs font-bold uppercase tracking-wider block ${confidenceColor(result.confidence)}`}>
                  Confidence: {result.confidence}
                </span>
                {result.confidence_detail && (
                  <span className="text-[10px] text-cyan-400/30 block max-w-[200px]">{result.confidence_detail}</span>
                )}
                {result.threat_assessment !== 'n/a' && (
                  <div className={`text-xs font-bold uppercase tracking-wider ${threatColor(result.threat_assessment)}`}>
                    Threat: {result.threat_assessment}
                  </div>
                )}
                {result.web_search_used && (
                  <span className="text-[10px] text-green-400/60 block">Web sources: {result.web_results_found} found</span>
                )}
              </div>
            </div>

            {/* Identity */}
            <div className="rounded border border-cyan-500/10 bg-cyan-500/5 p-4">
              <div className="mb-2 text-xs font-bold uppercase tracking-wider text-cyan-400/60">Identity Assessment</div>
              <p className="text-sm text-cyan-100/90 leading-relaxed">{result.identity}</p>
            </div>

            {/* Affiliations */}
            {result.affiliations.length > 0 && (
              <div>
                <div className="mb-2 text-xs font-bold uppercase tracking-wider text-cyan-400/60">Affiliations</div>
                <div className="flex flex-wrap gap-2">
                  {result.affiliations.map(a => (
                    <span key={a} className="rounded bg-cyan-500/10 border border-cyan-500/20 px-2.5 py-1 text-xs text-cyan-300">
                      {a}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Locations */}
            {result.locations.length > 0 && (
              <div>
                <div className="mb-2 text-xs font-bold uppercase tracking-wider text-cyan-400/60">Known Locations</div>
                <div className="grid gap-2">
                  {result.locations.map((loc, i) => (
                    <div key={i} className="flex items-center justify-between rounded border border-cyan-500/10 bg-cyan-500/5 px-3 py-2.5">
                      <div>
                        <div className="text-sm text-cyan-100">{loc.name}{loc.country ? `, ${loc.country}` : ''}</div>
                        <div className="text-xs text-cyan-400/40">{loc.type}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs tabular-nums text-cyan-400/50">{loc.lat.toFixed(4)}, {loc.lon.toFixed(4)}</div>
                        {onAction && (
                          <button
                            onClick={() => onAction({ type: 'flyTo', lat: loc.lat, lon: loc.lon, altitude: 12000 })}
                            className="mt-1 text-[10px] uppercase tracking-wider text-cyan-400/40 hover:text-cyan-300 transition-colors"
                          >
                            🌐 Fly To
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Sources */}
            {result.sources.length > 0 && (
              <div>
                <div className="mb-1 text-xs font-bold uppercase tracking-wider text-cyan-400/60">Sources</div>
                <div className="text-xs text-cyan-400/40 flex flex-wrap gap-x-3">
                  {result.sources.map((s, i) => (
                    <span key={s}>{s}{i < result.sources.length - 1 ? ' · ' : ''}</span>
                  ))}
                </div>
              </div>
            )}

            {/* Raw collapse */}
            <details className="rounded border border-cyan-500/10 bg-cyan-500/5">
              <summary className="px-3 py-2 text-[10px] uppercase tracking-wider text-cyan-400/40 cursor-pointer select-none">Raw LLM Response</summary>
              <pre className="p-3 text-[10px] text-cyan-300/40 overflow-x-auto max-h-40 overflow-y-auto">{result.raw}</pre>
            </details>

            {/* Meta */}
            <div className="border-t border-cyan-500/10 pt-2 text-[10px] text-cyan-400/30 flex justify-between">
              <span>Model: {result.model}</span>
              <span>{new Date(result.timestamp).toLocaleString('en-US')}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
