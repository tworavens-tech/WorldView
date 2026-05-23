/**
 * useSurveillance — aggregates all open-source intelligence feeds:
 * NASA EONET, NASA FIRMS, GDELT, EMSC, NOAA Space Weather, Maritime advisories, ACLED.
 */

import { useEffect, useRef, useState, useCallback } from 'react';
import type { IntelFeedItem } from '../components/ui/IntelFeed';

export interface NaturalEvent {
  id: string;
  title: string;
  category: string;
  categoryId: string;
  date: string;
  coordinates: [number, number];
  sources: string;
}

export interface FireDetection {
  latitude: number;
  longitude: number;
  confidence: string;
  date: string;
}

export interface SeismicEvent {
  id: string;
  magnitude: number;
  place: string;
  time: string;
  latitude: number;
  longitude: number;
  depth: number;
}

export interface ConflictEvent {
  date?: string;
  type?: string;
  subtype?: string;
  country?: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  fatalities?: number;
  notes?: string;
  // GDELT fields
  title?: string;
  url?: string;
  source?: string;
}

export interface SpaceWeather {
  kp: { value: number; time: string } | null;
  solarWind: { bt: number; bz: number; speed: number; density: number; time: string } | null;
  alerts: { product: string; message: string; issueTime: string }[];
  geomStormRisk: 'low' | 'medium' | 'high';
  gpsRisk: 'low' | 'medium' | 'high';
}

export interface MaritimeAdvisory {
  area: string;
  threat: string;
  level: 'low' | 'medium' | 'high' | 'critical';
  lat: number;
  lon: number;
}

export interface SurveillanceData {
  naturalEvents: NaturalEvent[];
  fires: FireDetection[];
  seismic: SeismicEvent[];
  conflictNews: ConflictEvent[];
  acledEvents: ConflictEvent[];
  spaceWeather: SpaceWeather | null;
  maritimeAdvisories: MaritimeAdvisory[];
  feedItems: IntelFeedItem[];
  isLoading: boolean;
}

function makeId() {
  return `surv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

const CATEGORY_ICON: Record<string, string> = {
  'Wildfires': '🔥',
  'Volcanoes': '🌋',
  'Severe Storms': '🌪',
  'Floods': '🌊',
  'Earthquakes': '📍',
  'Landslides': '⛰',
  'Sea and Lake Ice': '🧊',
  'Drought': '☀',
  'Dust and Haze': '💨',
  'Manmade': '⚠',
};

export function useSurveillance(enabled: boolean): SurveillanceData {
  const [data, setData] = useState<SurveillanceData>({
    naturalEvents: [],
    fires: [],
    seismic: [],
    conflictNews: [],
    acledEvents: [],
    spaceWeather: null,
    maritimeAdvisories: [],
    feedItems: [],
    isLoading: false,
  });

  const lastSpaceWeatherRef = useRef<string | null>(null);
  const lastEonetCountRef = useRef(0);

  const fetchAll = useCallback(async () => {
    if (!enabled) return;
    setData((prev) => ({ ...prev, isLoading: true }));

    const [eonetRes, firesRes, seismicRes, spaceRes, maritimeRes, acledRes] = await Promise.allSettled([
      fetch('/api/events/natural').then((r) => r.json()),
      fetch('/api/events/fires').then((r) => r.json()),
      fetch('/api/events/seismic').then((r) => r.json()),
      fetch('/api/events/spaceweather').then((r) => r.json()),
      fetch('/api/events/maritime').then((r) => r.json()),
      fetch('/api/events/acled').then((r) => r.json()),
    ]);

    const feedItems: IntelFeedItem[] = [];
    const now = new Date().toISOString();

    const naturalEvents: NaturalEvent[] = eonetRes.status === 'fulfilled' ? eonetRes.value.events || [] : [];
    const fires: FireDetection[] = firesRes.status === 'fulfilled' && !firesRes.value.disabled ? firesRes.value.fires || [] : [];
    const seismic: SeismicEvent[] = seismicRes.status === 'fulfilled' ? seismicRes.value.events || [] : [];
    const spaceWeather: SpaceWeather | null = spaceRes.status === 'fulfilled' ? spaceRes.value : null;
    const maritimeAdvisories: MaritimeAdvisory[] = maritimeRes.status === 'fulfilled' ? maritimeRes.value.advisories || [] : [];
    const acledEvents: ConflictEvent[] = acledRes.status === 'fulfilled' && !acledRes.value.disabled ? acledRes.value.events || [] : [];

    // Generate feed items for new EONET events
    if (naturalEvents.length !== lastEonetCountRef.current) {
      lastEonetCountRef.current = naturalEvents.length;
      const recent = naturalEvents.slice(0, 3);
      for (const ev of recent) {
        const icon = CATEGORY_ICON[ev.category] || '⚠';
        feedItems.push({
          id: makeId(),
          type: 'system',
          message: `${icon} NASA EONET: ${ev.title}`,
          timestamp: now,
          severity: ev.categoryId === 'wildfires' ? 'high' : 'medium',
        });
      }
    }

    // Space weather alerts
    if (spaceWeather) {
      const key = `${spaceWeather.kp?.value}-${spaceWeather.geomStormRisk}`;
      if (key !== lastSpaceWeatherRef.current) {
        lastSpaceWeatherRef.current = key;
        if (spaceWeather.geomStormRisk !== 'low') {
          feedItems.push({
            id: makeId(),
            type: 'system',
            message: `☀ NOAA: Geomagnetic storm Kp=${spaceWeather.kp?.value} — ${spaceWeather.geomStormRisk.toUpperCase()} GPS disruption risk`,
            timestamp: now,
            severity: spaceWeather.geomStormRisk === 'high' ? 'critical' : 'high',
          });
        }
      }
    }

    // ACLED high-fatality events
    const highFatality = acledEvents.filter((e) => (e.fatalities ?? 0) >= 10);
    if (highFatality.length > 0) {
      feedItems.push({
        id: makeId(),
        type: 'system',
        message: `⚔ ACLED: ${highFatality.length} high-casualty events in past 7 days. Worst: ${highFatality[0].location}, ${highFatality[0].country} (${highFatality[0].fatalities} KIA)`,
        timestamp: now,
        severity: 'critical',
      });
    }

    // Fire count
    if (fires.length > 0) {
      feedItems.push({
        id: makeId(),
        type: 'system',
        message: `🔥 NASA FIRMS: ${fires.length} active fire detections (VIIRS satellite)`,
        timestamp: now,
        severity: fires.length > 500 ? 'high' : 'medium',
      });
    }

    setData({
      naturalEvents,
      fires,
      seismic,
      conflictNews: [],
      acledEvents,
      spaceWeather,
      maritimeAdvisories,
      feedItems,
      isLoading: false,
    });
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    fetchAll();
    const interval = setInterval(fetchAll, 5 * 60 * 1000); // every 5 min
    return () => clearInterval(interval);
  }, [enabled, fetchAll]);

  return data;
}
