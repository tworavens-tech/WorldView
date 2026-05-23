import { useEffect, useRef, useState, useCallback } from 'react';
import { useCesium } from 'resium';
import {
  PointPrimitiveCollection,
  Cartesian3,
  Color,
  NearFarScalar,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
} from 'cesium';
import type { RoadSegment, CongestionStep } from '../../hooks/useTraffic';

interface TrafficLayerProps {
  roads: RoadSegment[];
  congestion: CongestionStep[];
  visible: boolean;
}

interface Particle {
  t: number;
  speed: number;
  roadIndex: number;
  pointIndex: number;
  roadName: string;
  model: string;
  plate: string;
}

interface FeedPopup {
  x: number;
  y: number;
  id: string;
  speed: number;
  roadName: string;
  model: string;
  plate: string;
}

const DOT_COLOR = Color.fromCssColorString('#FFE0A0').withAlpha(0.92);
const DOT_COLOR_BRIGHT = Color.fromCssColorString('#FFF0C8').withAlpha(0.95);

const BASE_DENSITY: Record<string, number> = {
  motorway: 7,
  trunk: 5,
  primary: 3.5,
  secondary: 2,
  tertiary: 1.2,
  residential: 0.6,
};

const BASE_SPEED: Record<string, number> = {
  motorway: 33,
  trunk: 27,
  primary: 14,
  secondary: 8,
  tertiary: 5,
  residential: 5,
};

const CONGESTION_DENSITY_MULT: Record<string, number> = {
  heavy: 3.5,
  moderate: 2.2,
  light: 1.4,
  free: 0.8,
};

const CONGESTION_SPEED_MULT: Record<string, number> = {
  heavy: 0.12,
  moderate: 0.35,
  light: 0.7,
  free: 1.0,
};

const MAX_PARTICLES = 14000;
const DOT_SIZE = 3.2;
const DOT_SIZE_MAJOR = 4;

const VEHICLE_MODELS = [
  'BMW 3 Series', 'Mercedes C-Class', 'Audi A4', 'VW Golf', 'Toyota Camry',
  'Ford F-150', 'Honda Civic', 'Tesla Model 3', 'Chevrolet Silverado',
  'Nissan Altima', 'Hyundai Elantra', 'Kia Sportage', 'Mazda CX-5',
  'Subaru Outback', 'Volvo XC60', 'Porsche 911', 'Lexus RX', 'Jeep Wrangler',
  'RAM 1500', 'GMC Sierra', 'Toyota RAV4', 'Honda CR-V', 'Ford Explorer',
  'Chevrolet Equinox', 'Nissan Rogue', 'BMW X5', 'Mercedes GLE',
  'Audi Q5', 'VW Tiguan', 'Tesla Model Y', 'Hyundai Tucson', 'Kia Sorento',
];

function randomLicensePlate(): string {
  const letters = () => Array.from({ length: 2 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('');
  const numbers = () => Math.floor(1000 + Math.random() * 9000).toString();
  const formats = [
    () => `${letters()}-${numbers()}`,       // DE style
    () => `${letters()} ${numbers()}`,         // FR style
    () => `${letters().slice(0, 3)} ${numbers()}`, // US style
    () => `${letters()}-${letters()}-${numbers().slice(0, 3)}`, // UK style
  ];
  return formats[Math.floor(Math.random() * formats.length)]();
}

/** Pre-computed road geometry cache: cumulated segment lengths per road */
const roadGeometryCache = new WeakMap<RoadSegment, { cumLengths: number[]; totalLen: number }>();

function getRoadCache(road: RoadSegment) {
  let cache = roadGeometryCache.get(road);
  if (!cache) {
    const cumLengths: number[] = [0];
    const geom = road.geometry;
    for (let i = 0; i < geom.length - 1; i++) {
      const segLen = haversine(geom[i].lat, geom[i].lon, geom[i + 1].lat, geom[i + 1].lon);
      cumLengths.push(cumLengths[cumLengths.length - 1] + segLen);
    }
    const totalLen = cumLengths[cumLengths.length - 1] || 1;
    cache = { cumLengths, totalLen };
    roadGeometryCache.set(road, cache);
  }
  return cache;
}

function positionAtT(road: RoadSegment, t: number, out: Cartesian3): Cartesian3 {
  const cache = getRoadCache(road);
  const targetDist = Math.max(0, Math.min(1, t)) * cache.totalLen;

  // Binary search for the right segment
  const cum = cache.cumLengths;
  let lo = 0, hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < targetDist) lo = mid + 1;
    else hi = mid;
  }
  const idx = Math.max(0, lo - 1);
  const segStart = cum[idx];
  const segEnd = cum[idx + 1] ?? cache.totalLen;
  const segLen = segEnd - segStart;
  const frac = segLen > 0 ? (targetDist - segStart) / segLen : 0;

  const g1 = road.geometry[idx];
  const g2 = road.geometry[idx + 1] ?? g1;
  const lat = g1.lat + (g2.lat - g1.lat) * frac;
  const lon = g1.lon + (g2.lon - g1.lon) * frac;
  return Cartesian3.fromDegrees(lon, lat, 0, undefined, out);
}

