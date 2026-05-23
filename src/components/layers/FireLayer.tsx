/**
 * FireLayer — NASA FIRMS active fire / thermal anomaly detections.
 * MODIS + VIIRS satellite hotspots rendered as pulsing orange points.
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
import type { FireDetection } from '../../hooks/useSurveillance';

interface FireLayerProps {
  fires: FireDetection[];
  visible: boolean;
}

const CONF_COLOR: Record<string, Color> = {
  high:    Color.fromCssColorString('#FF2200'),
  nominal: Color.fromCssColorString('#FF6600'),
  low:     Color.fromCssColorString('#FF9900'),
};

export default function FireLayer({ fires, visible }: FireLayerProps) {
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
    if (!visible || fires.length === 0) return;

    // Cap at 5000 points for performance
    const subset = fires.length > 5000 ? fires.filter((_, i) => i % Math.ceil(fires.length / 5000) === 0) : fires;

    for (const f of subset) {
      const color = CONF_COLOR[f.confidence] || CONF_COLOR.nominal;
      pts.add({
        position: Cartesian3.fromDegrees(f.longitude, f.latitude, 0),
        color: color.withAlpha(0.85),
        pixelSize: f.confidence === 'high' ? 5 : 3,
        scaleByDistance: new NearFarScalar(500_000, 2.0, 8_000_000, 0.5),
        distanceDisplayCondition: new DistanceDisplayCondition(0, 10_000_000),
        id: { type: 'fire', ...f },
      });
    }
  }, [fires, visible]);

  return null;
}
