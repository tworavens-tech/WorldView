/**
 * CarrierGroupLayer — Renders US Navy carrier strike groups on the globe.
 *
 * Architecture:
 * - Polls /api/intel/carrier-groups every 5 minutes
 * - BillboardCollection for carrier icons (SVG, rotated by heading)
 * - LabelCollection for name/theater/status labels
 * - GroundEllipseGeometry entities for ~200km patrol area circles
 */
import { useEffect, useRef, useState } from 'react';
import { useCesium } from 'resium';
import {
  BillboardCollection,
  LabelCollection,
  Cartesian3,
  Color,
  NearFarScalar,
  Math as CesiumMath,
  VerticalOrigin,
  HorizontalOrigin,
  LabelStyle,
  HeightReference,
  ClassificationType,
} from 'cesium';

interface CarrierGroup {
  id: string;
  name: string;
  shortName: string;
  lat: number;
  lon: number;
  heading: number;
  escorts: string[];
  theater: string;
  status: string;
  positionSource: string;
}

// Carrier SVG icon (top-down, 48x48px)
const CARRIER_SVG = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><ellipse cx="24" cy="24" rx="8" ry="20" fill="%23445566" stroke="%2300CCFF" stroke-width="1.5"/><rect x="16" y="6" width="16" height="36" rx="3" fill="%23556677" stroke="%2300CCFF" stroke-width="1"/><rect x="28" y="14" width="5" height="8" fill="%2300CCFF" opacity="0.8"/><line x1="17" y1="9" x2="17" y2="41" stroke="%2300FFFF" stroke-width="0.8" opacity="0.7"/><polygon points="24,3 18,8 30,8" fill="%2300CCFF" opacity="0.6"/></svg>`;

const DEPLOYED_COLOR = Color.fromCssColorString('#00CCFF');
const HOMEPORT_COLOR = Color.fromCssColorString('#445566');

function getStatusColor(status: string): Color {
  if (status === 'DEPLOYED' || status === 'FORWARD DEPLOYED') return DEPLOYED_COLOR;
  return HOMEPORT_COLOR;
}

export default function CarrierGroupLayer({ visible }: { visible: boolean }) {
  const { viewer } = useCesium();
  const [carriers, setCarriers] = useState<CarrierGroup[]>([]);

  const billboardCollRef = useRef<BillboardCollection | null>(null);
  const labelCollRef = useRef<LabelCollection | null>(null);
  const ellipseEntitiesRef = useRef<any[]>([]);

  // ── Poll /api/intel/carrier-groups every 5 minutes ──
  useEffect(() => {
    let cancelled = false;

    const poll = async () => {
      try {
        const r = await fetch('/api/intel/carrier-groups', {
          signal: AbortSignal.timeout(10000),
        });
        if (!r.ok || cancelled) return;
        const data = await r.json();
        if (!cancelled && Array.isArray(data.carriers)) {
          setCarriers(data.carriers);
        }
      } catch { /* network error — keep previous data */ }
    };

    poll();
    const interval = setInterval(poll, 5 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  // ── Create primitive collections ──
  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;

    const billboards = new BillboardCollection({ scene: viewer.scene });
    const labels = new LabelCollection({ scene: viewer.scene });

    viewer.scene.primitives.add(billboards);
    viewer.scene.primitives.add(labels);

    billboardCollRef.current = billboards;
    labelCollRef.current = labels;

    return () => {
      try {
        if (!viewer.isDestroyed()) {
          try { viewer.scene.primitives.remove(billboards); } catch { /* ok */ }
          try { viewer.scene.primitives.remove(labels); } catch { /* ok */ }
          // Remove ellipse entities
          ellipseEntitiesRef.current.forEach((e) => {
            try { viewer.entities.remove(e); } catch { /* ok */ }
          });
          ellipseEntitiesRef.current = [];
        }
      } catch { /* destroyed */ }
      billboardCollRef.current = null;
      labelCollRef.current = null;
    };
  }, [viewer]);

  // ── Render carriers when data changes ──
  useEffect(() => {
    const billboards = billboardCollRef.current;
    const labels = labelCollRef.current;
    if (!viewer || viewer.isDestroyed() || !billboards || !labels) return;

    // Clear existing
    billboards.removeAll();
    labels.removeAll();
    ellipseEntitiesRef.current.forEach((e) => {
      try { viewer.entities.remove(e); } catch { /* ok */ }
    });
    ellipseEntitiesRef.current = [];

    billboards.show = visible;
    labels.show = visible;

    if (!visible || carriers.length === 0) return;

    carriers.forEach((csg) => {
      const position = Cartesian3.fromDegrees(csg.lon, csg.lat, 0);
      const statusColor = getStatusColor(csg.status);
      const headingRad = CesiumMath.toRadians(csg.heading);

      // Billboard
      billboards.add({
        position,
        image: CARRIER_SVG,
        rotation: -headingRad,
        alignedAxis: Cartesian3.UNIT_Z,
        color: statusColor,
        scaleByDistance: new NearFarScalar(100_000, 2.0, 20_000_000, 0.4),
        verticalOrigin: VerticalOrigin.CENTER,
        horizontalOrigin: HorizontalOrigin.CENTER,
        heightReference: HeightReference.CLAMP_TO_GROUND,
      });

      // Label
      const labelText = `${csg.shortName}\n${csg.theater} · ${csg.status}`;
      labels.add({
        position,
        text: labelText,
        font: '10px monospace',
        fillColor: statusColor,
        outlineColor: Color.BLACK,
        outlineWidth: 2,
        style: LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: VerticalOrigin.TOP,
        horizontalOrigin: HorizontalOrigin.CENTER,
        pixelOffset: { x: 0, y: 30 } as any,
        scaleByDistance: new NearFarScalar(500_000, 1.0, 15_000_000, 0.0),
        heightReference: HeightReference.CLAMP_TO_GROUND,
      });

      // Battle group patrol area ~200km radius ellipse
      const alpha = csg.status === 'DEPLOYED' || csg.status === 'FORWARD DEPLOYED' ? 0.08 : 0.04;
      const ellipseEntity = viewer.entities.add({
        position,
        name: `carrier-area:${csg.id}`,
        ellipse: {
          semiMajorAxis: 200_000,
          semiMinorAxis: 200_000,
          material: statusColor.withAlpha(alpha),
          outline: true,
          outlineColor: statusColor.withAlpha(0.3),
          outlineWidth: 1,
          heightReference: HeightReference.CLAMP_TO_GROUND,
          classificationType: ClassificationType.TERRAIN,
        },
      });
      ellipseEntitiesRef.current.push(ellipseEntity);
    });
  }, [viewer, carriers, visible]);

  return null;
}
