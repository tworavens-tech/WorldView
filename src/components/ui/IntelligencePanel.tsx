import { useState } from 'react';
import { useGroqAI } from '../../hooks/useGroqAI';
import { useEntitySearch, type Entity } from '../../hooks/useEntitySearch';

interface IntelligencePanelProps {
  ships: Entity[];
  flights: Entity[];
  onEntitySelect?: (entity: Entity) => void;
}

export function IntelligencePanel({
  ships,
  flights,
  onEntitySelect,
}: IntelligencePanelProps) {
  const [activeTab, setActiveTab] = useState<'search' | 'ai' | 'analysis'>('search');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEntity, setSelectedEntity] = useState<Entity | null>(null);

  const allEntities = [...ships, ...flights];
  const { results, filter, setFilter } = useEntitySearch(allEntities);
  const { analyze, loading, result: aiResult } = useGroqAI();

  const handleSearch = (query: string) => {
    setSearchQuery(query);
    setFilter({ ...filter, query });
  };

  const handleAnalyzeEntity = async (entity: Entity) => {
    setSelectedEntity(entity);
    await analyze({
      entityType: entity.type === 'ship' ? 'ships' : 'flights',
      query: `Analyze ${entity.name} (${entity.type}) at ${entity.latitude.toFixed(2)}, ${entity.longitude.toFixed(2)}`,
      context: entity,
    });
  };

  const handleGlobalAnalysis = async () => {
    await analyze({
      entityType: 'all',
      query: `Provide intelligence summary: ${ships.length} ships, ${flights.length} flights. Identify anomalies, hotspots, and potential threats.`,
      context: { shipCount: ships.length, flightCount: flights.length },
    });
  };

  return (
    <div className="wv-intelligence-panel bg-black/80 backdrop-blur border border-cyan-500/30 rounded-lg">
      {/* Header */}
      <div className="border-b border-cyan-500/20 p-3">
        <h2 className="text-cyan-400 text-sm font-mono">INTELLIGENCE CENTER</h2>
        <p className="text-xs text-gray-400">Global Entity Tracking & Analysis</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 px-3 pt-3 border-b border-cyan-500/10">
        {(['search', 'ai', 'analysis'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-3 py-1 text-xs font-mono transition ${
              activeTab === tab
                ? 'bg-cyan-500/30 text-cyan-300 border-b-2 border-cyan-400'
                : 'text-gray-400 hover:text-cyan-300'
            }`}
          >
            {tab.toUpperCase()}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="p-3 space-y-3 max-h-96 overflow-y-auto">
        {/* SEARCH TAB */}
        {activeTab === 'search' && (
          <div className="space-y-3">
            <input
              type="text"
              placeholder="Search ships, flights, MMSI, callsign..."
              value={searchQuery}
              onChange={(e) => handleSearch(e.target.value)}
              className="w-full px-2 py-1 bg-gray-900 border border-cyan-500/30 text-cyan-300 text-xs rounded focus:outline-none focus:border-cyan-400"
            />

            {/* Filters */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <select
                value={filter.type || ''}
                onChange={(e) => setFilter({ ...filter, type: (e.target.value as Entity['type']) || undefined })}
                className="px-2 py-1 bg-gray-900 border border-cyan-500/30 text-cyan-300 rounded focus:outline-none"
              >
                <option value="">All Types</option>
                <option value="ship">Ships</option>
                <option value="flight">Flights</option>
              </select>
              <input
                type="text"
                placeholder="Country code..."
                onChange={(e) => setFilter({ ...filter, country: e.target.value || undefined })}
                className="px-2 py-1 bg-gray-900 border border-cyan-500/30 text-cyan-300 rounded focus:outline-none text-xs"
              />
            </div>

            {/* Results */}
            <div className="space-y-1">
              <p className="text-cyan-400 text-xs font-mono">{results.length} ENTITIES FOUND</p>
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
                    {entity.type} • {entity.latitude.toFixed(2)}, {entity.longitude.toFixed(2)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* AI TAB */}
        {activeTab === 'ai' && (
          <div className="space-y-2">
            <button
              onClick={handleGlobalAnalysis}
              disabled={loading}
              className="w-full px-2 py-1 bg-cyan-600/30 border border-cyan-500 text-cyan-300 rounded text-xs font-mono hover:bg-cyan-500/40 disabled:opacity-50 transition"
            >
              {loading ? 'ANALYZING...' : 'GLOBAL THREAT ASSESSMENT'}
            </button>

            {selectedEntity && (
              <button
                onClick={() => handleAnalyzeEntity(selectedEntity)}
                disabled={loading}
                className="w-full px-2 py-1 bg-blue-600/30 border border-blue-500 text-blue-300 rounded text-xs font-mono hover:bg-blue-500/40 disabled:opacity-50 transition"
              >
                {loading ? 'ANALYZING...' : `ANALYZE ${selectedEntity.name.toUpperCase()}`}
              </button>
            )}
          </div>
        )}

        {/* ANALYSIS TAB */}
        {activeTab === 'analysis' && (
          <div className="space-y-2">
            {aiResult ? (
              <div className="space-y-2 text-xs">
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-1 rounded font-mono text-white ${
                      aiResult.risk === 'critical'
                        ? 'bg-red-600'
                        : aiResult.risk === 'high'
                          ? 'bg-orange-600'
                          : aiResult.risk === 'medium'
                            ? 'bg-yellow-600'
                            : 'bg-green-600'
                    }`}
                  >
                    {aiResult.risk.toUpperCase()}
                  </span>
                </div>

                <p className="text-gray-300 whitespace-pre-wrap">{aiResult.analysis}</p>

                {aiResult.flags.length > 0 && (
                  <div>
                    <p className="text-cyan-400 font-mono">ANOMALIES:</p>
                    {aiResult.flags.map((flag, i) => (
                      <p key={i} className="text-red-400 text-xs">
                        • {flag}
                      </p>
                    ))}
                  </div>
                )}

                {aiResult.recommendations.length > 0 && (
                  <div>
                    <p className="text-green-400 font-mono">RECOMMENDATIONS:</p>
                    {aiResult.recommendations.map((rec, i) => (
                      <p key={i} className="text-green-300 text-xs">
                        • {rec}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-gray-500 text-xs">Run analysis to see results</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
