/**
 * ZonesLayer — GPS jamming zones, active conflicts, sanctions zones.
 * Uses only safe Cesium Entity API with static properties (no CallbackProperty
 * on materials to avoid materialProperty.getType runtime errors).
 * Pulsing effect achieved via preUpdate scene listener that updates entity properties.
 */

import { useEffect, useRef } from 'react';
import {
  Cartesian3,
  Color,
  Entity,
  PolygonHierarchy,
  ColorMaterialProperty,
  PolylineDashMaterialProperty,
  HeightReference,
  LabelStyle,
  HorizontalOrigin,
  VerticalOrigin,
  NearFarScalar,
  DistanceDisplayCondition,
  Cartesian2,
  EllipseGraphics,
  ConstantProperty,
  ConstantPositionProperty,
} from 'cesium';
import { useCesium } from 'resium';
import { ZONES, ZONE_COLORS, ZONE_SEVERITY_ALPHA } from '../../data/zones';
import type { ZoneType } from '../../data/zones';

interface ZonesLayerProps {
  visible: boolean;
  showGpsBlockade: boolean;
  showWarZones: boolean;
  showSanctions: boolean;
}

interface PulsingRing {
  ellipse: EllipseGraphics;
  baseRadius: number;
  speed: number;
  minAlpha: number;
  maxAlpha: number;
  colorHex: string;
  phase: number;
}

export default function ZonesLayer({ visible, showGpsBlockade, showWarZones, showSanctions }: ZonesLayerProps) {
  const { viewer } = useCesium();
  const entitiesRef = useRef<Entity[]>([]);
  const pulsingRingsRef = useRef<PulsingRing[]>([]);
  const preUpdateRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;

    const cleanup = () => {
      for (const e of entitiesRef.current) viewer.entities.remove(e);
      entitiesRef.current = [];
      pulsingRingsRef.current = [];
      if (preUpdateRef.current) {
        viewer.scene.preUpdate.removeEventListener(preUpdateRef.current);
        preUpdateRef.current = null;
      }
    };

    cleanup();
    if (!visible) return;

    const activeTypes = new Set<ZoneType>();
    if (showGpsBlockade) activeTypes.add('gps-blockade');
    if (showWarZones) activeTypes.add('war-zone');
    if (showSanctions) activeTypes.add('sanctions');

    const visibleZones = ZONES.filter((z) => activeTypes.has(z.type));
    if (visibleZones.length === 0) return;

    const addEntity = (e: Entity) => {
      viewer.entities.add(e);
      entitiesRef.current.push(e);
    };

    for (const zone of visibleZones) {
      const colors = ZONE_COLORS[zone.type];
      const alpha = ZONE_SEVERITY_ALPHA[zone.severity];
      const fillColor = Color.fromCssColorString(colors.fill);
      const outlineColor = Color.fromCssColorString(colors.outline);

      // ─── GPS Blockade: pulsing rings ──────────────────────
      if (zone.geometry.kind === 'circle') {
        const { lon, lat, radiusMeters } = zone.geometry;
        const center = Cartesian3.fromDegrees(lon, lat);

        // Inner solid fill
        addEntity(new Entity({
          position: new ConstantPositionProperty(center),
          ellipse: {
            semiMajorAxis: radiusMeters * 0.80,
            semiMinorAxis: radiusMeters * 0.80,
            material: new ColorMaterialProperty(fillColor.withAlpha(alpha * 0.8)),
            heightReference: HeightReference.CLAMP_TO_GROUND,
          },
        }));

        // Outer ring 1 — will be pulsed via preUpdate
        const ring1ellipse = new EllipseGraphics({
          semiMajorAxis: new ConstantProperty(radiusMeters),
          semiMinorAxis: new ConstantProperty(radiusMeters),
          material: new ColorMaterialProperty(fillColor.withAlpha(0.18)),
          outline: true,
          outlineColor: new ConstantProperty(outlineColor.withAlpha(0.7)),
          outlineWidth: new ConstantProperty(2),
          heightReference: new ConstantProperty(HeightReference.CLAMP_TO_GROUND),
        });
        const ring1 = new Entity({ position: new ConstantPositionProperty(center), ellipse: ring1ellipse });
        addEntity(ring1);
        pulsingRingsRef.current.push({
          ellipse: ring1ellipse,
          baseRadius: radiusMeters,
          speed: 1.2,
          minAlpha: 0.12,
          maxAlpha: 0.28,
          colorHex: colors.fill,
          phase: 0,
        });

        // Outer ring 2 — halo, slower pulse
        const ring2ellipse = new EllipseGraphics({
          semiMajorAxis: new ConstantProperty(radiusMeters * 1.18),
          semiMinorAxis: new ConstantProperty(radiusMeters * 1.18),
          material: new ColorMaterialProperty(fillColor.withAlpha(0.07)),
          outline: true,
          outlineColor: new ConstantProperty(outlineColor.withAlpha(0.3)),
          outlineWidth: new ConstantProperty(1),
          heightReference: new ConstantProperty(HeightReference.CLAMP_TO_GROUND),
        });
        const ring2 = new Entity({ position: new ConstantPositionProperty(center), ellipse: ring2ellipse });
        addEntity(ring2);
        pulsingRingsRef.current.push({
          ellipse: ring2ellipse,
          baseRadius: radiusMeters * 1.18,
          speed: 0.7,
          minAlpha: 0.03,
          maxAlpha: 0.12,
          colorHex: colors.fill,
          phase: Math.PI / 2,
        });

        // Label
        addEntity(new Entity({
          name: `zone:${zone.id}`,
          position: new ConstantPositionProperty(Cartesian3.fromDegrees(lon, lat)),
          label: buildLabel(zone.name, zone.type),
        }));

      // ─── War zones & Sanctions: polygon borders ────────────
      } else {
        const coords = zone.geometry.coords;
        const positions: Cartesian3[] = [];
        for (let i = 0; i < coords.length; i += 2) {
          positions.push(Cartesian3.fromDegrees(coords[i], coords[i + 1]));
        }

        // Polygon fill
        addEntity(new Entity({
          polygon: {
            hierarchy: new PolygonHierarchy(positions),
            material: new ColorMaterialProperty(fillColor.withAlpha(alpha * 0.55)),
            perPositionHeight: false,
            height: 0,
          },
        }));

        // Dashed border polyline (clamped to ground)
        addEntity(new Entity({
          polyline: {
            positions: [...positions, positions[0]],
            width: zone.severity === 'critical' ? 2.5 : zone.severity === 'high' ? 2 : 1.5,
            material: new PolylineDashMaterialProperty({
              color: outlineColor.withAlpha(0.85),
              gapColor: Color.TRANSPARENT,
              dashLength: zone.type === 'sanctions' ? 20 : 10,
              dashPattern: zone.type === 'sanctions' ? 0xFF00 : 0xFFF0,
            }),
            clampToGround: true,
          },
        }));

        // Centroid label
        let sumLon = 0, sumLat = 0, count = 0;
        for (let i = 0; i < coords.length; i += 2) { sumLon += coords[i]; sumLat += coords[i + 1]; count++; }
        addEntity(new Entity({
          name: `zone:${zone.id}`,
          position: new ConstantPositionProperty(Cartesian3.fromDegrees(sumLon / count, sumLat / count)),
          label: buildLabel(zone.name, zone.type),
        }));
      }
    }

    // ─── preUpdate: animate GPS ring alpha ─────────────────
    if (pulsingRingsRef.current.length > 0) {
      const rings = pulsingRingsRef.current;
      const onPreUpdate = () => {
        const t = Date.now() / 1000;
        for (const ring of rings) {
          const a = ring.minAlpha + (ring.maxAlpha - ring.minAlpha) * (0.5 + 0.5 * Math.sin(t * ring.speed + ring.phase));
          const col = Color.fromCssColorString(ring.colorHex).withAlpha(a);
          ((ring.ellipse.material as ColorMaterialProperty).color as any)?.setValue(col);
          const outA = a * 2.2;
          const outCol = Color.fromCssColorString(ring.colorHex).withAlpha(Math.min(outA, 0.9));
          (ring.ellipse.outlineColor as ConstantProperty).setValue(outCol);
        }
      };
      viewer.scene.preUpdate.addEventListener(onPreUpdate);
      preUpdateRef.current = onPreUpdate;
    }

    return cleanup;
  }, [viewer, visible, showGpsBlockade, showWarZones, showSanctions]);

  return null;
}

