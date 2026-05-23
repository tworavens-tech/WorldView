/**
 * ConflictEventsLayer — ACLED conflict events or ReliefWeb UN disasters.
 * Renders as colored point primitives scaled by fatality count.
 */

import { useEffect, useRef } from 'react';
import {
  PointPrimitiveCollection,
  Cartesian3,
  Color,
  NearFarScalar,
  DistanceDisplayCondition,
} from 'cesium';
import { useCesium } from 'resium';
import type { ConflictEvent } from '../../hooks/useSurveillance';

interface ConflictEventsLayerProps {
  events: ConflictEvent[];
  visible: boolean;
  source: 'acled' | 'reliefweb';
}

const TYPE_COLOR: Record<string, Color> = {
  'Battles':                Color.fromCssColorString('#FF2200'),
  'Explosions/Remote violence': Color.fromCssColorString('#FF6600'),
  'Violence against civilians': Color.fromCssColorString('#FF0055'),
  'Protests':               Color.fromCssColorString('#FFAA00'),
  'Riots':                  Color.fromCssColorString('#FF8800'),
  'Strategic developments': Color.fromCssColorString('#00AAFF'),
  'Disaster':               Color.fromCssColorString('#AA44FF'),
  'Flood':                  Color.fromCssColorString('#0088FF'),
  'Earthquake':             Color.fromCssColorString('#886600'),
};

const DEFAULT_COLOR = Color.fromCssColorString('#FF4400');

export default function ConflictEventsLayer({ events, visible, source }: ConflictEventsLayerProps) {
  const { viewer } = useCesium();
  const pointsRef = useRef<PointPrimitiveCollection | null>(null);

  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;
    const scene = viewer.scene;

    if (!pointsRef.current || pointsRef.current.isDestroyed()) {
      pointsRef.current = new PointPrimitiveCollection();
      scene.primitives.add(pointsRef.current);
    }

    return () => {
      if (pointsRef.current && !pointsRef.current.isDestroyed()) {
        scene.primitives.remove(pointsRef.current);
        pointsRef.current = null;
      }
    };
  }, [viewer]);

  useEffect(() => {
    const pts = pointsRef.current;
    if (!pts || pts.isDestroyed()) return;

    pts.removeAll();
    if (!visible || events.length === 0) return;

    for (const ev of events) {
      if (ev.latitude == null || ev.longitude == null) continue;
      if (isNaN(ev.latitude) || isNaN(ev.longitude)) continue;

      const color = TYPE_COLOR[ev.type || ''] || DEFAULT_COLOR;
      const fatalities = ev.fatalities ?? 0;
      // Scale pixel size by fatalities: 4px base, up to 14px for 50+ dead
      const size = Math.min(4 + Math.sqrt(fatalities) * 1.5, 14);

      pts.add({
        position: Cartesian3.fromDegrees(ev.longitude, ev.latitude, 0),
        color: color.withAlpha(source === 'acled' ? 0.9 : 0.7),
        pixelSize: size,
        scaleByDistance: new NearFarScalar(200_000, 2.0, 10_000_000, 0.6),
        distanceDisplayCondition: new DistanceDisplayCondition(0, 12_000_000),
        id: { type: 'conflict-event', source, ...ev },
      });
    }
  }, [events, visible, source]);

  return null;
}
