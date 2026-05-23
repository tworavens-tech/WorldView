import React, { useEffect, useRef } from 'react';
import { useCesium } from 'resium';
import { Color, PolygonHierarchy, CallbackProperty, DistanceDisplayCondition, Cartesian3, Cartesian2 } from 'cesium';
import { useGPSBlockades } from '../../hooks/useGPSBlockades';

export const GPSBlockadeLayer: React.FC = () => {
  const { viewer } = useCesium();
  const entitiesRef = useRef<any[]>([]);
  const { blockadeZones, loading } = useGPSBlockades();

  useEffect(() => {
    if (!viewer || loading) return;

    // Clear existing entities
    entitiesRef.current.forEach(entity => viewer.entities.remove(entity));
    entitiesRef.current = [];

    // Add blockade zones
    blockadeZones.forEach(zone => {
      const entity = viewer.entities.add({
        id: `gps-blockade-${zone.id}`,
        name: `${zone.name} (${zone.type.toUpperCase()})`,
        polygon: {
          hierarchy: new CallbackProperty(() => {
            return new PolygonHierarchy(zone.coordinates.map((coord: number[]) =>
              Cartesian3.fromDegrees(coord[1], coord[0], 0)
            ));
          }, false),
          material: getBlockadeMaterial(zone),
          outline: true,
          outlineColor: getBlockadeOutlineColor(zone),
          outlineWidth: 2,
          height: 1000,
          extrudedHeight: 50000,
          distanceDisplayCondition: new DistanceDisplayCondition(0, 20000000)
        },
        label: {
          text: `${zone.name}\n${zone.region}\nSeverity: ${zone.severity.toUpperCase()}`,
          font: '12pt Arial',
          fillColor: Color.WHITE,
          outlineColor: Color.BLACK,
          outlineWidth: 2,
          style: 1, // FILL_AND_OUTLINE
          verticalOrigin: 1, // BOTTOM
          pixelOffset: new Cartesian2(0, -32),
          distanceDisplayCondition: new DistanceDisplayCondition(0, 5000000)
        }
      });

      entitiesRef.current.push(entity);
    });

    return () => {
      entitiesRef.current.forEach(entity => viewer.entities.remove(entity));
      entitiesRef.current = [];
    };
  }, [viewer, blockadeZones, loading]);

  return null;
};

function getBlockadeMaterial(zone: any) {
  const alpha = 0.3;
  switch (zone.type) {
    case 'jamming':
      return zone.severity === 'high' ? Color.RED.withAlpha(alpha) :
             zone.severity === 'medium' ? Color.ORANGE.withAlpha(alpha) :
             Color.YELLOW.withAlpha(alpha);
    case 'spoofing':
      return zone.severity === 'high' ? Color.PURPLE.withAlpha(alpha) :
             zone.severity === 'medium' ? Color.BLUE.withAlpha(alpha) :
             Color.CYAN.withAlpha(alpha);
    case 'conflict':
      return zone.severity === 'high' ? Color.MAGENTA.withAlpha(alpha) :
             zone.severity === 'medium' ? Color.PINK.withAlpha(alpha) :
             Color.LIGHTPINK.withAlpha(alpha);
    default:
      return Color.GRAY.withAlpha(alpha);
  }
}

function getBlockadeOutlineColor(zone: any) {
  switch (zone.type) {
    case 'jamming':
      return zone.severity === 'high' ? Color.RED :
             zone.severity === 'medium' ? Color.ORANGE :
             Color.YELLOW;
    case 'spoofing':
      return zone.severity === 'high' ? Color.PURPLE :
             zone.severity === 'medium' ? Color.BLUE :
             Color.CYAN;
    case 'conflict':
      return zone.severity === 'high' ? Color.MAGENTA :
             zone.severity === 'medium' ? Color.PINK :
             Color.LIGHTPINK;
    default:
      return Color.GRAY;
  }
}