function buildLabel(name: string, type: ZoneType) {
  const badge =
    type === 'gps-blockade' ? '⚡ GPS DENIED'
    : type === 'war-zone'   ? '⚔ CONFLICT'
    : '⊘ SANCTIONED';

  // Strip long suffixes for display brevity
  const shortName = name.replace(' — Active Conflict Zone', '').replace(' — Armed Conflict', '').replace(' — Houthi Maritime Threat Zone', '');

  return {
    text: `${badge}\n${shortName}`,
    font: 'bold 11px monospace',
    style: LabelStyle.FILL_AND_OUTLINE,
    fillColor: Color.WHITE,
    outlineColor: Color.fromBytes(0, 0, 0, 255),
    outlineWidth: 3,
    horizontalOrigin: HorizontalOrigin.CENTER,
    verticalOrigin: VerticalOrigin.CENTER,
    pixelOffset: new Cartesian2(0, 0),
    scaleByDistance: new NearFarScalar(800_000, 1.0, 7_000_000, 0.4),
    distanceDisplayCondition: new DistanceDisplayCondition(0, 5_500_000),
    disableDepthTestDistance: Number.POSITIVE_INFINITY,
    eyeOffset: new Cartesian3(0, 0, -10_000),
    backgroundColor: Color.fromBytes(6, 8, 18, 220),
    showBackground: true,
    backgroundPadding: new Cartesian2(8, 5),
  };
}

