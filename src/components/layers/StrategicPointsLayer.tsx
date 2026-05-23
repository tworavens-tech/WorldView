import { useEffect, useRef } from 'react';
import { useCesium } from 'resium';
import * as Cesium from 'cesium';
import { STRATEGIC_POINTS } from '../../data/strategicPoints';
import type { StrategicType } from '../../data/strategicPoints';

interface StrategicPointsLayerProps {
  visible: boolean;
}

const COLOR_BY_TYPE: Record<StrategicType, string> = {
  refinery: '#f97316',
  chokepoint: '#ef4444',
  energy: '#22c55e',
  port: '#60a5fa',
  'subsea-cable': '#a78bfa',
  nuclear: '#f43f5e',
};

export default function StrategicPointsLayer({ visible }: StrategicPointsLayerProps) {
  const { viewer } = useCesium();
  const collectionRef = useRef<Cesium.BillboardCollection | null>(null);

  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;
    if (!collectionRef.current || collectionRef.current.isDestroyed()) {
      collectionRef.current = viewer.scene.primitives.add(new Cesium.BillboardCollection({ scene: viewer.scene }));
    }
    const col = collectionRef.current;
    if (!col) return;
    col.removeAll();
    if (!visible) return;

    for (const p of STRATEGIC_POINTS) {
      const color = COLOR_BY_TYPE[p.type];
      const pin = new Cesium.PinBuilder().fromColor(Cesium.Color.fromCssColorString(color), 32).toDataURL();
      col.add({
        id: `strategic:${p.id}`,
        position: Cesium.Cartesian3.fromDegrees(p.lon, p.lat, 0),
        image: pin,
        width: 22,
        height: 22,
        scaleByDistance: new Cesium.NearFarScalar(1e4, 1.6, 2e7, 0.5),
        translucencyByDistance: new Cesium.NearFarScalar(3e5, 1.0, 2e7, 0.0),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
    }
  }, [viewer, visible]);

  return null;
}
