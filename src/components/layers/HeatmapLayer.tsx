/**
 * HeatmapLayer — density visualization for ships and flights.
 * Uses a grid-based approach: divides the world into cells, counts
 * entities per cell, renders colored GroundPrimitives proportional to density.
 */

import { useEffect, useRef } from 'react';
import {
  Cartesian3,
  Color,
  PolygonGeometry,
  GeometryInstance,
  GroundPrimitive,
  PerInstanceColorAppearance,
  ColorGeometryInstanceAttribute,
  PolygonHierarchy,
} from 'cesium';
import { useCesium } from 'resium';

interface HeatmapEntity {
  latitude: number;
  longitude: number;
}

interface HeatmapLayerProps {
  visible: boolean;
  flights: HeatmapEntity[];
  ships: HeatmapEntity[];
  mode: 'flights' | 'ships' | 'combined';
  gridDegrees?: number;
}

// Color ramp: low density = cyan/blue, high density = red
function densityColor(density: number, maxDensity: number): Color {
  if (maxDensity === 0) return Color.TRANSPARENT;
  const t = Math.min(density / maxDensity, 1.0);
  // Ramp: 0.0 = dark blue (alpha 0), 0.3 = cyan, 0.6 = yellow, 1.0 = red
  const alpha = 0.10 + t * 0.55;
  if (t < 0.33) {
    const s = t / 0.33;
    return new Color(0.0, s * 0.8, 1.0, alpha);
  } else if (t < 0.66) {
    const s = (t - 0.33) / 0.33;
    return new Color(s, 1.0, 1.0 - s, alpha);
  } else {
    const s = (t - 0.66) / 0.34;
    return new Color(1.0, 1.0 - s * 0.8, 0.0, alpha);
  }
}

function buildGrid(
  entities: HeatmapEntity[],
  cellDeg: number,
): Map<string, number> {
  const grid = new Map<string, number>();
  for (const e of entities) {
    if (e.latitude < -85 || e.latitude > 85) continue;
    const gridLat = Math.floor(e.latitude / cellDeg) * cellDeg;
    const gridLon = Math.floor(e.longitude / cellDeg) * cellDeg;
    const key = `${gridLon},${gridLat}`;
    grid.set(key, (grid.get(key) ?? 0) + 1);
  }
  return grid;
}

export default function HeatmapLayer({
  visible,
  flights,
  ships,
  mode,
  gridDegrees = 3,
}: HeatmapLayerProps) {
  const { viewer } = useCesium();
  const primitiveRef = useRef<GroundPrimitive | null>(null);

  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;
    const scene = viewer.scene;

    const cleanup = () => {
      if (primitiveRef.current && !primitiveRef.current.isDestroyed()) {
        scene.primitives.remove(primitiveRef.current);
        primitiveRef.current = null;
      }
    };

    cleanup();
    if (!visible) return;

    // Merge entity lists based on mode
    const entities: HeatmapEntity[] =
      mode === 'flights' ? flights
      : mode === 'ships' ? ships
      : [...flights, ...ships];

    if (entities.length === 0) return;

    const cellDeg = gridDegrees;
    const grid = buildGrid(entities, cellDeg);

    if (grid.size === 0) return;

    const maxDensity = Math.max(...grid.values());
    const minThreshold = Math.max(1, maxDensity * 0.02); // skip cells with < 2% of max

    const instances: GeometryInstance[] = [];

    for (const [key, count] of grid) {
      if (count < minThreshold) continue;

      const [lonStr, latStr] = key.split(',');
      const lon = parseFloat(lonStr);
      const lat = parseFloat(latStr);

      const color = densityColor(count, maxDensity);

      instances.push(
        new GeometryInstance({
          id: `heatmap-${key}`,
          geometry: new PolygonGeometry({
            polygonHierarchy: new PolygonHierarchy(
              Cartesian3.fromDegreesArray([
                lon, lat,
                lon + cellDeg, lat,
                lon + cellDeg, lat + cellDeg,
                lon, lat + cellDeg,
              ]),
            ),
            height: 0,
          }),
          attributes: {
            color: ColorGeometryInstanceAttribute.fromColor(color),
          },
        }),
      );
    }

    if (instances.length === 0) return;

    // Batch limit: Cesium starts to struggle above ~50K instances
    const MAX_INSTANCES = 5000;
    const limited = instances.length > MAX_INSTANCES
      ? instances.slice(0, MAX_INSTANCES)
      : instances;

    const prim = new GroundPrimitive({
      geometryInstances: limited,
      appearance: new PerInstanceColorAppearance({
        flat: true,
        translucent: true,
      }),
      asynchronous: true,
    });

    scene.primitives.add(prim);
    primitiveRef.current = prim;

    return cleanup;
  }, [viewer, visible, flights, ships, mode, gridDegrees]);

  return null;
}
