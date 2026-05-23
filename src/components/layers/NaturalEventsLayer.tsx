/**
 * NaturalEventsLayer — NASA EONET open natural event monitoring.
 * Volcanoes, severe storms, floods, dust, landslides.
 */

import { useEffect, useRef } from 'react';
import {
  BillboardCollection,
  Cartesian3,
  NearFarScalar,
  DistanceDisplayCondition,
  HeightReference,
} from 'cesium';
import { useCesium } from 'resium';
import type { NaturalEvent } from '../../hooks/useSurveillance';

interface NaturalEventsLayerProps {
  events: NaturalEvent[];
  visible: boolean;
}

// Canvas-based icons per category — avoids SVG/emoji decode errors in Cesium
const CATEGORY_COLORS: Record<string, string> = {
  'Wildfires':         '#CC3300',
  'Volcanoes':         '#8B0000',
  'Severe Storms':     '#1a3a6e',
  'Floods':            '#0055AA',
  'Earthquakes':       '#555555',
  'Landslides':        '#5C4033',
  'Sea and Lake Ice':  '#88CCFF',
  'Drought':           '#CC8800',
  'Dust and Haze':    '#AA9977',
  'Manmade':           '#FF6600',
};

const CATEGORY_LETTERS: Record<string, string> = {
  'Wildfires':         'F',
  'Volcanoes':         'V',
  'Severe Storms':     'S',
  'Floods':            'W',
  'Earthquakes':       'E',
  'Landslides':        'L',
  'Sea and Lake Ice':  'I',
  'Drought':           'D',
  'Dust and Haze':     'H',
  'Manmade':           'M',
};

const DEFAULT_COLOR = '#666666';
const DEFAULT_LETTER = '!';

const iconCanvasCache = new Map<string, HTMLCanvasElement>();

function getCategoryIcon(category: string): HTMLCanvasElement {
  const key = category || '__default__';
  if (iconCanvasCache.has(key)) return iconCanvasCache.get(key)!;

  const color = CATEGORY_COLORS[category] || DEFAULT_COLOR;
  const letter = CATEGORY_LETTERS[category] || DEFAULT_LETTER;
  const size = 28;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  ctx.beginPath();
  ctx.arc(14, 14, 12, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.9;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'white';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = 'white';
  ctx.font = 'bold 13px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(letter, 14, 15);

  iconCanvasCache.set(key, canvas);
  return canvas;
}

export default function NaturalEventsLayer({ events, visible }: NaturalEventsLayerProps) {
  const { viewer } = useCesium();
  const billboardsRef = useRef<BillboardCollection | null>(null);

  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;
    const scene = viewer.scene;

    if (!billboardsRef.current || billboardsRef.current.isDestroyed()) {
      billboardsRef.current = new BillboardCollection({ scene });
      scene.primitives.add(billboardsRef.current);
    }

    return () => {
      if (billboardsRef.current && !billboardsRef.current.isDestroyed()) {
        scene.primitives.remove(billboardsRef.current);
        billboardsRef.current = null;
      }
    };
  }, [viewer]);

  useEffect(() => {
    const bb = billboardsRef.current;
    if (!bb || bb.isDestroyed()) return;

    bb.removeAll();
    if (!visible || events.length === 0) return;

    for (const ev of events) {
      if (!ev.coordinates) continue;
      const [lon, lat] = ev.coordinates;
      if (isNaN(lon) || isNaN(lat)) continue;

      bb.add({
        position: Cartesian3.fromDegrees(lon, lat, 0),
        image: getCategoryIcon(ev.category),
        width: 24,
        height: 24,
        scaleByDistance: new NearFarScalar(500_000, 1.4, 10_000_000, 0.6),
        distanceDisplayCondition: new DistanceDisplayCondition(0, 15_000_000),
        heightReference: HeightReference.CLAMP_TO_GROUND,
        id: { type: 'natural-event', ...ev },
      });
    }
  }, [events, visible]);

  return null;
}
