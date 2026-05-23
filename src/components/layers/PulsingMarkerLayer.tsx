import { useEffect, useRef } from 'react';
import { useCesium } from 'resium';
import * as Cesium from 'cesium';

export interface PulsingMarker {
  lat: number;
  lon: number;
  label?: string;
}

interface PulsingMarkerLayerProps {
  marker: PulsingMarker | null;
}

export default function PulsingMarkerLayer({ marker }: PulsingMarkerLayerProps) {
  const { viewer } = useCesium();
  const entityRef = useRef<Cesium.Entity | null>(null);
  const ringRef = useRef<Cesium.Entity | null>(null);
  const animRef = useRef<number>(0);

  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;

    // Cleanup previous
    if (entityRef.current) { viewer.entities.remove(entityRef.current); entityRef.current = null; }
    if (ringRef.current) { viewer.entities.remove(ringRef.current); ringRef.current = null; }
    cancelAnimationFrame(animRef.current);

    if (!marker) return;

    const pos = Cesium.Cartesian3.fromDegrees(marker.lon, marker.lat, 100);
    const startTime = Date.now();

    // Center dot
    entityRef.current = viewer.entities.add({
      position: pos,
      point: {
        pixelSize: 8,
        color: Cesium.Color.RED,
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 1.5,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
      label: marker.label ? {
        text: marker.label,
        font: '9px monospace',
        fillColor: Cesium.Color.fromCssColorString('#ef4444'),
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 2,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        pixelOffset: new Cesium.Cartesian2(0, -12),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      } : undefined,
    });

    // Pulsing ring via CallbackProperty on radius + alpha
    const radiusProp = new Cesium.CallbackProperty(() => {
      const t = ((Date.now() - startTime) % 2000) / 2000;
      return 5000 + t * 80_000;
    }, false);

    const colorProp = new Cesium.CallbackProperty(() => {
      const t = ((Date.now() - startTime) % 2000) / 2000;
      return Cesium.Color.RED.withAlpha(0.7 * (1 - t));
    }, false);

    ringRef.current = viewer.entities.add({
      position: pos,
      ellipse: {
        semiMajorAxis: radiusProp as any,
        semiMinorAxis: radiusProp as any,
        material: new Cesium.ColorMaterialProperty(colorProp as any),
        height: 0,
        outline: false,
      },
    });

    return () => {
      if (entityRef.current && !viewer.isDestroyed()) {
        viewer.entities.remove(entityRef.current);
        entityRef.current = null;
      }
      if (ringRef.current && !viewer.isDestroyed()) {
        viewer.entities.remove(ringRef.current);
        ringRef.current = null;
      }
    };
  }, [viewer, marker]);

  return null;
}
