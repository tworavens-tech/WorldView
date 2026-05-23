/**
 * MilitaryLayer — renders military aircraft with distinct icons and styling.
 * Uses the same imperative BillboardCollection pattern as FlightLayer.
 *
 * Military aircraft are shown in red with a target/crosshair icon.
 * Country flags appear as labels when zoomed in.
 */

import { useEffect, useRef, useMemo } from 'react';
import {
  BillboardCollection,
  LabelCollection,
  Cartesian3,
  Cartesian2,
  Color,
  NearFarScalar,
  DistanceDisplayCondition,
  HorizontalOrigin,
  VerticalOrigin,
  LabelStyle,
  HeightReference,
} from 'cesium';
import { useCesium } from 'resium';
import type { MilitaryFlight } from '../../hooks/useMilitary';

// SVG data URI for a military aircraft icon (arrow/diamond shape, red)
const MIL_ICON_SVG = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><polygon points="12,2 4,20 12,16 20,20" fill="%23FF2200" stroke="%23FF6644" stroke-width="1.5"/><circle cx="12" cy="12" r="3" fill="%23FF4422" stroke="%23FF8866" stroke-width="1"/></svg>`;

// Country code → flag emoji
function countryFlag(country: string): string {
  const flags: Record<string, string> = {
    'United States': '🇺🇸', 'US': '🇺🇸',
    'United Kingdom': '🇬🇧', 'GB': '🇬🇧',
    'Germany': '🇩🇪', 'DE': '🇩🇪',
    'France': '🇫🇷', 'FR': '🇫🇷',
    'Russia': '🇷🇺', 'RU': '🇷🇺',
    'China': '🇨🇳', 'CN': '🇨🇳',
    'Australia': '🇦🇺', 'AU': '🇦🇺',
    'Canada': '🇨🇦', 'CA': '🇨🇦',
    'Italy': '🇮🇹', 'IT': '🇮🇹',
    'Israel': '🇮🇱', 'IL': '🇮🇱',
    'Saudi Arabia': '🇸🇦', 'SA': '🇸🇦',
    'India': '🇮🇳', 'IN': '🇮🇳',
    'Japan': '🇯🇵', 'JP': '🇯🇵',
    'South Korea': '🇰🇷', 'KR': '🇰🇷',
    'Turkey': '🇹🇷', 'TR': '🇹🇷',
    'Poland': '🇵🇱', 'PL': '🇵🇱',
    'Netherlands': '🇳🇱', 'NL': '🇳🇱',
    'Spain': '🇪🇸', 'ES': '🇪🇸',
    'Sweden': '🇸🇪', 'SE': '🇸🇪',
    'Norway': '🇳🇴', 'NO': '🇳🇴',
    'Iran': '🇮🇷', 'IR': '🇮🇷',
    'Pakistan': '🇵🇰', 'PK': '🇵🇰',
  };
  return flags[country] ?? '✈';
}

interface MilitaryLayerProps {
  military: MilitaryFlight[];
  visible: boolean;
  isTracking: boolean;
}

export default function MilitaryLayer({ military, visible, isTracking }: MilitaryLayerProps) {
  const { viewer } = useCesium();
  const billboardsRef = useRef<BillboardCollection | null>(null);
  const labelsRef = useRef<LabelCollection | null>(null);

  // Filter valid positions
  const validMilitary = useMemo(
    () => military.filter((f) => f.latitude && f.longitude && !isNaN(f.latitude) && !isNaN(f.longitude)),
    [military],
  );

  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;
    const scene = viewer.scene;

    // Initialize collections
    if (!billboardsRef.current || billboardsRef.current.isDestroyed()) {
      billboardsRef.current = new BillboardCollection({ scene });
      scene.primitives.add(billboardsRef.current);
    }
    if (!labelsRef.current || labelsRef.current.isDestroyed()) {
      labelsRef.current = new LabelCollection();
      scene.primitives.add(labelsRef.current);
    }

    return () => {
      if (billboardsRef.current && !billboardsRef.current.isDestroyed()) {
        scene.primitives.remove(billboardsRef.current);
        billboardsRef.current = null;
      }
      if (labelsRef.current && !labelsRef.current.isDestroyed()) {
        scene.primitives.remove(labelsRef.current);
        labelsRef.current = null;
      }
    };
  }, [viewer]);

  // Update billboards when data or visibility changes
  useEffect(() => {
    const billboards = billboardsRef.current;
    const labels = labelsRef.current;
    if (!billboards || billboards.isDestroyed()) return;
    if (!labels || labels.isDestroyed()) return;

    billboards.removeAll();
    labels.removeAll();

    if (!visible || validMilitary.length === 0) return;

    for (const f of validMilitary) {
      const heading = f.heading ?? 0;
      const altM = f.altitude ?? 0;

      billboards.add({
        position: Cartesian3.fromDegrees(f.longitude, f.latitude, altM),
        image: MIL_ICON_SVG,
        rotation: -(heading * Math.PI) / 180,
        alignedAxis: Cartesian3.UNIT_Z,
        width: 20,
        height: 20,
        color: Color.fromCssColorString('#FF2200').withAlpha(isTracking ? 0.5 : 1.0),
        scaleByDistance: new NearFarScalar(1_000_000, 1.4, 8_000_000, 0.7),
        distanceDisplayCondition: new DistanceDisplayCondition(0, 12_000_000),
        heightReference: HeightReference.NONE,
        id: { type: 'military', icao24: f.icao24 },
      });

      // Label: flag + callsign
      const flag = countryFlag(f.country);
      const label = [flag, f.callsign || f.icao24.toUpperCase()].filter(Boolean).join(' ');
      labels.add({
        position: Cartesian3.fromDegrees(f.longitude, f.latitude, altM + 500),
        text: label,
        font: '10px monospace',
        style: LabelStyle.FILL_AND_OUTLINE,
        fillColor: Color.fromCssColorString('#FF5544'),
        outlineColor: Color.BLACK,
        outlineWidth: 2,
        horizontalOrigin: HorizontalOrigin.LEFT,
        verticalOrigin: VerticalOrigin.BOTTOM,
        pixelOffset: new Cartesian2(10, 0),
        scaleByDistance: new NearFarScalar(500_000, 1.0, 4_000_000, 0.4),
        distanceDisplayCondition: new DistanceDisplayCondition(0, 2_500_000),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
    }
  }, [validMilitary, visible, isTracking]);

  return null;
}