function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getCongestionForRoad(road: RoadSegment, congestion: CongestionStep[]): CongestionStep | null {
  if (congestion.length === 0) return null;
  const midLat = road.geometry.reduce((s, p) => s + p.lat, 0) / road.geometry.length;
  const midLon = road.geometry.reduce((s, p) => s + p.lon, 0) / road.geometry.length;
  let best: CongestionStep | null = null;
  let bestDist = Infinity;
  for (const c of congestion) {
    const cLat = (c.start.lat + c.end.lat) / 2;
    const cLon = (c.start.lng + c.end.lng) / 2;
    const d = (midLat - cLat) ** 2 + (midLon - cLon) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return bestDist < 0.02 ? best : null;
}

export default function TrafficLayer({
  roads,
  congestion,
  visible,
}: TrafficLayerProps) {
  const { viewer } = useCesium();
  const [feedPopup, setFeedPopup] = useState<FeedPopup | null>(null);

  const pointCollectionRef = useRef<PointPrimitiveCollection | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const roadsRef = useRef<RoadSegment[]>([]);
  const congestionRef = useRef<CongestionStep[]>([]);
  const preUpdateRef = useRef<(() => void) | null>(null);
  const lastTimeRef = useRef<number>(0);
  const clickHandlerRef = useRef<ScreenSpaceEventHandler | null>(null);
  const popupTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  roadsRef.current = roads;
  congestionRef.current = congestion;

  const handleDotClick = useCallback((x: number, y: number, particle: Particle) => {
    const id = `TF-${Math.floor(Math.random() * 9999).toString().padStart(4, '0')}-${Math.floor(Math.random() * 9999).toString().padStart(4, '0')}`;
    setFeedPopup({
      x, y, id,
      speed: Math.round(particle.speed * 3.6),
      roadName: particle.roadName || 'Unknown',
      model: particle.model,
      plate: particle.plate,
    });
    if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
    popupTimerRef.current = setTimeout(() => setFeedPopup(null), 3500);
  }, []);

  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;

    const points = new PointPrimitiveCollection();
    viewer.scene.primitives.add(points);
    pointCollectionRef.current = points;

    const handler = new ScreenSpaceEventHandler(viewer.scene.canvas);
    handler.setInputAction((movement: any) => {
      const picked = viewer.scene.pick(movement.position);
      if (picked?.primitive === points && picked.id !== undefined) {
        const particle = particlesRef.current[picked.id];
        if (particle) {
          handleDotClick(movement.position.x, movement.position.y, particle);
        }
      }
    }, ScreenSpaceEventType.LEFT_CLICK);
    clickHandlerRef.current = handler;

    return () => {
      try {
        if (!viewer.isDestroyed()) {
          if (preUpdateRef.current) {
            viewer.scene.preUpdate.removeEventListener(preUpdateRef.current);
            preUpdateRef.current = null;
          }
          try { viewer.scene.primitives.remove(points); } catch { /* ok */ }
          if (clickHandlerRef.current && !clickHandlerRef.current.isDestroyed()) {
            clickHandlerRef.current.destroy();
          }
        }
      } catch { /* HMR */ }
      pointCollectionRef.current = null;
      clickHandlerRef.current = null;
      particlesRef.current = [];
    };
  }, [viewer, handleDotClick]);

  useEffect(() => {
    const points = pointCollectionRef.current;
    if (!viewer || viewer.isDestroyed() || !points) return;

    if (preUpdateRef.current) {
      viewer.scene.preUpdate.removeEventListener(preUpdateRef.current);
      preUpdateRef.current = null;
    }

    points.removeAll();
    particlesRef.current = [];

    if (!visible || roads.length === 0) {
      points.show = false;
      return;
    }

    points.show = true;

    const hasCongestion = congestion.length > 0;

    const roadGroups = [
      ['motorway', 'trunk'],
      ['primary'],
      ['secondary'],
      ['tertiary'],
      ['residential'],
    ];

    let totalParticles = 0;
    const newParticles: Particle[] = [];

    for (const group of roadGroups) {
      if (totalParticles >= MAX_PARTICLES) break;

      const groupRoads = roads.filter((r) => group.includes(r.highway));
      const isMajor = group[0] === 'motorway' || group[0] === 'trunk';
      const dotSize = isMajor ? DOT_SIZE_MAJOR : DOT_SIZE;
      const dotColor = isMajor ? DOT_COLOR_BRIGHT : DOT_COLOR;

      for (const road of groupRoads) {
        if (totalParticles >= MAX_PARTICLES) break;
        if (road.geometry.length < 2) continue;

        const roadCongestion = hasCongestion ? getCongestionForRoad(road, congestion) : null;

        const baseDensity = BASE_DENSITY[road.highway] ?? 1;
        const densityMult = roadCongestion
          ? (CONGESTION_DENSITY_MULT[roadCongestion.level] ?? 1)
          : 1;

        const lengthKm = road.length_meters / 1000;
        const count = Math.max(1, Math.floor(lengthKm * baseDensity * densityMult));
        const capped = Math.min(count, MAX_PARTICLES - totalParticles);

        const baseSpeed = BASE_SPEED[road.highway] ?? 5;
        const speedMult = roadCongestion
          ? (CONGESTION_SPEED_MULT[roadCongestion.level] ?? 1)
          : 1;

        const roadIndex = roads.indexOf(road);

        for (let i = 0; i < capped; i++) {
          const t = (i / capped + Math.random() * 0.5 / capped) % 1;
          const speed = baseSpeed * speedMult * (0.85 + Math.random() * 0.3);
          const model = VEHICLE_MODELS[Math.floor(Math.random() * VEHICLE_MODELS.length)];
          const plate = randomLicensePlate();

          const initPos = positionAtT(road, t, new Cartesian3());

          const pointIndex = points.length;
          points.add({
            position: initPos,
            pixelSize: dotSize,
            color: dotColor,
            scaleByDistance: new NearFarScalar(5, 3.5, 500000, 0.2),
            translucencyByDistance: new NearFarScalar(5, 1, 800000, 0.08),
            id: pointIndex,
          });

          newParticles.push({
            t,
            speed,
            roadIndex,
            pointIndex,
            roadName: road.name || road.highway,
            model,
            plate,
          });
          totalParticles++;
        }
      }
    }

    particlesRef.current = newParticles;
    lastTimeRef.current = performance.now();

    if (newParticles.length > 0) {
      const onPreUpdate = () => {
        const now = performance.now();
        const dt = Math.min((now - lastTimeRef.current) / 1000, 0.1);
        lastTimeRef.current = now;

        const currentRoads = roadsRef.current;
        const currentParticles = particlesRef.current;
        const currentCongestion = congestionRef.current;
        const pts = pointCollectionRef.current;
        if (!pts || pts.isDestroyed()) return;

        const scratchPos = new Cartesian3();
        const hasLiveCongestion = currentCongestion.length > 0;

        for (let i = 0; i < currentParticles.length; i++) {
          const p = currentParticles[i];
          const road = currentRoads[p.roadIndex];
          if (!road || road.length_meters <= 0) continue;

          p.t += (p.speed * dt) / road.length_meters;
          if (p.t >= 1.0) p.t -= 1.0;

          const point = pts.get(p.pointIndex);
          if (point) {
            positionAtT(road, p.t, scratchPos);
            point.position = scratchPos;

            if (hasLiveCongestion) {
              const c = getCongestionForRoad(road, currentCongestion);
              if (c) {
                const targetSpeed = (BASE_SPEED[road.highway] ?? 5) *
                  (CONGESTION_SPEED_MULT[c.level] ?? 1) * 0.9;
                p.speed += (targetSpeed - p.speed) * 0.05;
              }
            }
          }
        }
      };

      preUpdateRef.current = onPreUpdate;
      viewer.scene.preUpdate.addEventListener(onPreUpdate);
    }

    return () => {
      if (preUpdateRef.current && !viewer.isDestroyed()) {
        viewer.scene.preUpdate.removeEventListener(preUpdateRef.current);
        preUpdateRef.current = null;
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer, roads, congestion, visible]);

  useEffect(() => {
    if (pointCollectionRef.current) {
      pointCollectionRef.current.show = visible;
    }
  }, [visible]);

  useEffect(() => {
    return () => {
      if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
    };
  }, []);

  if (!feedPopup) return null;

  return (
    <div
      style={{
        position: 'absolute',
        left: feedPopup.x + 12,
        top: feedPopup.y - 40,
        pointerEvents: 'none',
        zIndex: 9999,
        background: 'rgba(10,12,10,0.88)',
        border: '1px solid rgba(255,224,160,0.4)',
        borderRadius: 4,
        padding: '6px 10px',
        fontFamily: 'monospace',
        fontSize: 11,
        color: '#FFE0A0',
        whiteSpace: 'nowrap',
        boxShadow: '0 0 12px rgba(255,224,160,0.15)',
      }}
    >
      <div style={{ color: '#FFE0A0', fontWeight: 700, letterSpacing: 1, fontSize: 9, marginBottom: 2 }}>
        TACTICAL FEED
      </div>
      <div>
        <span style={{ color: 'rgba(255,224,160,0.5)' }}>ID</span> {feedPopup.id}
        {'  '}
        <span style={{ color: 'rgba(255,224,160,0.5)' }}>SPD</span> {feedPopup.speed} km/h
      </div>
      <div style={{ color: 'rgba(255,224,160,0.6)', fontSize: 10 }}>
        🚗 {feedPopup.model} · <span style={{ color: 'rgba(255,224,160,0.45)' }}>{feedPopup.plate}</span>
      </div>
      <div style={{ color: 'rgba(255,224,160,0.45)', fontSize: 9, marginTop: 1 }}>
        {feedPopup.roadName}
      </div>
    </div>
  );
}