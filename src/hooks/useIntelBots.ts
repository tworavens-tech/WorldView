import { useEffect, useRef, useCallback, useState } from 'react';
import type { IntelFeedItem } from '../components/ui/IntelFeed';

export interface BotStatus {
  id: string;
  label: string;
  lastPoll: string | null;
  isActive: boolean;
  itemsFound: number;
}

export interface IntelBotsData {
  feedItems: IntelFeedItem[];
  bots: BotStatus[];
  totalItems: number;
}

function makeId(prefix: string) {
  return `bot-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
}

function now(): string {
  return new Date().toISOString().slice(11, 19);
}

function mergeFeed(prev: IntelFeedItem[], incoming: IntelFeedItem[]): IntelFeedItem[] {
  const seen = new Set(prev.map((i) => i.id));
  const newItems = incoming.filter((i) => !seen.has(i.id));
  return [...newItems, ...prev].slice(0, 300);
}

// ─── rough geo hints for common place names ──────────────────────
const GEO_HINTS: Record<string, [number, number]> = {
  ukraine: [49.0, 32.0], russia: [61.5, 105.3], china: [35.8, 104.2],
  taiwan: [23.7, 121.0], israel: [31.0, 34.9], gaza: [31.5, 34.4],
  lebanon: [33.9, 35.5], syria: [34.8, 39.0], iran: [32.4, 53.7],
  iraq: [33.2, 43.7], turkey: [38.9, 35.2], pakistan: [30.4, 69.3],
  afghanistan: [33.9, 67.7], india: [20.6, 79.0], korea: [37.5, 127.0],
  'north korea': [40.3, 127.5], japan: [36.2, 138.3], usa: [37.1, -95.7],
  germany: [51.2, 10.5], france: [46.2, 2.2], uk: [55.4, -3.4],
  'united kingdom': [55.4, -3.4], poland: [51.9, 19.1], nato: [50.0, 15.0],
  sudan: [12.9, 30.2], somalia: [5.2, 46.2], ethiopia: [9.1, 40.5],
  myanmar: [21.9, 96.0], venezuela: [6.4, -66.6], haiti: [18.9, -72.7],
  'saudi arabia': [23.9, 45.1], yemen: [15.6, 48.5], libya: [26.3, 17.2],
  mali: [17.6, -3.9], niger: [17.6, 8.1], nigeria: [9.1, 8.7],
  'south china sea': [12.0, 115.0], 'red sea': [20.0, 38.0],
  'black sea': [43.0, 35.0], crimea: [45.0, 34.0], donbas: [48.1, 37.7],
  zaporizhzhia: [47.8, 35.2], kherson: [46.6, 32.6], kharkiv: [49.9, 36.2],
  kyiv: [50.5, 30.5], moscow: [55.8, 37.6], beijing: [39.9, 116.4],
  tehran: [35.7, 51.4], jerusalem: [31.8, 35.2], damascus: [33.5, 36.3],
  baghdad: [33.3, 44.4], kabul: [34.5, 69.2], islamabad: [33.7, 73.1],
  pyongyang: [39.0, 125.8], taipei: [25.0, 121.5], seoul: [37.6, 127.0],
  'strait of taiwan': [24.0, 120.0], 'strait of hormuz': [26.6, 56.3],
  rafah: [31.3, 34.2], 'west bank': [31.9, 35.2], sinai: [29.8, 34.1],
  aleppo: [36.2, 37.2], idlib: [35.9, 36.6], deir: [35.3, 40.1],
  'south sudan': [6.9, 31.3], congo: [-4.0, 21.8], sahel: [15.0, 2.0],
  balochistan: [28.5, 65.5], kashmir: [34.1, 76.6],
};

function extractGeo(text: string): [number, number] | null {
  const lower = text.toLowerCase();
  // Longer phrases first (avoid "korea" matching "north korea")
  const sorted = Object.entries(GEO_HINTS).sort((a, b) => b[0].length - a[0].length);
  for (const [key, coords] of sorted) {
    if (lower.includes(key)) return coords;
  }
  return null;
}

// ─── individual bot fetch functions ─────────────────────────────

async function botEarthquake(): Promise<IntelFeedItem[]> {
  const r = await fetch('/api/earthquakes', { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('quakes failed');
  const data = await r.json();
  return (data.features || [])
    .filter((e: any) => e.properties?.mag >= 5.0)
    .slice(0, 6)
    .map((e: any) => ({
      id: makeId(`eq-${e.id}`),
      time: now(),
      type: 'seismic' as const,
      message: `M${e.properties.mag.toFixed(1)} — ${e.properties.place}`,
      severity: (e.properties.mag >= 7 ? 'critical' : e.properties.mag >= 6 ? 'high' : 'medium') as any,
      lat: e.geometry?.coordinates?.[1],
      lon: e.geometry?.coordinates?.[0],
    }));
}

async function botGDACS(): Promise<IntelFeedItem[]> {
  const r = await fetch('/api/intel/gdacs', { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`GDACS ${r.status}`);
  const data = await r.json();
  return (data.events || [])
    .filter((e: any) => e.alertLevel === 'Orange' || e.alertLevel === 'Red')
    .slice(0, 4)
    .map((e: any) => {
      const geo = extractGeo(e.title || '');
      return {
        id: makeId(`gdacs-${e.title?.slice(0, 20)}`),
        time: now(),
        type: 'disaster' as const,
        message: `GDACS ${e.alertLevel?.toUpperCase()}: ${e.title}`,
        severity: (e.alertLevel === 'Red' ? 'critical' : 'high') as any,
        lat: e.lat ?? geo?.[0],
        lon: e.lon ?? geo?.[1],
      };
    });
}

async function botWHO(): Promise<IntelFeedItem[]> {
  const r = await fetch('/api/intel/who', { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`WHO ${r.status}`);
  const data = await r.json();
  return (data.alerts || []).slice(0, 3).map((a: any) => {
    const geo = extractGeo(a.title || '');
    return {
      id: makeId(`who-${a.title?.slice(0, 20)}`),
      time: now(), type: 'disaster' as const,
      message: `WHO: ${a.title}`, severity: 'high' as const,
      ...(geo ? { lat: geo[0], lon: geo[1] } : {}),
    };
  });
}

async function botNOAAStorms(): Promise<IntelFeedItem[]> {
  const r = await fetch('/api/intel/noaa-storms', { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`NOAA ${r.status}`);
  const data = await r.json();
  return (data.storms || []).slice(0, 3).map((s: any) => ({
    id: makeId(`storm-${s.title?.slice(0, 20)}`),
    time: now(), type: 'weather' as const,
    message: `NOAA NHC: ${s.title}`, severity: 'high' as const,
  }));
}

async function botSpaceWeather(): Promise<IntelFeedItem[]> {
  const r = await fetch('/api/events/spaceweather', { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`spaceweather ${r.status}`);
  const data = await r.json();
  const items: IntelFeedItem[] = [];
  const kp = data.kp?.value ?? 0;
  if (kp >= 5) items.push({ id: makeId(`sw-kp${kp}`), time: now(), type: 'weather', message: `Kp=${kp} — Geomagnetic Storm (${data.geomStormRisk?.toUpperCase()})`, severity: kp >= 7 ? 'critical' : 'high' });
  const bz = data.solarWind?.bz ?? 0;
  if (bz < -15) items.push({ id: makeId(`sw-bz${bz}`), time: now(), type: 'weather', message: `Bz=${bz} nT — CME impact, GPS disruption likely`, severity: 'critical' });
  return items;
}

async function botACLED(): Promise<IntelFeedItem[]> {
  const r = await fetch('/api/events/acled', { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`ACLED ${r.status}`);
  const data = await r.json();
  if (data.disabled) return [];
  return (data.events || [])
    .filter((e: any) => (e.fatalities ?? 0) >= 10)
    .slice(0, 4)
    .map((e: any) => {
      const geo = extractGeo(e.country || '');
      return {
        id: makeId(`acled-${e.location?.slice(0, 15)}`),
        time: now(), type: 'conflict' as const,
        message: `${e.type} — ${e.location}, ${e.country} (${e.fatalities} KIA)`,
        severity: (e.fatalities >= 50 ? 'critical' : 'high') as any,
        lat: e.lat ?? geo?.[0], lon: e.lon ?? geo?.[1],
      };
    });
}

async function botFires(): Promise<IntelFeedItem[]> {
  const r = await fetch('/api/events/fires', { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`fires ${r.status}`);
  const data = await r.json();
  if (data.disabled) return [];
  const count = (data.fires || []).length;
  if (count === 0) return [];
  return [{ id: makeId(`fires-${count}`), time: now(), type: 'fire', message: `NASA FIRMS: ${count.toLocaleString('en-US')} active thermal anomalies`, severity: count > 1000 ? 'high' : 'medium' }];
}

async function botNaturalEvents(): Promise<IntelFeedItem[]> {
  const r = await fetch('/api/events/natural', { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`EONET ${r.status}`);
  const data = await r.json();
  return (data.events || [])
    .filter((e: any) => ['Volcanoes', 'Severe Storms', 'Floods'].includes(e.category))
    .slice(0, 3)
    .map((e: any) => {
      const geo = extractGeo(e.title || '');
      return {
        id: makeId(`eonet-${e.id}`), time: now(), type: 'disaster' as const,
        message: `NASA EONET: ${e.category} — ${e.title}`,
        severity: (e.category === 'Volcanoes' ? 'high' : 'medium') as any,
        ...(geo ? { lat: geo[0], lon: geo[1] } : {}),
      };
    });
}

async function botReddit(): Promise<IntelFeedItem[]> {
  const r = await fetch('/api/intel/reddit', { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Reddit ${r.status}`);
  const data = await r.json();
  return (data.posts || []).slice(0, 8).map((p: any) => {
    const geo = extractGeo(p.title || '');
    return {
      id: makeId(`reddit-${p.id}`), time: now(), type: 'reddit' as const,
      message: `r/${p.subreddit}: ${p.title}`,
      severity: (p.score > 5000 ? 'high' : p.score > 1000 ? 'medium' : 'low') as any,
      ...(geo ? { lat: geo[0], lon: geo[1] } : {}),
    };
  });
}

