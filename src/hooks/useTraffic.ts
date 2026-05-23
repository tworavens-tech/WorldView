import { useState, useEffect, useRef, useCallback } from 'react';

export interface RoadSegment {
  id: string;
  name: string;
  highway: string;
  maxspeed: number;
  geometry: Array<{ lat: number; lon: number }>;
  length_meters: number;
}

export interface CongestionStep {
  level: 'free' | 'light' | 'moderate' | 'heavy';
  ratio: number;
  start: { lat: number; lng: number };
  end: { lat: number; lng: number };
  distance: number;
  duration_normal: number;
  duration_traffic: number;
  polyline?: string;
}

export function useTraffic(
  enabled: boolean,
  latitude: number,
  longitude: number,
  altitude: number
) {
  const [roads, setRoads] = useState<RoadSegment[]>([]);
  const [congestion, setCongestion] = useState<CongestionStep[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const fetchedBboxRef = useRef<string | null>(null);
  const congestionBboxRef = useRef<string | null>(null);
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const shouldFetchRoads = altitude < 2_000_000;

  const calculateBbox = useCallback((lat: number, lon: number, alt: number) => {
    const scale = Math.max(0.005, Math.min(alt / 222000, 0.15));
    return {
      south: lat - scale,
      west: lon - scale,
      north: lat + scale,
      east: lon + scale,
    };
  }, []);

  const bboxKey = useCallback((lat: number, lon: number, alt: number, tick: number) => {
    const precision = 3;
    return `${lat.toFixed(precision)},${lon.toFixed(precision)},${alt.toFixed(0)},${tick}`;
  }, []);

  useEffect(() => {
    if (!enabled || !shouldFetchRoads) return;
    const id = setInterval(() => {
      fetchedBboxRef.current = null;
      congestionBboxRef.current = null;
      setRefreshTick((t) => t + 1);
    }, 60000);
    return () => clearInterval(id);
  }, [enabled, shouldFetchRoads]);

  useEffect(() => {
    if (!enabled || !shouldFetchRoads) {
      setRoads([]);
      setCongestion([]);
      fetchedBboxRef.current = null;
      congestionBboxRef.current = null;
      return;
    }

    const currentKey = bboxKey(latitude, longitude, altitude, refreshTick);
    if (fetchedBboxRef.current === currentKey) return;

    const bbox = calculateBbox(latitude, longitude, altitude);
    const span = Math.max(bbox.north - bbox.south, bbox.east - bbox.west);
    if (span > 1) return;

    let cancelled = false;

    const fetchRoads = async () => {
      setLoading(true);

      const params = new URLSearchParams({
        south: bbox.south.toString(),
        west: bbox.west.toString(),
        north: bbox.north.toString(),
        east: bbox.east.toString(),
      });

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);

      try {
        const res = await fetch(`/api/traffic/roads?${params}`, {
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (!res.ok) throw new Error(`Traffic API HTTP ${res.status}`);
        if (cancelled) return;

        const data = await res.json();
        const roadData = data.roads as RoadSegment[];

        if (cancelled) return;

        fetchedBboxRef.current = currentKey;
        retryCountRef.current = 0;
        setRoads(roadData);
      } catch (err) {
        clearTimeout(timeoutId);
        if (cancelled) return;

        retryCountRef.current++;
        if (retryCountRef.current <= 3) {
          const backoff = Math.min(5000 * Math.pow(2, retryCountRef.current - 1), 30000);
          retryTimerRef.current = setTimeout(() => {
            if (!cancelled) fetchRoads();
          }, backoff);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchRoads();

    return () => {
      cancelled = true;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, [enabled, latitude, longitude, altitude, shouldFetchRoads, bboxKey, calculateBbox, refreshTick]);

  useEffect(() => {
    if (!enabled || !shouldFetchRoads) return;

    const congestionKey = `cong:${latitude.toFixed(1)},${longitude.toFixed(1)},${refreshTick}`;
    if (congestionBboxRef.current === congestionKey) return;
    congestionBboxRef.current = congestionKey;

    let cancelled = false;

    const fetchCongestion = async () => {
      try {
        const origin = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
        const dest = `${(latitude + 0.02).toFixed(4)},${(longitude + 0.02).toFixed(4)}`;

        const res = await fetch(
          `/api/google/traffic-congestion?origin=${origin}&destination=${dest}`,
          { signal: AbortSignal.timeout(15000) }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data.congestion) setCongestion(data.congestion);
      } catch {
        // Congestion is optional
      }
    };

    fetchCongestion();

    return () => { cancelled = true; };
  }, [enabled, latitude, longitude, shouldFetchRoads, refreshTick]);

  useEffect(() => {
    return () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, []);

  return { roads, congestion, loading, shouldFetchRoads };
}