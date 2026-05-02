/**
 * ZonesLayer — renders GPS jamming zones, conflict areas, and sanctions zones.
 *
 * Visual design:
 *  - GPS zones: pulsing concentric ellipses (CallbackProperty) in hot pink/magenta
 *  - War zones: dark red polygon fill + bright red dashed polyline border
 *  - Sanctions: amber polygon fill + dashed amber polyline border
 */

import { useEffect, useRef } from 'react';
import {
  Cartesian3,
  Color,
  Entity,
  PolygonHierarchy,
  ColorMaterialProperty,
  PolylineDashMaterialProperty,
  CallbackProperty,
  HeightReference,
  LabelStyle,
  HorizontalOrigin,
  VerticalOrigin,
  NearFarScalar,
  DistanceDisplayCondition,
  Cartesian2,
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

export default function ZonesLayer({ visible, showGpsBlockade, showWarZones, showSanctions }: ZonesLayerProps) {
  const { viewer } = useCesium();
  const entitiesRef = useRef<Entity[]>([]);

  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;

    // Cleanup previous
    const cleanup = () => {
      for (const e of entitiesRef.current) {
        viewer.entities.remove(e);
      }
      entitiesRef.current = [];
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

      if (zone.geometry.kind === 'circle') {
        const { lon, lat, radiusMeters } = zone.geometry;
        const center = Cartesian3.fromDegrees(lon, lat);

        if (zone.type === 'gps-blockade') {
          // Pulsing outer ring
          const ringEntity = new Entity({
            position: center,
            ellipse: {
              semiMajorAxis: new CallbackProperty(() => {
                const t = Date.now() / 1200;
                return radiusMeters * (1.04 + 0.04 * Math.sin(t));
              }, false) as unknown as number,
              semiMinorAxis: new CallbackProperty(() => {
                const t = Date.now() / 1200;
                return radiusMeters * (1.04 + 0.04 * Math.sin(t));
              }, false) as unknown as number,
              material: new CallbackProperty(() => {
                const t = Date.now() / 900;
                return fillColor.withAlpha(0.12 + 0.10 * Math.abs(Math.sin(t)));
              }, false) as unknown as Color,
              outline: true,
              outlineColor: new CallbackProperty(() => {
                const t = Date.now() / 900;
                return outlineColor.withAlpha(0.55 + 0.35 * Math.abs(Math.sin(t)));
              }, false) as unknown as Color,
              outlineWidth: 2,
              heightReference: HeightReference.CLAMP_TO_GROUND,
            },
          });
          addEntity(ringEntity);

          // Solid inner fill circle
          const innerEntity = new Entity({
            position: center,
            ellipse: {
              semiMajorAxis: radiusMeters * 0.85,
              semiMinorAxis: radiusMeters * 0.85,
              material: new ColorMaterialProperty(fillColor.withAlpha(alpha * 0.7)),
              heightReference: HeightReference.CLAMP_TO_GROUND,
            },
          });
          addEntity(innerEntity);

          // Second pulsing ring (outer halo)
          const haloEntity = new Entity({
            position: center,
            ellipse: {
              semiMajorAxis: new CallbackProperty(() => {
                const t = Date.now() / 1600;
                return radiusMeters * (1.15 + 0.06 * Math.sin(t));
              }, false) as unknown as number,
              semiMinorAxis: new CallbackProperty(() => {
                const t = Date.now() / 1600;
                return radiusMeters * (1.15 + 0.06 * Math.sin(t));
              }, false) as unknown as number,
              material: new CallbackProperty(() => {
                const t = Date.now() / 1600;
                return fillColor.withAlpha(0.04 + 0.04 * Math.abs(Math.sin(t)));
              }, false) as unknown as Color,
              outline: true,
              outlineColor: new CallbackProperty(() => {
                const t = Date.now() / 1600;
                return outlineColor.withAlpha(0.18 + 0.12 * Math.abs(Math.sin(t)));
              }, false) as unknown as Color,
              outlineWidth: 1,
              heightReference: HeightReference.CLAMP_TO_GROUND,
            },
          });
          addEntity(haloEntity);
        } else {
          // Non-GPS circles (unlikely but handle gracefully)
          addEntity(new Entity({
            position: center,
            ellipse: {
              semiMajorAxis: radiusMeters,
              semiMinorAxis: radiusMeters,
              material: new ColorMaterialProperty(fillColor.withAlpha(alpha)),
              outline: true,
              outlineColor: outlineColor.withAlpha(0.8),
              outlineWidth: 2,
              heightReference: HeightReference.CLAMP_TO_GROUND,
            },
          }));
        }

        // Label
        addEntity(new Entity({
          position: Cartesian3.fromDegrees(lon, lat),
          label: buildLabel(zone.name, zone.type, outlineColor, fillColor),
        }));

      } else {
        // Polygon zone (war zone / sanctions)
        const coords = zone.geometry.coords;
        const positions: Cartesian3[] = [];
        for (let i = 0; i < coords.length; i += 2) {
          positions.push(Cartesian3.fromDegrees(coords[i], coords[i + 1]));
        }

        // Polygon fill — subtle
        const fillEntity = new Entity({
          polygon: {
            hierarchy: new PolygonHierarchy(positions),
            material: new ColorMaterialProperty(fillColor.withAlpha(alpha * 0.6)),
            heightReference: HeightReference.CLAMP_TO_GROUND,
            classificationType: undefined,
          },
        });
        addEntity(fillEntity);

        // Dashed border polyline
        const borderPositions = [...positions, positions[0]]; // close loop
        const borderEntity = new Entity({
          polyline: {
            positions: borderPositions,
            width: zone.severity === 'critical' ? 2.5 : zone.severity === 'high' ? 2 : 1.5,
            material: new PolylineDashMaterialProperty({
              color: outlineColor.withAlpha(0.9),
              dashLength: zone.type === 'sanctions' ? 20 : 12,
              dashPattern: zone.type === 'sanctions' ? 0xFF00 : 0xFFF0,
            }),
            clampToGround: true,
          },
        });
        addEntity(borderEntity);

        // Centroid label
        let sumLon = 0, sumLat = 0, count = 0;
        for (let i = 0; i < coords.length; i += 2) {
          sumLon += coords[i];
          sumLat += coords[i + 1];
          count++;
        }
        addEntity(new Entity({
          position: Cartesian3.fromDegrees(sumLon / count, sumLat / count),
          label: buildLabel(zone.name, zone.type, outlineColor, fillColor),
        }));
      }
    }

    return cleanup;
  }, [viewer, visible, showGpsBlockade, showWarZones, showSanctions]);

  return null;
}

function buildLabel(
  name: string,
  type: ZoneType,
  outlineColor: Color,
  fillColor: Color,
) {
  const badge =
    type === 'gps-blockade' ? '⚡ GPS DENIED'
    : type === 'war-zone' ? '⚔ CONFLICT ZONE'
    : '⊘ SANCTIONED';

  return {
    text: `${badge}\n${name}`,
    font: '11px monospace',
    style: LabelStyle.FILL_AND_OUTLINE,
    fillColor: outlineColor.withAlpha(1),
    outlineColor: Color.BLACK,
    outlineWidth: 3,
    horizontalOrigin: HorizontalOrigin.CENTER,
    verticalOrigin: VerticalOrigin.CENTER,
    pixelOffset: new Cartesian2(0, 0),
    scaleByDistance: new NearFarScalar(800_000, 1.0, 7_000_000, 0.4),
    distanceDisplayCondition: new DistanceDisplayCondition(0, 5_500_000),
    disableDepthTestDistance: Number.POSITIVE_INFINITY,
    eyeOffset: new Cartesian3(0, 0, -10_000),
    backgroundColor: fillColor.withAlpha(0.55),
    showBackground: true,
    backgroundPadding: new Cartesian2(6, 4),
  };
}
