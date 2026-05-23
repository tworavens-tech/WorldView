/**
 * SatelliteLayer — Imperative BillboardCollection + LabelCollection rendering.
 *
 * Uses the same pattern as FlightLayer to survive viewer re-mounts when
 * GlobeViewer switches between OSM and Google 3D tiles.
 */
import { useEffect, useRef } from 'react';
import { useCesium } from 'resium';
import {
  Cartesian3,
  Color,
  NearFarScalar,
  DistanceDisplayCondition,
  BillboardCollection,
  LabelCollection,
  BlendOption,
  VerticalOrigin,
  HorizontalOrigin,
  Cartesian2 as CesiumCartesian2,
  LabelStyle,
  Ellipsoid,
  Math as CesiumMath,
} from 'cesium';
import * as Cesium from 'cesium';
import { propagate, eciToGeodetic, gstime, degreesLat, degreesLong } from 'satellite.js';
import type { SatellitePosition } from '../../hooks/useSatellites';

// EllipsoidalOccluder exists at runtime but is missing from Cesium's TS declarations
const EllipsoidalOccluder = (Cesium as any).EllipsoidalOccluder as new (
  ellipsoid: typeof Ellipsoid.WGS84,
  cameraPosition: Cartesian3,
) => { isPointVisible(point: Cartesian3): boolean };

/** Satellite category type for filtering */
export type SatelliteCategory = 'iss' | 'other';

// Stable colour constants
const SAT_COLOR_ISS = Color.fromCssColorString('#00D4FF');
const SAT_COLOR_DEFAULT = Color.fromCssColorString('#39FF14');

const LABEL_OFFSET = new CesiumCartesian2(8, -4);

/* ─── satellite icon canvas ──────────────────────────────────────── */

/** Create a white satellite silhouette on transparent canvas (32x32).
 *  Drawn pointing UP (direction of travel). Billboard.rotation rotates it. */
function createSatelliteIcon(): HTMLCanvasElement {
  const S = 32;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const c = canvas.getContext('2d')!;
  const cx = S / 2;
  const cy = S / 2;

  c.fillStyle = '#FFFFFF';
  c.strokeStyle = '#FFFFFF';
  c.lineWidth = 1.2;

  // Central body (diamond)
  c.beginPath();
  c.moveTo(cx, cy - 5);
  c.lineTo(cx + 4, cy);
  c.lineTo(cx, cy + 5);
  c.lineTo(cx - 4, cy);
  c.closePath();
  c.fill();

  // Left solar panel
  c.fillRect(cx - 14, cy - 3, 9, 6);
  // Right solar panel
  c.fillRect(cx + 5, cy - 3, 9, 6);

  // Panel struts
  c.beginPath();
  c.moveTo(cx - 4, cy);
  c.lineTo(cx - 14, cy);
  c.moveTo(cx + 4, cy);
  c.lineTo(cx + 14, cy);
  c.stroke();

  // Panel grid lines
  c.lineWidth = 0.5;
  c.strokeStyle = 'rgba(0,0,0,0.3)';
  for (let i = 1; i < 3; i++) {
    c.beginPath();
    c.moveTo(cx - 14 + i * 3, cy - 3);
    c.lineTo(cx - 14 + i * 3, cy + 3);
    c.moveTo(cx + 5 + i * 3, cy - 3);
    c.lineTo(cx + 5 + i * 3, cy + 3);
    c.stroke();
  }

  // Direction indicator (small arrow tip above body)
  c.fillStyle = '#FFFFFF';
  c.beginPath();
  c.moveTo(cx, cy - 10);
  c.lineTo(cx + 2, cy - 7);
  c.lineTo(cx - 2, cy - 7);
  c.closePath();
  c.fill();

  return canvas;
}

/** Lazily-created singleton satellite icon canvas */
let _satIcon: HTMLCanvasElement | null = null;
function getSatelliteIcon(): HTMLCanvasElement {
  if (!_satIcon) _satIcon = createSatelliteIcon();
  return _satIcon;
}

/** Compute bearing in degrees from (lat1,lon1) to (lat2,lon2) */
function computeBearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const lat1Rad = lat1 * Math.PI / 180;
  const lat2Rad = lat2 * Math.PI / 180;
  const y = Math.sin(dLon) * Math.cos(lat2Rad);
  const x = Math.cos(lat1Rad) * Math.sin(lat2Rad) - Math.sin(lat1Rad) * Math.cos(lat2Rad) * Math.cos(dLon);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

interface SatelliteLayerProps {
  satellites: SatellitePosition[];
  visible: boolean;
  showPaths: boolean;
  categoryFilter: Record<SatelliteCategory, boolean>;
  isTracking?: boolean;
}