async function botNewsRSS(): Promise<IntelFeedItem[]> {
  const r = await fetch('/api/intel/news', { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`News RSS ${r.status}`);
  const data = await r.json();
  return (data.articles || []).slice(0, 8).map((a: any) => {
    const geo = extractGeo(`${a.title || ''} ${a.description || ''}`);
    return {
      id: makeId(`news-${a.id}`), time: now(), type: 'news' as const,
      message: `[${a.source}] ${a.title}`,
      severity: (a.urgent ? 'high' : 'low') as any,
      ...(geo ? { lat: geo[0], lon: geo[1] } : {}),
    };
  });
}

async function botMilitaryActivity(): Promise<IntelFeedItem[]> {
  const r = await fetch('/api/intel/military-activity', { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`mil-activity ${r.status}`);
  const data = await r.json();
  return (data.reports || []).slice(0, 5).map((rep: any) => {
    const geo = extractGeo(rep.title || '');
    return {
      id: makeId(`mil-${rep.id}`), time: now(), type: 'military' as const,
      message: rep.title,
      severity: (rep.urgent ? 'critical' : 'high') as any,
      lat: rep.lat ?? geo?.[0], lon: rep.lon ?? geo?.[1],
    };
  });
}

// ─── Bot definitions ─────────────────────────────────────────────

interface BotDef {
  id: string;
  label: string;
  fn: () => Promise<IntelFeedItem[]>;
  intervalMs: number;
}

const BOT_DEFS: BotDef[] = [
  { id: 'quakes',   label: 'USGS Seismic',      fn: botEarthquake,      intervalMs: 30_000  },
  { id: 'gdacs',    label: 'GDACS Disasters',   fn: botGDACS,           intervalMs: 60_000  },
  { id: 'noaa-s',   label: 'NOAA Storms',       fn: botNOAAStorms,      intervalMs: 60_000  },
  { id: 'space',    label: 'Space Weather',     fn: botSpaceWeather,    intervalMs: 60_000  },
  { id: 'fires',    label: 'NASA FIRMS',        fn: botFires,           intervalMs: 120_000 },
  { id: 'eonet',    label: 'NASA EONET',        fn: botNaturalEvents,   intervalMs: 120_000 },
  { id: 'acled',    label: 'ACLED Conflicts',   fn: botACLED,           intervalMs: 180_000 },
  { id: 'who',      label: 'WHO Outbreaks',     fn: botWHO,             intervalMs: 300_000 },
  { id: 'reddit',   label: 'Reddit OSINT',      fn: botReddit,          intervalMs: 90_000  },
  { id: 'news',     label: 'News RSS (Multi)',  fn: botNewsRSS,         intervalMs: 120_000 },
  { id: 'mil-act',  label: 'Military Activity', fn: botMilitaryActivity,intervalMs: 150_000 },
];

// ─── Hook ────────────────────────────────────────────────────────

export function useIntelBots(enabled: boolean): IntelBotsData {
  const [feedItems, setFeedItems] = useState<IntelFeedItem[]>([]);
  const [botStatuses, setBotStatuses] = useState<BotStatus[]>(
    BOT_DEFS.map((b) => ({ id: b.id, label: b.label, lastPoll: null, isActive: false, itemsFound: 0 }))
  );
  const runningRef = useRef(false);

  const runBot = useCallback(async (def: BotDef) => {
    setBotStatuses((prev) => prev.map((b) => b.id === def.id ? { ...b, isActive: true } : b));
    try {
      const items = await def.fn();
      if (items.length > 0) setFeedItems((prev) => mergeFeed(prev, items));
      setBotStatuses((prev) => prev.map((b) =>
        b.id === def.id ? { ...b, isActive: false, lastPoll: new Date().toISOString(), itemsFound: b.itemsFound + items.length } : b
      ));
    } catch {
      setBotStatuses((prev) => prev.map((b) => b.id === def.id ? { ...b, isActive: false } : b));
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    runningRef.current = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    BOT_DEFS.forEach((def, i) => {
      timers.push(setTimeout(() => { if (runningRef.current) runBot(def); }, i * 2500));
      timers.push(setInterval(() => { if (runningRef.current) runBot(def); }, def.intervalMs) as any);
    });
    return () => { runningRef.current = false; timers.forEach((t) => clearTimeout(t)); };
  }, [enabled, runBot]);

  return { feedItems, bots: botStatuses, totalItems: feedItems.length };
}
