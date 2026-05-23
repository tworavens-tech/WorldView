import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { CameraFeed, CameraApiResponse, CameraCountry } from '../types/camera';
import type { IntelFeedItem } from '../components/ui/IntelFeed';

const POLL_INTERVAL = 5 * 60 * 1000; // 5 minutes
const RETRY_BASE = 30_000;
const RETRY_CAP = 120_000;

const COUNTRY_META: Record<string, { name: string; flag: string }> = {
  GB: { name: 'United Kingdom', flag: '🇬🇧' },
  US: { name: 'United States', flag: '🇺🇸' },
  AU: { name: 'Australia', flag: '🇦🇺' },
  SG: { name: 'Singapore', flag: '🇸🇬' },
  DE: { name: 'Germany', flag: '🇩🇪' },
  FR: { name: 'France', flag: '🇫🇷' },
  IT: { name: 'Italy', flag: '🇮🇹' },
  ES: { name: 'Spain', flag: '🇪🇸' },
  JP: { name: 'Japan', flag: '🇯🇵' },
  KR: { name: 'South Korea', flag: '🇰🇷' },
  CA: { name: 'Canada', flag: '🇨🇦' },
  NL: { name: 'Netherlands', flag: '🇳🇱' },
  CH: { name: 'Switzerland', flag: '🇨🇭' },
  AT: { name: 'Austria', flag: '🇦🇹' },
  NO: { name: 'Norway', flag: '🇳🇴' },
  SE: { name: 'Sweden', flag: '🇸🇪' },
  FI: { name: 'Finland', flag: '🇫🇮' },
  TW: { name: 'Taiwan', flag: '🇹🇼' },
  NZ: { name: 'New Zealand', flag: '🇳🇿' },
};

export function useCameras(enabled: boolean, countryFilter: string = 'ALL') {
  const [cameras, setCameras] = useState<CameraFeed[]>([]);
  const [feedItems, setFeedItems] = useState<IntelFeedItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const fetchCameras = useCallback(async () => {
    if (!enabled) return;

    setIsLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams();
      if (countryFilter !== 'ALL') params.set('country', countryFilter);

      const res = await fetch(`/api/cctv?${params}`);
      if (!res.ok) throw new Error(`CCTV API HTTP ${res.status}`);

      const data: CameraApiResponse = await res.json();
      setCameras(data.cameras);
      setRetryCount(0);

      // Generate intel feed items
      const time = new Date().toISOString().slice(11, 19);
      const newFeed: IntelFeedItem[] = [
        {
          id: `cctv-status-${Date.now()}`,
          time,
          type: 'cctv' as any,
          message: `${data.meta.onlineCameras} cameras online across ${data.meta.countries.length} regions`,
        },
      ];
      setFeedItems(newFeed);
    } catch (err: any) {
      console.error('[CCTV] Fetch error:', err.message);
      setError(err.message);
      setRetryCount((c) => c + 1);
    } finally {
      setIsLoading(false);
    }
  }, [enabled, countryFilter]);

  // Poll on interval with exponential backoff on error
  useEffect(() => {
    if (!enabled) {
      setCameras([]);
      setFeedItems([]);
      return;
    }

    fetchCameras();

    const interval = retryCount > 0
      ? Math.min(RETRY_BASE * Math.pow(2, retryCount - 1), RETRY_CAP)
      : POLL_INTERVAL;

    const timer = setInterval(fetchCameras, interval);
    return () => clearInterval(timer);
  }, [fetchCameras, enabled, retryCount]);

  // Derived: country breakdown
  const availableCountries = useMemo<CameraCountry[]>(() => {
    const counts: Record<string, number> = {};
    for (const cam of cameras) {
      counts[cam.country] = (counts[cam.country] || 0) + 1;
    }
    return Object.entries(counts).map(([code, count]) => ({
      code,
      name: COUNTRY_META[code]?.name || code,
      flag: COUNTRY_META[code]?.flag || '🌍',
      count,
    }));
  }, [cameras]);

  // Drone camera: poll stream status every 5s, inject as first camera when active
  const [droneCam, setDroneCam] = useState<CameraFeed | null>(null);
  const droneTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!enabled) { setDroneCam(null); return; }
    const poll = async () => {
      try {
        const [streamRes, statusRes] = await Promise.all([
          fetch('/api/drone/stream').then((r) => r.json()).catch(() => ({ active: false })),
          fetch('/api/drone/status').then((r) => r.json()).catch(() => null),
        ]);
        if (streamRes.active) {
          setDroneCam({
            id: 'drone-dji',
            name: 'DJI Mini 4 Pro — LIVE',
            source: 'dji',
            country: 'DE',
            countryName: 'Drone',
            region: statusRes?.lat ? `${statusRes.lat.toFixed(4)}°, ${statusRes.lon.toFixed(4)}°` : 'UAV',
            latitude: statusRes?.lat ?? 0,
            longitude: statusRes?.lon ?? 0,
            imageUrl: '',
            videoUrl: '/hls/live/dji/index.m3u8',
            available: true,
            lastUpdated: new Date().toISOString(),
          });
        } else {
          setDroneCam(null);
        }
      } catch { setDroneCam(null); }
    };
    poll();
    droneTimerRef.current = setInterval(poll, 5000);
    return () => { if (droneTimerRef.current) clearInterval(droneTimerRef.current); };
  }, [enabled]);

  const allCameras = useMemo(
    () => droneCam ? [droneCam, ...cameras] : cameras,
    [droneCam, cameras],
  );

  const totalOnline = useMemo(() => allCameras.filter((c) => c.available !== false).length, [allCameras]);

  return {
    cameras: allCameras,
    feedItems,
    isLoading,
    error,
    totalOnline,
    totalCameras: cameras.length,
    availableCountries,
    refetch: fetchCameras,
  };
}
