import { ZONES, ZONE_COLORS } from '../../data/zones';

interface ZoneDetailPanelProps {
  zoneId: string;
  onClose: () => void;
}

const TYPE_LABEL: Record<string, string> = {
  'gps-blockade': '⚡ GPS DENIED',
  'war-zone': '⚔ CONFLICT ZONE',
  'sanctions': '⊘ SANCTIONS',
};

const SEVERITY_COLOR: Record<string, string> = {
  critical: 'text-red-400 border-red-500/60 bg-red-900/20',
  high:     'text-orange-400 border-orange-500/60 bg-orange-900/20',
  medium:   'text-yellow-400 border-yellow-500/60 bg-yellow-900/20',
  low:      'text-green-400 border-green-500/60 bg-green-900/20',
};

export default function ZoneDetailPanel({ zoneId, onClose }: ZoneDetailPanelProps) {
  const zone = ZONES.find((z) => z.id === zoneId);
  if (!zone) return null;

  const colors = ZONE_COLORS[zone.type];
  const accentHex = colors.outline;

  return (
    <div
      className="fixed right-4 top-1/2 -translate-y-1/2 w-80 z-50 flex flex-col gap-0 rounded-lg overflow-hidden shadow-2xl"
      style={{ border: `1px solid ${accentHex}55`, background: 'rgba(4,6,14,0.96)' }}
    >
      {/* Header bar */}
      <div
        className="flex items-center justify-between px-3 py-2"
        style={{ background: `${accentHex}22`, borderBottom: `1px solid ${accentHex}44` }}
      >
        <div className="flex items-center gap-2">
          <span className="text-xs font-mono font-bold" style={{ color: accentHex }}>
            {TYPE_LABEL[zone.type]}
          </span>
          <span
            className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${SEVERITY_COLOR[zone.severity]}`}
          >
            {zone.severity.toUpperCase()}
          </span>
        </div>
        <button
          onClick={onClose}
          className="text-gray-500 hover:text-white text-sm font-mono transition"
          title="Close"
        >
          ✕
        </button>
      </div>

      {/* Zone name */}
      <div className="px-3 pt-3 pb-1">
        <h2 className="text-white text-sm font-mono font-bold leading-tight">{zone.name}</h2>
        <p className="text-gray-400 text-[10px] mt-0.5 font-mono">
          Source: {zone.source}
        </p>
      </div>

      <div className="px-3 pb-3 space-y-3 overflow-y-auto max-h-[60vh]">
        {/* Description */}
        <p className="text-gray-300 text-xs leading-relaxed">{zone.description}</p>

        {/* Frontline note (war zones) */}
        {zone.frontlineNote && (
          <div
            className="rounded p-2 text-xs"
            style={{ background: `${accentHex}15`, border: `1px solid ${accentHex}40` }}
          >
            <p className="text-[10px] font-mono mb-1" style={{ color: accentHex }}>
              ▶ FRONTLINE STATUS
            </p>
            <p className="text-gray-200 leading-relaxed">{zone.frontlineNote}</p>
          </div>
        )}

        {/* Recent events */}
        {zone.recentEvents && zone.recentEvents.length > 0 && (
          <div>
            <p className="text-[10px] font-mono mb-1.5" style={{ color: accentHex }}>
              ◎ RECENT INTELLIGENCE
            </p>
            <ul className="space-y-1.5">
              {zone.recentEvents.map((evt, i) => (
                <li key={i} className="flex gap-2 text-xs text-gray-300 leading-snug">
                  <span style={{ color: accentHex }} className="mt-0.5 shrink-0">•</span>
                  <span>{evt}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Footer */}
        <div className="pt-1 border-t border-white/5 text-[10px] text-gray-600 font-mono">
          Data: {zone.source} · Updated {zone.updatedAt}
        </div>
      </div>
    </div>
  );
}
