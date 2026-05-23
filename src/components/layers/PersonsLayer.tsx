import { useEffect, useRef, useCallback } from 'react';
import { useCesium } from 'resium';
import * as Cesium from 'cesium';
import type { WantedPerson } from '../../hooks/usePersons';

interface PersonsLayerProps {
  persons: WantedPerson[];
  visible: boolean;
  onSelect?: (person: WantedPerson) => void;
}

function createPersonIcon(): HTMLCanvasElement {
  const S = 28;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const c = canvas.getContext('2d')!;
  // Outer ring
  c.beginPath();
  c.arc(S / 2, S / 2, 12, 0, Math.PI * 2);
  c.strokeStyle = 'rgba(220,38,38,0.9)';
  c.lineWidth = 2;
  c.stroke();
  // Inner fill
  c.beginPath();
  c.arc(S / 2, S / 2, 5, 0, Math.PI * 2);
  c.fillStyle = '#ef4444';
  c.fill();
  // Crosshair lines
  c.strokeStyle = 'rgba(220,38,38,0.85)';
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(S / 2, 0); c.lineTo(S / 2, S / 2 - 13);
  c.moveTo(S / 2, S / 2 + 13); c.lineTo(S / 2, S);
  c.moveTo(0, S / 2); c.lineTo(S / 2 - 13, S / 2);
  c.moveTo(S / 2 + 13, S / 2); c.lineTo(S, S / 2);
  c.stroke();
  return canvas;
}

let _personIconUrl: string | null = null;
function getPersonIconUrl(): string {
  if (!_personIconUrl) _personIconUrl = createPersonIcon().toDataURL();
  return _personIconUrl;
}

export default function PersonsLayer({ persons, visible, onSelect }: PersonsLayerProps) {
  const { viewer } = useCesium();
  const billboardsRef = useRef<Cesium.BillboardCollection | null>(null);
  const labelsRef = useRef<Cesium.LabelCollection | null>(null);
  const circlesPrimRef = useRef<Cesium.Primitive | null>(null);
  const personMapRef = useRef<Map<string, WantedPerson>>(new Map());

  const rebuild = useCallback(() => {
    if (!viewer || viewer.isDestroyed()) return;

    // Billboard collection
    if (!billboardsRef.current || billboardsRef.current.isDestroyed()) {
      billboardsRef.current = viewer.scene.primitives.add(new Cesium.BillboardCollection({ scene: viewer.scene }));
    }
    // Label collection
    if (!labelsRef.current || labelsRef.current.isDestroyed()) {
      labelsRef.current = viewer.scene.primitives.add(new Cesium.LabelCollection());
    }

    if (!billboardsRef.current || !labelsRef.current) return;
    billboardsRef.current.removeAll();
    labelsRef.current.removeAll();
    personMapRef.current.clear();

    // Remove old circle primitive
    if (circlesPrimRef.current && !circlesPrimRef.current.isDestroyed()) {
      viewer.scene.primitives.remove(circlesPrimRef.current);
      circlesPrimRef.current = null;
    }

    if (!visible || persons.length === 0) return;

    const iconUrl = getPersonIconUrl();

    // Build batched estimated-location circle outlines (one draw call for all)
    const instances: Cesium.GeometryInstance[] = [];

    for (const p of persons) {
      const pos = Cesium.Cartesian3.fromDegrees(p.longitude, p.latitude, 0);

      // Billboard
      billboardsRef.current!.add({
        id: `person:${p.id}`,
        position: pos,
        image: iconUrl,
        width: 22,
        height: 22,
        verticalOrigin: Cesium.VerticalOrigin.CENTER,
        horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
        scaleByDistance: new Cesium.NearFarScalar(1e5, 1.6, 2e7, 0.5),
        translucencyByDistance: new Cesium.NearFarScalar(5e5, 1.0, 3e7, 0.0),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
      personMapRef.current.set(`person:${p.id}`, p);

      // "EST. LOCATION" label
      labelsRef.current!.add({
        id: `person-label:${p.id}`,
        position: pos,
        text: 'EST. LOCATION',
        font: '8px monospace',
        fillColor: new Cesium.Color(1, 0.3, 0.3, 0.7),
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 2,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: Cesium.VerticalOrigin.TOP,
        pixelOffset: new Cesium.Cartesian2(0, 14),
        scaleByDistance: new Cesium.NearFarScalar(1e5, 1, 8e6, 0),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });

      // Estimated-location circle geometry instance (~400km radius)
      instances.push(
        new Cesium.GeometryInstance({
          id: `person-circle:${p.id}`,
          geometry: new Cesium.CircleOutlineGeometry({
            center: Cesium.Cartesian3.fromDegrees(p.longitude, p.latitude),
            radius: 400_000,
            granularity: 0.05,
          }),
          attributes: {
            color: Cesium.ColorGeometryInstanceAttribute.fromColor(
              new Cesium.Color(0.86, 0.15, 0.15, 0.25)
            ),
          },
        })
      );
    }

    // Single batched Primitive for all circles
    if (instances.length > 0) {
      circlesPrimRef.current = viewer.scene.primitives.add(
        new Cesium.Primitive({
          geometryInstances: instances,
          appearance: new Cesium.PerInstanceColorAppearance({
            flat: true,
            renderState: {
              lineWidth: Math.min(1.5, viewer.scene.maximumAliasedLineWidth),
            },
          }),
          asynchronous: false,
        })
      );
    }
  }, [viewer, persons, visible]);

  useEffect(() => {
    rebuild();
  }, [rebuild]);

  // Click handler
  useEffect(() => {
    if (!viewer || viewer.isDestroyed() || !onSelect) return;
    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    handler.setInputAction((e: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
      const picked = viewer.scene.pick(e.position);
      if (picked?.id && typeof picked.id === 'string' && picked.id.startsWith('person:')) {
        const person = personMapRef.current.get(picked.id);
        if (person) onSelect(person);
      }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    return () => handler.destroy();
  }, [viewer, onSelect]);

  useEffect(() => {
    return () => {
      if (billboardsRef.current && !billboardsRef.current.isDestroyed()) billboardsRef.current.removeAll();
      if (labelsRef.current && !labelsRef.current.isDestroyed()) labelsRef.current.removeAll();
      if (circlesPrimRef.current && !circlesPrimRef.current.isDestroyed()) {
        viewer?.scene.primitives.remove(circlesPrimRef.current);
      }
    };
  }, [viewer]);

  return null;
}
