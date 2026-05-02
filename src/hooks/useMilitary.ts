/**
 * useMilitary — fetches military aircraft from /api/military
 * (ADSB Exchange + ICAO hex filtering from global flights)
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import type { IntelFeedItem } from '../components/ui/IntelFeed';

export interface MilitaryFlight {
  icao24: string;
  callsign: string;
  registration: string;
  aircraftType: string;
  description: string;
  country: string;
  latitude: number;
  longitude: number;
  altitude: number;
  altitudeFeet: number;
  heading: number | null;
  velocity: number | null;
  velocityKnots: number | null;
  squawk: string;
  military: true;
  militarySource: 'hex' | 'squawk' | 'callsign' | 'adsbexchange';
}

const POLL_INTERVAL = 25_000; // 25 seconds

export function useMilitary(enabled: boolean) {
  const [military, setMilitary] = useState<MilitaryFlight[]>([]);
  const [feedItems, setFeedItems] = useState<IntelFeedItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const prevCountRef = useRef(0);

  const fetch_ = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await fetch('/api/military');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: MilitaryFlight[] = await res.json();
      setMilitary(data);

      // Emit feed item when count changes significantly
      const prev = prevCountRef.current;
      if (Math.abs(data.length - prev) > 3 || prev === 0) {
        prevCountRef.current = data.length;
        if (data.length > 0) {
          setFeedItems([{
            id: `mil-${Date.now()}`,
            type: 'flight',
            message: `${data.length} military aircraft tracked globally`,
            timestamp: new Date().toISOString(),
            severity: data.length > 100 ? 'high' : 'medium',
          }]);
        }
      }
    } catch (err) {
      console.error('[useMilitary] fetch error:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      setMilitary([]);
      return;
    }
    fetch_();
    const id = setInterval(fetch_, POLL_INTERVAL);
    return () => clearInterval(id);
  }, [enabled, fetch_]);

  return { military, feedItems, isLoading };
}
