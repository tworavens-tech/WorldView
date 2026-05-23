import { useState } from 'react';
import MobileModal from './MobileModal';

export interface IntelFeedItem {
  id: string;
  time?: string;
  type: 'flight' | 'seismic' | 'satellite' | 'system' | 'cctv' | 'ship' | 'intel' | 'conflict' | 'fire' | 'weather' | 'disaster' | 'reddit' | 'news' | 'military';
  message: string;
  severity?: 'low' | 'medium' | 'high' | 'critical';
  timestamp?: number | string;
  lat?: number;
  lon?: number;
}

const TYPE_STYLES: Record<string, string> = {
  flight:   'text-wv-cyan',
  seismic:  'text-wv-amber',
  satellite:'text-wv-green',
  system:   'text-wv-muted',
  cctv:     'text-wv-red',
  ship:     'text-wv-cyan',
  intel:    'text-wv-amber',
  conflict: 'text-wv-red',
  fire:     'text-orange-400',
  weather:  'text-blue-400',
  disaster: 'text-wv-red',
  reddit:   'text-orange-400',
  news:     'text-purple-400',
  military: 'text-wv-cyan',
};

const TYPE_LABELS: Record<string, string> = {
  flight:   'ACFT',
  seismic:  'SEIS',
  satellite:'SATS',
  system:   'SYS ',
  cctv:     'CCTV',
  ship:     'AIS ',
  intel:    'INTL',
  conflict: 'CNFL',
  fire:     'FIRE',
  weather:  'WTHR',
  disaster: 'DSTR',
  reddit:   'RDDT',
  news:     'NEWS',
  military: 'MILT',
};

const SEVERITY_DOT: Record<string, string> = {
  low:      'bg-wv-green',
  medium:   'bg-wv-amber',
  high:     'bg-orange-400',
  critical: 'bg-wv-red animate-pulse',
};

interface IntelFeedProps {
  items: IntelFeedItem[];
  isMobile?: boolean;
  onItemClick?: (item: IntelFeedItem) => void;
}

export default function IntelFeed({ items, isMobile = false, onItemClick }: IntelFeedProps) {
  const [visible, setVisible] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);

  const [bootMessages] = useState<IntelFeedItem[]>([
    { id: 'boot-1', time: new Date().toISOString().slice(11, 19), type: 'system', message: 'WORLDVIEW v1.0.0 INITIALISING...' },
    { id: 'boot-2', time: new Date().toISOString().slice(11, 19), type: 'system', message: 'CESIUM 3D ENGINE LOADED' },
    { id: 'boot-3', time: new Date().toISOString().slice(11, 19), type: 'system', message: 'GOOGLE 3D TILES CONNECTED' },
    { id: 'boot-4', time: new Date().toISOString().slice(11, 19), type: 'system', message: 'TACTICAL DISPLAY ONLINE' },
  ]);

  const allItems = [...bootMessages, ...items].slice(-80);
  const liveCount = items.filter((i) => i.type !== 'system').length;

  const renderItem = (item: IntelFeedItem) => {
    const hasLocation = item.lat != null && item.lon != null;
    const clickable = hasLocation && !!onItemClick;

    return (
      <div
        key={item.id}
        onClick={clickable ? () => onItemClick!(item) : undefined}
        title={hasLocation ? `📍 ${item.lat?.toFixed(2)}, ${item.lon?.toFixed(2)} — Klicken zum Fliegen` : undefined}
        style={{ cursor: clickable ? 'pointer' : 'default' }}
        className={`flex gap-2 py-0.5 leading-tight group transition-colors rounded
          ${isMobile ? 'py-1.5 text-[11px]' : 'text-[9px]'}
          ${clickable ? 'hover:bg-white/5 px-1' : ''}
        `}
      >
        <span className="text-wv-muted shrink-0 font-mono">{item.time}</span>
        <span className={`shrink-0 font-bold ${TYPE_STYLES[item.type] ?? 'text-wv-muted'}`}>
          [{TYPE_LABELS[item.type] ?? '????'}]
        </span>
        <span className="text-wv-text/80 flex-1 min-w-0 break-words">{item.message}</span>
        <div className="shrink-0 flex items-center gap-1 ml-1">
          {item.severity && (
            <span className={`w-1.5 h-1.5 rounded-full ${SEVERITY_DOT[item.severity] ?? 'bg-wv-muted'}`} />
          )}
          {hasLocation && (
            <span className="text-wv-cyan/40 group-hover:text-wv-cyan transition-colors" style={{ fontSize: '8px' }}>📍</span>
          )}
        </div>
      </div>
    );
  };

  const feedList = (
    <div className={isMobile ? 'p-3' : 'max-h-72 overflow-y-auto p-2'}>
      {allItems.map(renderItem)}
    </div>
  );

  if (isMobile) {
    return (
      <>
        <button
          onClick={() => setMobileOpen(true)}
          className="fixed top-3 right-3 z-40 w-11 h-11 rounded-lg panel-glass
                     flex items-center justify-center
                     text-wv-cyan hover:bg-white/10 transition-colors
                     select-none active:scale-95"
          aria-label="Open intel feed"
        >
          <span className="text-lg">📡</span>
          {liveCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[16px] h-4 rounded-full bg-wv-cyan
                             text-[8px] text-wv-black font-bold flex items-center justify-center px-0.5">
              {liveCount > 99 ? '99+' : liveCount}
            </span>
          )}
        </button>
        <MobileModal open={mobileOpen} onClose={() => setMobileOpen(false)} title="Intel Feed" icon="📡" accent="bg-wv-cyan">
          {feedList}
        </MobileModal>
      </>
    );
  }

  return (
    <div className="fixed top-4 right-4 w-72 panel-glass rounded-lg overflow-hidden z-40 select-none">
      <div
        className="px-3 py-2 border-b border-wv-border flex items-center justify-between cursor-pointer"
        onClick={() => setVisible(!visible)}
      >
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-wv-cyan animate-pulse" />
          <span className="text-[10px] text-wv-muted tracking-widest uppercase">Intel Feed</span>
          <span className="text-[8px] text-wv-muted/40">📍klickbar</span>
        </div>
        <span className="text-[10px] text-wv-muted">{visible ? '▼' : '▶'}</span>
      </div>
      {visible && feedList}
    </div>
  );
}
