import { useEffect, useRef, useCallback } from 'react';
import { useCesium } from 'resium';
import * as Cesium from 'cesium';
import { MILITARY_BASES } from '../../data/militaryBases';
import type { MilitaryBase, Alliance, BaseType } from '../../data/militaryBases';

interface MilitaryBasesLayerProps {
  visible: boolean;
  onSelect?: (base: MilitaryBase) => void;
}

const ALLIANCE_COLOR: Record<Alliance, string> = {
  NATO:  '#22d3ee',  // cyan
  USA:   '#60a5fa',  // blue
  RUS:   '#ef4444',  // red
  CHN:   '#f59e0b',  // amber/gold
  UK:    '#a78bfa',  // purple
  FRA:   '#34d399',  // teal
  OTHER: '#9ca3af',  // gray
};

const TYPE_ICON: Record<BaseType, string> = {
  airbase:   '✈',
  naval:     '⚓',
  army:      '⚔',
  missile:   '🚀',
  nuclear:   '☢',
  command:   '📡',
  logistics: '📦',
};

function createBaseIcon(alliance: Alliance, type: BaseType): HTMLCanvasElement {
  const S = 28;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const c = canvas.getContext('2d')!;
  const color = ALLIANCE_COLOR[alliance];

  // Diamond shape
  c.beginPath();
  c.moveTo(S / 2, 2);
  c.lineTo(S - 2, S / 2);
  c.lineTo(S / 2, S - 2);
  c.lineTo(2, S / 2);
  c.closePath();

  // Nuclear gets different fill
  if (type === 'nuclear') {
    c.fillStyle = 'rgba(239,68,68,0.85)';
  } else {
    c.fillStyle = `${color}33`;
  }
  c.fill();
  c.strokeStyle = color;
  c.lineWidth = type === 'nuclear' ? 2.5 : 1.8;
  c.stroke();

  // Inner dot
  c.beginPath();
  c.arc(S / 2, S / 2, type === 'nuclear' ? 4 : 3, 0, Math.PI * 2);
  c.fillStyle = color;
  c.fill();

  return canvas;
}

const iconCache = new Map<string, string>();
function getIcon(alliance: Alliance, type: BaseType): string {
  const key = `${alliance}-${type}`;
  if (!iconCache.has(key)) {
    iconCache.set(key, createBaseIcon(alliance, type).toDataURL());
  }
  return iconCache.get(key)!;
}

export default function MilitaryBasesLayer({ visible, onSelect }: MilitaryBasesLayerProps) {
  const { viewer } = useCesium();
  const billboardsRef = useRef<Cesium.BillboardCollection | null>(null);
  const labelsRef = useRef<Cesium.LabelCollection | null>(null);
  const baseMapRef = useRef<Map<string, MilitaryBase>>(new Map());

  const rebuild = useCallback(() => {
    if (!viewer || viewer.isDestroyed()) return;

    if (!billboardsRef.current || billboardsRef.current.isDestroyed()) {
      billboardsRef.current = viewer.scene.primitives.add(new Cesium.BillboardCollection({ scene: viewer.scene }));
    }
    if (!labelsRef.current || labelsRef.current.isDestroyed()) {
      labelsRef.current = viewer.scene.primitives.add(new Cesium.LabelCollection());
    }

    if (!billboardsRef.current || !labelsRef.current) return;
    billboardsRef.current.removeAll();
    labelsRef.current.removeAll();
    baseMapRef.current.clear();

    if (!visible) return;

    for (const base of MILITARY_BASES) {
      const pos = Cesium.Cartesian3.fromDegrees(base.lon, base.lat, 0);
      const color = Cesium.Color.fromCssColorString(ALLIANCE_COLOR[base.alliance]);

      billboardsRef.current!.add({
        id: `milbase:${base.id}`,
        position: pos,
        image: getIcon(base.alliance, base.type),
        width: base.type === 'nuclear' ? 26 : 22,
        height: base.type === 'nuclear' ? 26 : 22,
        verticalOrigin: Cesium.VerticalOrigin.CENTER,
        horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
        scaleByDistance: new Cesium.NearFarScalar(1e4, 1.8, 1.5e7, 0.5),
        translucencyByDistance: new Cesium.NearFarScalar(5e5, 1.0, 2e7, 0.0),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });

      labelsRef.current!.add({
        id: `milbase-label:${base.id}`,
        position: pos,
        text: `${TYPE_ICON[base.type]} ${base.name}`,
        font: '8px monospace',
        fillColor: color,
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 2,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: Cesium.VerticalOrigin.TOP,
        pixelOffset: new Cesium.Cartesian2(0, 12),
        scaleByDistance: new Cesium.NearFarScalar(5e4, 1, 5e6, 0),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });

      baseMapRef.current.set(`milbase:${base.id}`, base);
    }
  }, [viewer, visible]);

  useEffect(() => { rebuild(); }, [rebuild]);

  useEffect(() => {
    if (!viewer || viewer.isDestroyed() || !onSelect) return;
    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    handler.setInputAction((e: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
      const picked = viewer.scene.pick(e.position);
      if (picked?.id && typeof picked.id === 'string' && picked.id.startsWith('milbase:')) {
        const base = baseMapRef.current.get(picked.id);
        if (base) onSelect(base);
      }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    return () => handler.destroy();
  }, [viewer, onSelect]);

  useEffect(() => {
    return () => {
      if (billboardsRef.current && !billboardsRef.current.isDestroyed()) billboardsRef.current.removeAll();
      if (labelsRef.current && !labelsRef.current.isDestroyed()) labelsRef.current.removeAll();
    };
  }, []);

  return null;
}
