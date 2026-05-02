/**
 * useIntelAI — autonomous background intelligence analyst.
 *
 * Every N seconds it analyzes current entity data against known threat zones
 * and pushes findings to the IntelFeed as AI-tagged events.
 * Uses rule-based analysis locally (no API needed) plus optional Groq calls.
 */

import { useEffect, useRef, useCallback } from 'react';
import { ZONES } from '../data/zones';
import { isMilitaryHex, isMilitaryCallsign } from '../data/military';
import type { IntelFeedItem } from '../components/ui/IntelFeed';

interface Flight {
  icao24: string;
  callsign: string;
  latitude: number;
  longitude: number;
  altitude: number;
  squawk?: string;
  country?: string;
}

interface Ship {
  mmsi: string;
  name: string;
  latitude: number;
  longitude: number;
  sog: number;
  country?: string | null;
}

interface UseIntelAIOptions {
  flights: Flight[];
  ships: Ship[];
  intervalMs?: number;
  onAlert: (item: IntelFeedItem) => void;
  enabled: boolean;
}

// Haversine distance in km
function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
    Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Simple point-in-polygon (ray casting)
function pointInPolygon(lat: number, lon: number, coords: number[]): boolean {
  let inside = false;
  const n = coords.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = coords[i * 2], yi = coords[i * 2 + 1];
    const xj = coords[j * 2], yj = coords[j * 2 + 1];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function isInZone(lat: number, lon: number, zone: typeof ZONES[0]): boolean {
  if (zone.geometry.kind === 'circle') {
    const dist = haversine(lat, lon, zone.geometry.lat, zone.geometry.lon);
    return dist < zone.geometry.radiusMeters / 1000;
  }
  return pointInPolygon(lat, lon, zone.geometry.coords);
}

function makeId() {
  return `ai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function useIntelAI({ flights, ships, intervalMs = 90_000, onAlert, enabled }: UseIntelAIOptions) {
  const lastAlertRef = useRef<Map<string, number>>(new Map());
  const onAlertRef = useRef(onAlert);
  useEffect(() => { onAlertRef.current = onAlert; });

  const analyze = useCallback(() => {
    const now = Date.now();
    const COOLDOWN = 10 * 60 * 1000; // 10 min per unique alert key

    const shouldAlert = (key: string) => {
      const last = lastAlertRef.current.get(key) ?? 0;
      if (now - last > COOLDOWN) {
        lastAlertRef.current.set(key, now);
        return true;
      }
      return false;
    };

    const alerts: IntelFeedItem[] = [];

    // ─── 1. Flights inside GPS-denied zones ───────────────────
    const gpsZones = ZONES.filter((z) => z.type === 'gps-blockade');
    for (const zone of gpsZones) {
      let count = 0;
      for (const f of flights) {
        if (!f.latitude || !f.longitude) continue;
        if (isInZone(f.latitude, f.longitude, zone)) count++;
      }
      if (count > 0) {
        const key = `gps-${zone.id}-${Math.floor(count / 10)}`;
        if (shouldAlert(key)) {
          alerts.push({
            id: makeId(),
            type: 'flight',
            message: `[AI] ${count} aircraft in GPS-denied zone: ${zone.name}. Spoofing/jamming risk.`,
            timestamp: new Date().toISOString(),
            severity: count > 20 ? 'critical' : 'high',
          });
        }
      }
    }

    // ─── 2. Ships inside war zones / conflict areas ────────────
    const warZones = ZONES.filter((z) => z.type === 'war-zone');
    for (const zone of warZones) {
      let count = 0;
      for (const s of ships) {
        if (!s.latitude || !s.longitude) continue;
        if (isInZone(s.latitude, s.longitude, zone)) count++;
      }
      if (count > 0) {
        const key = `war-ships-${zone.id}-${Math.floor(count / 5)}`;
        if (shouldAlert(key)) {
          alerts.push({
            id: makeId(),
            type: 'ship',
            message: `[AI] ${count} vessel${count > 1 ? 's' : ''} in conflict zone: ${zone.name}. High-risk maritime corridor.`,
            timestamp: new Date().toISOString(),
            severity: zone.severity === 'critical' ? 'critical' : 'high',
          });
        }
      }
    }

    // ─── 3. Military aircraft detection ───────────────────────
    const milFlights = flights.filter((f) => {
      return isMilitaryHex(f.icao24) || isMilitaryCallsign(f.callsign) || f.squawk === '7777';
    });

    if (milFlights.length > 0) {
      const key = `mil-count-${Math.floor(milFlights.length / 5)}`;
      if (shouldAlert(key)) {
        const byCountry = new Map<string, number>();
        for (const f of milFlights) {
          const c = f.country ?? 'UNK';
          byCountry.set(c, (byCountry.get(c) ?? 0) + 1);
        }
        const topCountries = [...byCountry.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([c, n]) => `${c}(${n})`)
          .join(', ');
        alerts.push({
          id: makeId(),
          type: 'flight',
          message: `[AI] ${milFlights.length} military aircraft tracked: ${topCountries}`,
          timestamp: new Date().toISOString(),
          severity: 'medium',
        });
      }
    }

    // ─── 4. High-speed ships in dangerous regions ──────────────
    const fastShipsRedSea = ships.filter((s) => {
      return s.latitude > 11 && s.latitude < 30 &&
             s.longitude > 32 && s.longitude < 45 &&
             s.sog > 18;
    });
    if (fastShipsRedSea.length > 0 && shouldAlert(`fast-redsea-${Math.floor(fastShipsRedSea.length / 3)}`)) {
      alerts.push({
        id: makeId(),
        type: 'ship',
        message: `[AI] ${fastShipsRedSea.length} vessel${fastShipsRedSea.length > 1 ? 's' : ''} at high speed in Red Sea/Houthi threat zone. Possible evasive routing.`,
        timestamp: new Date().toISOString(),
        severity: 'high',
      });
    }

    // ─── 5. Squawk 7777 (military intercept) ──────────────────
    const intercept = flights.filter((f) => f.squawk === '7777');
    if (intercept.length > 0 && shouldAlert(`intercept-${intercept[0]?.icao24}`)) {
      alerts.push({
        id: makeId(),
        type: 'flight',
        message: `[AI] SQUAWK 7777 detected: ${intercept[0].callsign || intercept[0].icao24} — military intercept transponder code active.`,
        timestamp: new Date().toISOString(),
        severity: 'critical',
      });
    }

    // ─── 6. Ships in sanctions zones ─────────────────────────
    const sanctionZones = ZONES.filter((z) => z.type === 'sanctions');
    for (const zone of sanctionZones) {
      const count = ships.filter((s) => s.latitude && s.longitude && isInZone(s.latitude, s.longitude, zone)).length;
      if (count > 5) {
        const key = `sanction-${zone.id}-${Math.floor(count / 10)}`;
        if (shouldAlert(key)) {
          alerts.push({
            id: makeId(),
            type: 'ship',
            message: `[AI] ${count} vessels in sanctioned zone: ${zone.name}. Potential sanctions evasion.`,
            timestamp: new Date().toISOString(),
            severity: 'medium',
          });
        }
      }
    }

    // ─── Emit all alerts ──────────────────────────────────────
    for (const alert of alerts) {
      onAlertRef.current(alert);
    }

    // Summary ping every cycle
    if (alerts.length === 0 && shouldAlert(`summary-${Math.floor(now / (5 * 60 * 1000))}`)) {
      onAlertRef.current({
        id: makeId(),
        type: 'system',
        message: `[AI] Situation normal — ${flights.length} aircraft, ${ships.length} vessels. No anomalies detected.`,
        timestamp: new Date().toISOString(),
        severity: 'low',
      });
    }
  }, [flights, ships]);

  useEffect(() => {
    if (!enabled) return;
    // Run immediately, then on interval
    const timeout = setTimeout(() => {
      analyze();
    }, 8000); // small delay after mount so data loads first

    const interval = setInterval(analyze, intervalMs);
    return () => {
      clearTimeout(timeout);
      clearInterval(interval);
    };
  }, [enabled, intervalMs, analyze]);
}
