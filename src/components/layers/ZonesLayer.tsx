import { useEffect, useRef } from 'react';
import {
  Cartesian3,
  Color,
  PolygonGeometry,
  EllipseGeometry,
  GeometryInstance,
  Primitive,
  GroundPrimitive,
  PerInstanceColorAppearance,
  ColorGeometryInstanceAttribute,
  LabelCollection,
  LabelStyle,
  HorizontalOrigin,
  VerticalOrigin,
  NearFarScalar,
  DistanceDisplayCondition,
  PolygonHierarchy,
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
  const primitivesRef = useRef<(Primitive | GroundPrimitive)[]>([]);
  const labelsRef = useRef<LabelCollection | null>(null);

  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;
    const scene = viewer.scene;

    // Clean up
    const cleanup = () => {
      for (const p of primitivesRef.current) {
        if (!p.isDestroyed()) scene.primitives.remove(p);
      }
      primitivesRef.current = [];
      if (labelsRef.current && !labelsRef.current.isDestroyed()) {
        scene.primitives.remove(labelsRef.current);
        labelsRef.current = null;
      }
    };

    cleanup();

    if (!visible) return;

    // Type filter
    const activeTypes = new Set<ZoneType>();
    if (showGpsBlockade) activeTypes.add('gps-blockade');
    if (showWarZones) activeTypes.add('war-zone');
    if (showSanctions) activeTypes.add('sanctions');

    const visibleZones = ZONES.filter((z) => activeTypes.has(z.type));
    if (visibleZones.length === 0) return;

    // ─── Build geometry instances ──────────────────────────────
    const polygonInstances: GeometryInstance[] = [];
    const circleInstances: GeometryInstance[] = [];

    for (const zone of visibleZones) {
      const colors = ZONE_COLORS[zone.type];
      const alpha = ZONE_SEVERITY_ALPHA[zone.severity];
      const fillColor = Color.fromCssColorString(colors.fill).withAlpha(alpha);

      if (zone.geometry.kind === 'polygon') {
        const positions: Cartesian3[] = [];
        const coords = zone.geometry.coords;
        for (let i = 0; i < coords.length; i += 2) {
          positions.push(Cartesian3.fromDegrees(coords[i], coords[i + 1]));
        }

        polygonInstances.push(
          new GeometryInstance({
            id: zone.id,
            geometry: new PolygonGeometry({
              polygonHierarchy: new PolygonHierarchy(positions),
              height: 0,
            }),
            attributes: {
              color: ColorGeometryInstanceAttribute.fromColor(fillColor),
            },
          }),
        );
      } else {
        circleInstances.push(
          new GeometryInstance({
            id: zone.id,
            geometry: new EllipseGeometry({
              center: Cartesian3.fromDegrees(zone.geometry.lon, zone.geometry.lat),
              semiMajorAxis: zone.geometry.radiusMeters,
              semiMinorAxis: zone.geometry.radiusMeters,
              height: 0,
            }),
            attributes: {
              color: ColorGeometryInstanceAttribute.fromColor(fillColor),
            },
          }),
        );
      }
    }

    const appearance = new PerInstanceColorAppearance({
      flat: true,
      translucent: true,
    });

    if (polygonInstances.length > 0) {
      const prim = new GroundPrimitive({
        geometryInstances: polygonInstances,
        appearance,
        asynchronous: false,
      });
      scene.primitives.add(prim);
      primitivesRef.current.push(prim);
    }

    if (circleInstances.length > 0) {
      const prim = new GroundPrimitive({
        geometryInstances: circleInstances,
        appearance,
        asynchronous: false,
      });
      scene.primitives.add(prim);
      primitivesRef.current.push(prim);
    }

    // ─── Labels ───────────────────────────────────────────────
    const labels = new LabelCollection();
    scene.primitives.add(labels);
    labelsRef.current = labels;

    for (const zone of visibleZones) {
      const colors = ZONE_COLORS[zone.type];
      const outlineColor = Color.fromCssColorString(colors.outline).withAlpha(0.9);

      let lon: number;
      let lat: number;

      if (zone.geometry.kind === 'circle') {
        lon = zone.geometry.lon;
        lat = zone.geometry.lat;
      } else {
        // Centroid approximation from coords
        const coords = zone.geometry.coords;
        let sumLon = 0;
        let sumLat = 0;
        let count = 0;
        for (let i = 0; i < coords.length; i += 2) {
          sumLon += coords[i];
          sumLat += coords[i + 1];
          count++;
        }
        lon = sumLon / count;
        lat = sumLat / count;
      }

      labels.add({
        position: Cartesian3.fromDegrees(lon, lat, 5000),
        text: zone.name,
        font: '11px monospace',
        style: LabelStyle.FILL_AND_OUTLINE,
        fillColor: outlineColor,
        outlineColor: Color.BLACK,
        outlineWidth: 2,
        horizontalOrigin: HorizontalOrigin.CENTER,
        verticalOrigin: VerticalOrigin.CENTER,
        scaleByDistance: new NearFarScalar(1_500_000, 1.0, 8_000_000, 0.5),
        distanceDisplayCondition: new DistanceDisplayCondition(0, 6_000_000),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });

      // Type badge below name
      const typeLabel = zone.type === 'gps-blockade' ? '⚡ GPS DENIED'
        : zone.type === 'war-zone' ? '⚔ CONFLICT ZONE'
        : '🚫 SANCTIONED';

      labels.add({
        position: Cartesian3.fromDegrees(lon, lat - 0.5, 5000),
        text: typeLabel,
        font: '9px monospace',
        style: LabelStyle.FILL_AND_OUTLINE,
        fillColor: Color.fromCssColorString(colors.fill).withAlpha(1.0),
        outlineColor: Color.BLACK,
        outlineWidth: 2,
        horizontalOrigin: HorizontalOrigin.CENTER,
        verticalOrigin: VerticalOrigin.CENTER,
        scaleByDistance: new NearFarScalar(1_500_000, 0.9, 6_000_000, 0.4),
        distanceDisplayCondition: new DistanceDisplayCondition(0, 4_000_000),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
    }

    // Draw outline circles for GPS jamming (animated-style pulsing via setInterval is complex;
    // instead we use a second slightly-larger circle with higher transparency)
    if (showGpsBlockade) {
      const outlineInstances: GeometryInstance[] = [];
      for (const zone of ZONES.filter((z) => z.type === 'gps-blockade')) {
        if (!activeTypes.has('gps-blockade')) break;
        if (zone.geometry.kind !== 'circle') continue;
        const outlineColor = Color.fromCssColorString(ZONE_COLORS['gps-blockade'].outline).withAlpha(0.55);
        outlineInstances.push(
          new GeometryInstance({
            id: `${zone.id}-ring`,
            geometry: new EllipseGeometry({
              center: Cartesian3.fromDegrees(zone.geometry.lon, zone.geometry.lat),
              semiMajorAxis: zone.geometry.radiusMeters * 1.05,
              semiMinorAxis: zone.geometry.radiusMeters * 1.05,
              height: 500,
            }),
            attributes: {
              color: ColorGeometryInstanceAttribute.fromColor(outlineColor),
            },
          }),
        );
      }

      if (outlineInstances.length > 0) {
        const ring = new Primitive({
          geometryInstances: outlineInstances,
          appearance: new PerInstanceColorAppearance({ flat: true, translucent: true }),
          asynchronous: false,
        });
        scene.primitives.add(ring);
        primitivesRef.current.push(ring);
      }
    }

    return cleanup;
  }, [viewer, visible, showGpsBlockade, showWarZones, showSanctions]);

  return null;
}