export default function SatelliteLayer({ satellites, visible, categoryFilter }: SatelliteLayerProps) {
  const { viewer } = useCesium();

  const billboardsRef = useRef<BillboardCollection | null>(null);
  const labelsRef = useRef<LabelCollection | null>(null);

  // Per-satellite mutable state for SGP4 propagation
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const satStateRef = useRef<Map<number, { position: Cartesian3; heading: number }>>(new Map());

  /* ── Effect 1: Create / destroy primitive collections (viewer lifecycle) ── */
  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;

    const billboards = new BillboardCollection({ scene: viewer.scene });
    const labels = new LabelCollection({ blendOption: BlendOption.TRANSLUCENT });

    viewer.scene.primitives.add(billboards);
    viewer.scene.primitives.add(labels);

    billboardsRef.current = billboards;
    labelsRef.current = labels;

    return () => {
      try {
        if (!viewer.isDestroyed()) {
          try { viewer.scene.primitives.remove(billboards); } catch { /* ok */ }
          try { viewer.scene.primitives.remove(labels); } catch { /* ok */ }
        }
      } catch { /* viewer may be destroyed during HMR */ }
      billboardsRef.current = null;
      labelsRef.current = null;
    };
  }, [viewer]);

  /* ── Effect 2: 2 Hz SGP4 propagation + billboard update ── */
  useEffect(() => {
    const update = () => {
      const billboards = billboardsRef.current;
      const labels = labelsRef.current;
      let viewerOk = false;
      try { viewerOk = !!viewer && !viewer.isDestroyed(); } catch { /* */ }
      if (!viewerOk || !billboards || !labels) return;
      try {
        if ((billboards as any).isDestroyed?.() || (labels as any).isDestroyed?.()) return;
      } catch { return; }

      billboards.removeAll();
      labels.removeAll();

      if (!visible || satellites.length === 0) return;

      const now = new Date();
      const gmst = gstime(now);
      const occluder = new EllipsoidalOccluder(Ellipsoid.WGS84, viewer!.camera.positionWC);

      for (const sat of satellites) {
        const isISS = sat.name.includes('ISS') || sat.noradId === 25544;
        const category: SatelliteCategory = isISS ? 'iss' : 'other';
        if (!categoryFilter[category]) continue;

        const color = isISS ? SAT_COLOR_ISS : SAT_COLOR_DEFAULT;
        const scale = isISS ? 0.6 : 0.35;

        // SGP4 propagation
        let position: Cartesian3;
        let heading = 0;
        try {
          const pv = propagate(sat.satrec, now);
          if (!pv || typeof pv.position === 'boolean' || !pv.position) {
            position = Cartesian3.fromDegrees(sat.longitude, sat.latitude, sat.altitude * 1000);
          } else {
            const geo = eciToGeodetic(pv.position, gmst);
            const lat = degreesLat(geo.latitude);
            const lon = degreesLong(geo.longitude);
            position = Cartesian3.fromDegrees(lon, lat, geo.height * 1000);

            // Heading from 10s future position
            const future = new Date(now.getTime() + 10_000);
            const futureGmst = gstime(future);
            const futurePV = propagate(sat.satrec, future);
            if (futurePV && typeof futurePV.position !== 'boolean' && futurePV.position) {
              const futureGeo = eciToGeodetic(futurePV.position, futureGmst);
              heading = computeBearing(lat, lon, degreesLat(futureGeo.latitude), degreesLong(futureGeo.longitude));
            }
          }
        } catch {
          position = Cartesian3.fromDegrees(sat.longitude, sat.latitude, sat.altitude * 1000);
        }

        satStateRef.current.set(sat.noradId, { position, heading });

        // Far-side occlusion
        if (!occluder.isPointVisible(position)) continue;

        billboards.add({
          position,
          image: getSatelliteIcon(),
          color,
          scale,
          rotation: -CesiumMath.toRadians(heading),
          alignedAxis: Cartesian3.UNIT_Z,
          horizontalOrigin: HorizontalOrigin.CENTER,
          verticalOrigin: VerticalOrigin.CENTER,
          scaleByDistance: new NearFarScalar(1e5, 1.5, 1e8, 0.5),
        });

        labels.add({
          position,
          text: sat.name,
          font: '9px monospace',
          fillColor: color.withAlpha(0.8),
          outlineColor: Color.BLACK,
          outlineWidth: 2,
          style: LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: VerticalOrigin.BOTTOM,
          pixelOffset: LABEL_OFFSET,
          distanceDisplayCondition: new DistanceDisplayCondition(0, 2_000_000),
        });
      }
    };

    update(); // immediate first run
    const handle = setInterval(update, 5000); // every 5s — satellites move slowly
    return () => clearInterval(handle);
  }, [viewer, satellites, visible, categoryFilter]);

  /* ── Effect 3: Visibility toggling ── */
  useEffect(() => {
    const billboards = billboardsRef.current;
    const labels = labelsRef.current;
    if (!billboards || !labels) return;
    try {
      billboards.show = visible;
      labels.show = visible;
    } catch { /* collections may be destroyed */ }
  }, [visible]);

  return null;
}
