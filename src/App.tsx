import { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { Viewer as CesiumViewer, Cartesian3, Math as CesiumMath, Entity as CesiumEntity } from 'cesium';
import type { CameraFeed } from './types/camera';
import GlobeViewer from './components/globe/GlobeViewer';
import EarthquakeLayer from './components/layers/EarthquakeLayer';
import SatelliteLayer from './components/layers/SatelliteLayer';
import FlightLayer from './components/layers/FlightLayer';
import TrafficLayer from './components/layers/TrafficLayer';
import CCTVLayer from './components/layers/CCTVLayer';
import ShipLayer from './components/layers/ShipLayer';
import ZonesLayer from './components/layers/ZonesLayer';
import HeatmapLayer from './components/layers/HeatmapLayer';
import MilitaryLayer from './components/layers/MilitaryLayer';
import FireLayer from './components/layers/FireLayer';
import NaturalEventsLayer from './components/layers/NaturalEventsLayer';
import ConflictEventsLayer from './components/layers/ConflictEventsLayer';
import CarrierGroupLayer from './components/layers/CarrierGroupLayer';
import PersonsLayer from './components/layers/PersonsLayer';
import MilitaryBasesLayer from './components/layers/MilitaryBasesLayer';
import StrategicPointsLayer from './components/layers/StrategicPointsLayer';
import PulsingMarkerLayer from './components/layers/PulsingMarkerLayer';
import RFSimulationLayer from './components/layers/RFSimulationLayer';
import type { PulsingMarker } from './components/layers/PulsingMarkerLayer';
import type { AltitudeBand } from './components/layers/FlightLayer';
import type { SatelliteCategory } from './components/layers/SatelliteLayer';
import OperationsPanel from './components/ui/OperationsPanel';
import StatusBar from './components/ui/StatusBar';
import { IntelligencePanel } from './components/ui/IntelligencePanel';
import ZoneDetailPanel from './components/ui/ZoneDetailPanel';
import SpaceWeatherBar from './components/ui/SpaceWeatherBar';
import GroqChat from './components/ui/GroqChat';
import PersonSearchPanel from './components/ui/PersonSearchPanel';
import IntelFeed from './components/ui/IntelFeed';
import AudioToggle from './components/ui/AudioToggle';
import CCTVPanel from './components/ui/CCTVPanel';
import LocationSearch from './components/ui/LocationSearch';
import Crosshair from './components/ui/Crosshair';
import TrackedEntityPanel from './components/ui/TrackedEntityPanel';
import SplashScreen from './components/ui/SplashScreen';
import FilmGrain from './components/ui/FilmGrain';
import { useEarthquakes } from './hooks/useEarthquakes';
import { useSatellites } from './hooks/useSatellites';
import { useFlights } from './hooks/useFlights';
import { useFlightsLive } from './hooks/useFlightsLive';
import { useTraffic } from './hooks/useTraffic';
import { useCameras } from './hooks/useCameras';
import { useShips, getShipCategory } from './hooks/useShips';
import { useMilitary } from './hooks/useMilitary';
import { useIntelAI } from './hooks/useIntelAI';
import { useSurveillance } from './hooks/useSurveillance';
import { useIntelBots } from './hooks/useIntelBots';
import { usePersons } from './hooks/usePersons';
import type { WantedPerson } from './hooks/usePersons';
import type { MilitaryBase } from './data/militaryBases';
import { useGeolocation } from './hooks/useGeolocation';
import { useIsMobile } from './hooks/useIsMobile';
import { useAudio } from './hooks/useAudio';
import type { ShaderMode } from './shaders/postprocess';
import type { IntelFeedItem } from './components/ui/IntelFeed';
import type { TrackedEntityInfo } from './components/globe/EntityClickHandler';

// Global error boundary - prevent app crash from async errors
if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (e) => {
    console.error('[WorldView] Unhandled promise rejection:', e.reason);
    e.preventDefault();
  });
  window.addEventListener('error', (e) => {
    console.error('[WorldView] Uncaught error:', e.error || e.message);
    e.preventDefault();
  });
}

const DEFAULT_ALTITUDE_FILTER: Record<AltitudeBand, boolean> = {
  cruise: false,
  high: true,
  mid: true,
  low: true,
  ground: true,
};

const DEFAULT_SATELLITE_FILTER: Record<SatelliteCategory, boolean> = {
  iss: true,
  other: true,
};

/**
 * Convert a viewDirection compass string (e.g. "East", "N-W") to heading
 * degrees clockwise from North.  Returns null if the string is absent or
 * unrecognised.
 */
function parseViewDirection(dir?: string): number | null {
  if (!dir) return null;
  const normalised = dir.trim().toUpperCase().replace(/\s+/g, '');
  const map: Record<string, number> = {
    N: 0, NORTH: 0,
    NE: 45, 'N-E': 45, NORTHEAST: 45, 'NORTH-EAST': 45,
    E: 90, EAST: 90,
    SE: 135, 'S-E': 135, SOUTHEAST: 135, 'SOUTH-EAST': 135,
    S: 180, SOUTH: 180,
    SW: 225, 'S-W': 225, SOUTHWEST: 225, 'SOUTH-WEST': 225,
    W: 270, WEST: 270,
    NW: 315, 'N-W': 315, NORTHWEST: 315, 'NORTH-WEST': 315,
  };
  return map[normalised] ?? null;
}

function App() {
  // Responsive breakpoint
  const isMobile = useIsMobile();

  // Audio engine
  const audio = useAudio();

  // Viewer ref for reset-view functionality
  const viewerRef = useRef<CesiumViewer | null>(null);

  // Boot sequence
  const [booted, setBooted] = useState(() => {
    if (typeof window !== 'undefined') {
      return ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname) || new URLSearchParams(window.location.search).has('noboot');
    }
    return false;
  });

  // State: shader mode
  const [shaderMode, setShaderMode] = useState<ShaderMode>('crt');

  // Map tiles: Google 3D if key present, otherwise OSM (no key required)
  const HAS_GOOGLE_KEY = Boolean(import.meta.env.VITE_GOOGLE_API_KEY || import.meta.env.VITE_GOOGLE_WEB_API_KEY);
  const mapTiles: 'google' | 'osm' = HAS_GOOGLE_KEY ? 'google' : 'osm';

  // State: data layer visibility
  const [layers, setLayers] = useState({
    flights: true,
    satellites: true,
    earthquakes: true,
    traffic: true,
    cctv: true,
    ships: false,
    zones: true,
    heatmap: false,
    military: true,
    fires: true,
    naturalEvents: true,
    conflicts: true,
    carriers: true,
    persons: true,
    militaryBases: false,
    strategicPoints: true,
  });

  // State: zone sub-filters
  const [zoneFilters, setZoneFilters] = useState({
    gpsBlockade: true,
    warZones: true,
    sanctions: true,
  });

  // State: heatmap mode
  const [heatmapMode, setHeatmapMode] = useState<'flights' | 'ships' | 'combined'>('combined');

  // State: intelligence panel visibility
  const [showIntelPanel, setShowIntelPanel] = useState(false);

  // State: selected zone for detail panel
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [selectedPerson, setSelectedPerson] = useState<WantedPerson | null>(null);
  const [selectedBase, setSelectedBase] = useState<MilitaryBase | null>(null);
  const [pulsingMarker, setPulsingMarker] = useState<PulsingMarker | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [personSearchOpen, setPersonSearchOpen] = useState(false);

  const handleZoneClick = useCallback((zoneId: string) => {
    setSelectedZoneId((prev) => prev === zoneId ? null : zoneId);
  }, []);

  // State: CCTV country filter
  const [cctvCountryFilter, setCctvCountryFilter] = useState('ALL');
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);

  // State: flight sub-toggles
  const [showPaths, setShowPaths] = useState(false);
  const [altitudeFilter, setAltitudeFilter] = useState<Record<AltitudeBand, boolean>>(DEFAULT_ALTITUDE_FILTER);

  // State: satellite sub-toggles
  const [showSatPaths, setShowSatPaths] = useState(false);
  const [satCategoryFilter, setSatCategoryFilter] = useState<Record<SatelliteCategory, boolean>>(DEFAULT_SATELLITE_FILTER);

  // State: camera position
  const [camera, setCamera] = useState({
    latitude: -33.8688,
    longitude: 151.2093,
    altitude: 50000,
    heading: 0,
    pitch: -45,
  });

  // State: tracked entity (lock view)
  const [trackedEntity, setTrackedEntity] = useState<TrackedEntityInfo | null>(null);
  const cctvTrackEntityRef = useRef<CesiumEntity | null>(null);

  /** Remove the temporary Cesium Entity used for CCTV lock-on */
  const cleanupCctvEntity = useCallback(() => {
    if (cctvTrackEntityRef.current) {
      const viewer = viewerRef.current;
      if (viewer && !viewer.isDestroyed()) {
        viewer.entities.remove(cctvTrackEntityRef.current);
      }
      cctvTrackEntityRef.current = null;
    }
  }, []);

  const handleTrackEntity = useCallback((info: TrackedEntityInfo | null) => {
    setTrackedEntity(info);
    // When tracking something else or clearing, clean up CCTV entity
    if (!info || info.entityType !== 'cctv') {
      cleanupCctvEntity();
    }
  }, [cleanupCctvEntity]);

  const handleViewerReady = useCallback((viewer: CesiumViewer) => {
    viewerRef.current = viewer;
  }, []);

  const handleResetView = useCallback(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;
    viewer.trackedEntity = undefined;
    setTrackedEntity(null);
    viewer.camera.flyTo({
      destination: Cartesian3.fromDegrees(151.2093, -33.8688, 20_000_000),
      orientation: {
        heading: CesiumMath.toRadians(0),
        pitch: CesiumMath.toRadians(-90),
        roll: 0,
      },
      duration: 2,
    });
  }, []);

  // Data hooks
  const { earthquakes, feedItems: eqFeedItems } = useEarthquakes(layers.earthquakes);
  const { satellites, feedItems: satFeedItems } = useSatellites(layers.satellites);
  const { flights: flightsGlobal, feedItems: fltFeedItems } = useFlights(layers.flights);
  const { flightsLive } = useFlightsLive(
    layers.flights,
    camera.latitude,
    camera.longitude,
    camera.altitude,
    !!trackedEntity,
  );
  const trafficEnabled = layers.traffic || camera.altitude < 80_000;
  const { roads: trafficRoads, congestion: trafficCongestion } = useTraffic(
    trafficEnabled,
    camera.latitude,
    camera.longitude,
    camera.altitude,
  );
  const { ships, feedItems: shipFeedItems, isLoading: shipsLoading } = useShips(layers.ships);
  const { military, feedItems: milFeedItems, isLoading: milLoading } = useMilitary(layers.military);

  const handleShipClick = useCallback((mmsi: string, _x: number, _y: number) => {
    const vessel = ships.find((s) => s.mmsi === mmsi);
    if (vessel) {
      const cat = vessel.shipType != null ? getShipCategory(vessel.shipType) : 'unknown';
      setTrackedEntity({
        name: vessel.name || vessel.mmsi,
        entityType: 'ship',
        description: `
          <b>Name:</b> ${vessel.name || 'Unknown'}<br/>
          <b>MMSI:</b> ${vessel.mmsi}<br/>
          <b>IMO:</b> ${vessel.imo ?? 'N/A'}<br/>
          <b>Type:</b> ${cat.toUpperCase()}<br/>
          <b>Speed:</b> ${vessel.sog != null ? vessel.sog.toFixed(1) + ' kt' : 'N/A'}<br/>
          <b>Heading:</b> ${vessel.heading != null ? Math.round(vessel.heading) + '°' : 'N/A'}<br/>
          <b>Destination:</b> ${vessel.destination || 'N/A'}<br/>
          <b>Position:</b> ${vessel.latitude?.toFixed(4)}°, ${vessel.longitude?.toFixed(4)}°
        `,
      });
    }
  }, [ships]);

  const handleMilitaryClick = useCallback((icao24: string, _x: number, _y: number) => {
    const flight = military.find((f) => f.icao24 === icao24);
    if (flight) {
      setTrackedEntity({
        name: flight.callsign || flight.icao24.toUpperCase(),
        entityType: 'military',
        description: `
          <b>ICAO24:</b> ${flight.icao24}<br/>
          <b>Country:</b> ${flight.country || 'Unknown'}<br/>
          <b>Altitude:</b> ${flight.altitude != null ? Math.round(flight.altitude) + ' m' : 'N/A'}<br/>
          <b>Speed:</b> ${flight.velocity != null ? flight.velocity.toFixed(1) + ' m/s' : 'N/A'}<br/>
          <b>Heading:</b> ${flight.heading != null ? Math.round(flight.heading) + '°' : 'N/A'}<br/>
          <b>Position:</b> ${flight.latitude?.toFixed(4)}°, ${flight.longitude?.toFixed(4)}°
        `,
      });
    }
  }, [military]);

  const surveillance = useSurveillance(true);
  const { feedItems: botFeedItems, bots } = useIntelBots(true); // background intel bots
  const { persons } = usePersons(layers.persons);

  const handleFeedItemClick = useCallback((item: IntelFeedItem) => {
    if (item.lat == null || item.lon == null) return;
    const viewer = viewerRef.current;
    if (viewer && !viewer.isDestroyed()) {
      viewer.camera.flyTo({
        destination: Cartesian3.fromDegrees(item.lon, item.lat, 800_000),
        duration: 2.5,
      });
    }
    setPulsingMarker({ lat: item.lat, lon: item.lon, label: item.message.slice(0, 40) });
    // Auto-clear marker after 12s
    setTimeout(() => setPulsingMarker(null), 12_000);
  }, []);

  const {
    cameras: cctvCameras,
    feedItems: cctvFeedItems,
    isLoading: cctvLoading,
    error: cctvError,
    totalOnline: cctvOnline,
    totalCameras: cctvTotal,
    availableCountries: cctvCountries,
  } = useCameras(layers.cctv, cctvCountryFilter);

  // Geolocation hook — browser GPS (consent) + IP fallback
  const { location: geoLocation, status: geoStatus, locate: geoLocate } = useGeolocation();

  // Fly to user's location when geolocation succeeds
  useEffect(() => {
    if (!geoLocation || geoStatus !== 'success') return;
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;

    // Choose altitude based on precision: GPS → street level, IP → city level
    const flyAltitude = geoLocation.source === 'gps' ? 5_000 : 200_000;

    viewer.trackedEntity = undefined;
    setTrackedEntity(null);
    viewer.camera.flyTo({
      destination: Cartesian3.fromDegrees(
        geoLocation.longitude,
        geoLocation.latitude,
        flyAltitude,
      ),
      orientation: {
        heading: CesiumMath.toRadians(0),
        pitch: CesiumMath.toRadians(-90),
        roll: 0,
      },
      duration: 2.5,
    });
  }, [geoLocation, geoStatus]);

  // Smart layer swap: live (adsb.fi 5s) replaces global (FR24 30s) for matching aircraft.
  // Global aircraft outside the live region remain visible. Zero duplicates guaranteed.
  const flights = useMemo(() => {
    if (flightsLive.length === 0) return flightsGlobal;
    if (flightsGlobal.length === 0) return flightsLive;

    // Set of icao24s in the live feed — these are EXCLUDED from global to prevent duplicates
    const liveIcaos = new Set(flightsLive.map((f) => f.icao24));

    // Global flights NOT covered by live feed (outside the adsb.fi 250nm region)
    const globalOnly = flightsGlobal.filter((f) => !liveIcaos.has(f.icao24));

    // Enrich live flights with FR24 route info where the live data is missing it
    const routeMap = new Map<string, { originAirport: string; destAirport: string; airline: string }>();
    for (const f of flightsGlobal) {
      if (f.originAirport || f.destAirport) {
        routeMap.set(f.icao24, {
          originAirport: f.originAirport,
          destAirport: f.destAirport,
          airline: f.airline,
        });
      }
    }
    const enrichedLive = flightsLive.map((f) => {
      const route = routeMap.get(f.icao24);
      if (route) {
        return {
          ...f,
          originAirport: f.originAirport || route.originAirport,
          destAirport: f.destAirport || route.destAirport,
          airline: f.airline || route.airline,
        };
      }
      return f;
    });

    return [...globalOnly, ...enrichedLive];
  }, [flightsGlobal, flightsLive]);

  // AI live alert feed
  const [aiFeedItems, setAiFeedItems] = useState<IntelFeedItem[]>([]);
  const handleAiAlert = useCallback((item: IntelFeedItem) => {
    setAiFeedItems((prev) => [item, ...prev].slice(0, 50));
  }, []);
  useIntelAI({
    flights,
    ships,
    enabled: layers.zones, // runs when zone layer is active
    intervalMs: 90_000,
    onAlert: handleAiAlert,
  });

  // Combine intel feed items
  const allFeedItems: IntelFeedItem[] = [...botFeedItems, ...surveillance.feedItems, ...aiFeedItems, ...milFeedItems, ...fltFeedItems, ...satFeedItems, ...eqFeedItems, ...cctvFeedItems, ...shipFeedItems];

  // Handlers
  const handleCameraChange = useCallback(
    (lat: number, lon: number, alt: number, heading: number, pitch: number) => {
      setCamera((prev) => {
        const samePosition =
          Math.abs(prev.latitude - lat) < 0.0001 &&
          Math.abs(prev.longitude - lon) < 0.0001 &&
          Math.abs(prev.altitude - alt) < 10 &&
          Math.abs(prev.heading - heading) < 0.5 &&
          Math.abs(prev.pitch - pitch) < 0.5;
        return samePosition ? prev : { latitude: lat, longitude: lon, altitude: alt, heading, pitch };
      });
    },
    []
  );

  const handleLayerToggle = useCallback((layer: 'flights' | 'satellites' | 'earthquakes' | 'traffic' | 'cctv' | 'ships' | 'zones' | 'heatmap' | 'military' | 'fires' | 'naturalEvents' | 'conflicts' | 'carriers' | 'persons' | 'militaryBases' | 'strategicPoints') => {
    setLayers((prev) => {
      const next = !prev[layer];
      audio.play(next ? 'toggleOn' : 'toggleOff');
      return { ...prev, [layer]: next };
    });
  }, [audio]);

  /** Select a camera in the panel (shows feed preview, no fly) */
  const handleSelectCamera = useCallback((cam: CameraFeed | null) => {
    setSelectedCameraId(cam ? cam.id : null);
  }, []);

  /** Lock-on to a CCTV camera: select, create entity, set trackedEntity */
  const handleCctvLockOn = useCallback((cam: CameraFeed) => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;

    setSelectedCameraId(cam.id);

    // Clean up any previous CCTV tracking entity
    cleanupCctvEntity();

    // Create a temporary Cesium Entity at the camera position for lock-on
    const entity = viewer.entities.add({
      position: Cartesian3.fromDegrees(cam.longitude, cam.latitude, 0),
      name: cam.name,
      description: [
        `<b>Source:</b> ${cam.source.toUpperCase()}`,
        `<b>Country:</b> ${cam.countryName}`,
        `<b>Region:</b> ${cam.region || 'N/A'}`,
        `<b>Status:</b> ${cam.available ? 'ONLINE' : 'OFFLINE'}`,
        `<b>Coords:</b> ${cam.latitude.toFixed(4)}°, ${cam.longitude.toFixed(4)}°`,
      ].join('<br/>') as any,
    });

    // Street-level viewFrom: close-in with optional heading match
    // viewFrom is in the entity's local ENU frame (x=East, y=North, z=Up)
    const ALT = 300;  // metres above ground
    const DEFAULT_HDG = 160; // degrees — default viewing heading when camera has none
    const DIST = 200; // metres behind the look-point
    const headingDeg = parseViewDirection(cam.viewDirection) ?? DEFAULT_HDG;
    const hRad = CesiumMath.toRadians(headingDeg);
    entity.viewFrom = new Cartesian3(
      -DIST * Math.sin(hRad), // east component (negative = behind heading)
      -DIST * Math.cos(hRad), // north component
      ALT,
    ) as any;

    cctvTrackEntityRef.current = entity;

    // Lock on — Cesium flies to and centres the entity
    viewer.trackedEntity = undefined;
    viewer.camera.flyTo({
      destination: Cartesian3.fromDegrees(cam.longitude, cam.latitude, 1200),
      orientation: {
        heading: CesiumMath.toRadians(headingDeg),
        pitch: CesiumMath.toRadians(-35),
        roll: 0,
      },
      duration: 1.8,
      complete: () => {
        if (!viewer.isDestroyed()) viewer.trackedEntity = entity;
      },
    });

    // Set React tracked-entity state for the tracking panel UI
    setTrackedEntity({
      name: cam.name,
      entityType: 'cctv',
      description: [
        `<b>Source:</b> ${cam.source.toUpperCase()}`,
        `<b>Country:</b> ${cam.countryName}`,
        `<b>Region:</b> ${cam.region || 'N/A'}`,
        `<b>Status:</b> ${cam.available ? 'ONLINE' : 'OFFLINE'}`,
      ].join('<br/>'),
    });
  }, [cleanupCctvEntity]);

  /** Handle FLY TO from CCTVPanel — locks on (same as globe click) */
  const handleFlyToCamera = useCallback((cam: CameraFeed) => {
    handleCctvLockOn(cam);
  }, [handleCctvLockOn]);

  /** Handle CCTV billboard click on the globe (from EntityClickHandler) */
  const handleCctvClickOnGlobe = useCallback((camData: any) => {
    handleCctvLockOn(camData as CameraFeed);
  }, [handleCctvLockOn]);

  /** Handle AI action commands — flyTo, zoom, toggleLayer, etc. */
  const handleAIAction = useCallback((action: any) => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;

    switch (action.type) {
      case 'flyTo':
      case 'zoom': {
        const dest = Cartesian3.fromDegrees(action.lon, action.lat, action.altitude ?? 15000);
        viewer.camera.flyTo({
          destination: dest,
          orientation: {
            heading: CesiumMath.toRadians(action.heading ?? 0),
            pitch: CesiumMath.toRadians(action.pitch ?? -45),
            roll: 0,
          },
          duration: action.type === 'zoom' ? 1.2 : 2.0,
        });
        break;
      }
      case 'toggleLayer': {
        if (action.layer) {
          setLayers((prev) => ({
            ...prev,
            [action.layer]: !prev[action.layer as keyof typeof prev],
          }));
        }
        break;
      }
      case 'setTime': {
        // Optionally set simulation time if needed
        break;
      }
      case 'trackEntity': {
        // Could trigger entity tracking here
        break;
      }
      case 'highlightZone':
      case 'sectorAnalysis': {
        // Not yet implemented — could add entity primitives
        break;
      }
      default:
        break;
    }
  }, []);

  const handleAltitudeToggle = useCallback((band: AltitudeBand) => {
    audio.play('click');
    setAltitudeFilter((prev) => ({ ...prev, [band]: !prev[band] }));
  }, [audio]);

  const handleSatCategoryToggle = useCallback((category: SatelliteCategory) => {
    audio.play('click');
    setSatCategoryFilter((prev) => ({ ...prev, [category]: !prev[category] }));
  }, [audio]);

  // Stable altitude filter ref to avoid unnecessary re-renders
  const stableAltitudeFilter = useMemo(() => altitudeFilter, [
    altitudeFilter.cruise, altitudeFilter.high, altitudeFilter.mid,
    altitudeFilter.low, altitudeFilter.ground,
  ]);

  // Boot complete callback — starts ambient drone
  const handleBootComplete = useCallback(() => {
    audio.play('bootComplete');
    audio.startAmbient();
    setBooted(true);
  }, [audio]);

  // Splash screen
  if (!booted) {
    return <SplashScreen onComplete={handleBootComplete} audio={audio} />;
  }

  return (
    <div className="w-screen h-screen bg-wv-black overflow-hidden scanline-overlay">
      {/* Animated film grain texture */}
      <FilmGrain opacity={0.06} />
      {/* 3D Globe (fills entire viewport) */}
      <GlobeViewer
        shaderMode={shaderMode}
        mapTiles={mapTiles}
        onCameraChange={handleCameraChange}
        onTrackEntity={handleTrackEntity}
        onViewerReady={handleViewerReady}
        onCctvClick={handleCctvClickOnGlobe}
        onZoneClick={handleZoneClick}
        onMilitaryClick={handleMilitaryClick}
        onShipClick={handleShipClick}
      >
        <EarthquakeLayer earthquakes={earthquakes} visible={layers.earthquakes} isTracking={!!trackedEntity} />
        <SatelliteLayer satellites={satellites} visible={layers.satellites} showPaths={showSatPaths} categoryFilter={satCategoryFilter} isTracking={!!trackedEntity} />
        <FlightLayer
          flights={flights}
          visible={layers.flights}
          showPaths={showPaths}
          altitudeFilter={stableAltitudeFilter}
          isTracking={!!trackedEntity}
        />
        <TrafficLayer
          roads={trafficRoads}
          congestion={trafficCongestion}
          visible={layers.traffic || camera.altitude < 80_000}
        />
        <CCTVLayer
          cameras={cctvCameras}
          visible={layers.cctv}
          selectedCameraId={selectedCameraId}
        />
        <ShipLayer
          ships={ships}
          visible={layers.ships}
          isTracking={!!trackedEntity}
        />
        <MilitaryLayer
          military={military}
          visible={layers.military}
          isTracking={!!trackedEntity}
        />
        <ZonesLayer
          visible={layers.zones}
          showGpsBlockade={zoneFilters.gpsBlockade}
          showWarZones={zoneFilters.warZones}
          showSanctions={zoneFilters.sanctions}
        />
        <HeatmapLayer
          visible={layers.heatmap}
          flights={flights}
          ships={ships}
          mode={heatmapMode}
          gridDegrees={3}
        />
        <FireLayer
          fires={surveillance.fires}
          visible={layers.fires}
        />
        <NaturalEventsLayer
          events={surveillance.naturalEvents}
          visible={layers.naturalEvents}
        />
        <ConflictEventsLayer
          events={surveillance.acledEvents}
          visible={layers.conflicts}
          source={surveillance.acledEvents.length > 0 && surveillance.acledEvents[0] && 'type' in surveillance.acledEvents[0] && surveillance.acledEvents[0].url ? 'reliefweb' : 'acled'}
        />
        <CarrierGroupLayer visible={layers.carriers} />
        <PersonsLayer persons={persons} visible={layers.persons} onSelect={setSelectedPerson} />
        <MilitaryBasesLayer visible={layers.militaryBases} onSelect={setSelectedBase} />
        <StrategicPointsLayer visible={layers.strategicPoints} />
        <PulsingMarkerLayer marker={pulsingMarker} />
        <RFSimulationLayer />
      </GlobeViewer>

      {/* Space Weather Status Bar */}
      <SpaceWeatherBar data={surveillance.spaceWeather} />

      {/* Tactical UI Overlay */}
      <Crosshair />
      <TrackedEntityPanel trackedEntity={trackedEntity} isMobile={isMobile} />
      <OperationsPanel
        shaderMode={shaderMode}
        onShaderChange={(mode) => { audio.play('shaderSwitch'); setShaderMode(mode); }}
        layers={layers}
        layerLoading={{ ships: shipsLoading, military: milLoading }}
        onLayerToggle={handleLayerToggle}
        showPaths={showPaths}
        onShowPathsToggle={() => { audio.play('click'); setShowPaths((p) => !p); }}
        altitudeFilter={altitudeFilter}
        onAltitudeToggle={handleAltitudeToggle}
        showSatPaths={showSatPaths}
        onShowSatPathsToggle={() => { audio.play('click'); setShowSatPaths((p) => !p); }}
        satCategoryFilter={satCategoryFilter}
        onSatCategoryToggle={handleSatCategoryToggle}
        onResetView={() => { audio.play('click'); handleResetView(); }}
        onLocateMe={() => { audio.play('click'); geoLocate(); }}
        geoStatus={geoStatus}
        isMobile={isMobile}
        zoneFilters={zoneFilters}
        onZoneFilterToggle={(key) => {
          audio.play('click');
          setZoneFilters((prev) => ({ ...prev, [key]: !prev[key] }));
        }}
        heatmapMode={heatmapMode}
        onHeatmapModeChange={(mode) => { audio.play('click'); setHeatmapMode(mode); }}
      />
      <IntelFeed items={allFeedItems} isMobile={isMobile} onItemClick={handleFeedItemClick} />

      {/* Groq Chat button — sits above AudioToggle (bottom-9 = 36px, h=28px → top edge at 64px) */}
      {!isMobile && (
        <button
          onClick={() => setChatOpen((o) => !o)}
          title="WORLDVIEW AI Chat"
          style={{
            position: 'fixed',
            bottom: '68px',
            right: '16px',
            zIndex: 50,
            width: '36px',
            height: '36px',
            background: chatOpen ? 'rgba(34,211,238,0.2)' : 'rgba(6,8,18,0.85)',
            border: `1px solid ${chatOpen ? 'rgba(34,211,238,0.6)' : 'rgba(34,211,238,0.25)'}`,
            borderRadius: '4px',
            color: chatOpen ? '#22d3ee' : '#6b7280',
            fontSize: '16px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: chatOpen ? '0 0 12px rgba(34,211,238,0.2)' : 'none',
            transition: 'all 0.15s',
          }}
        >
          ⬡
        </button>
      )}
      {chatOpen && !isMobile && (
        <GroqChat onClose={() => setChatOpen(false)} onAction={handleAIAction} />
      )}

      {/* Person Search button */}
      {!isMobile && (
        <button
          onClick={() => setPersonSearchOpen((o) => !o)}
          title="Person Deep Search"
          style={{
            position: 'fixed',
            bottom: '110px',
            right: '16px',
            zIndex: 50,
            width: '36px',
            height: '36px',
            background: personSearchOpen ? 'rgba(251,146,60,0.2)' : 'rgba(6,8,18,0.85)',
            border: `1px solid ${personSearchOpen ? 'rgba(251,146,60,0.6)' : 'rgba(251,146,60,0.25)'}`,
            borderRadius: '4px',
            color: personSearchOpen ? '#fb923c' : '#6b7280',
            fontSize: '16px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: personSearchOpen ? '0 0 12px rgba(251,146,60,0.2)' : 'none',
            transition: 'all 0.15s',
          }}
        >
          🔍
        </button>
      )}
      {personSearchOpen && !isMobile && (
        <PersonSearchPanel onClose={() => setPersonSearchOpen(false)} onAction={handleAIAction} />
      )}

      {/* Active bot count indicator */}
      {!isMobile && (
        <div
          style={{
            position: 'fixed',
            bottom: '108px',
            right: '16px',
            zIndex: 49,
            background: 'rgba(6,8,18,0.85)',
            border: '1px solid rgba(34,211,238,0.15)',
            borderRadius: '4px',
            padding: '3px 7px',
            fontSize: '9px',
            fontFamily: 'monospace',
            color: '#374151',
            pointerEvents: 'none',
          }}
        >
          <span style={{ color: '#22d3ee' }}>{bots.filter((b) => b.itemsFound > 0).length}</span>
          /{bots.length} BOTS
        </div>
      )}

      {layers.cctv && (
        <CCTVPanel
          cameras={cctvCameras}
          isLoading={cctvLoading}
          error={cctvError}
          totalOnline={cctvOnline}
          totalCameras={cctvTotal}
          availableCountries={cctvCountries}
          countryFilter={cctvCountryFilter}
          selectedCameraId={selectedCameraId}
          onCountryFilterChange={setCctvCountryFilter}
          onSelectCamera={handleSelectCamera}
          onFlyToCamera={handleFlyToCamera}
          isMobile={isMobile}
        />
      )}
      <StatusBar
        camera={camera}
        shaderMode={shaderMode}
        isMobile={isMobile}
        dataStatus={{
          flights: flights.length,
          satellites: satellites.length,
          earthquakes: earthquakes.length,
          cctv: cctvTotal,
          ships: ships.length,
        }}
      />
      <AudioToggle muted={audio.muted} onToggle={audio.toggleMute} isMobile={isMobile} />

      {/* Zone detail panel — shown on zone click */}
      {selectedZoneId && (
        <ZoneDetailPanel
          zoneId={selectedZoneId}
          onClose={() => setSelectedZoneId(null)}
        />
      )}

      {/* INTERPOL person detail panel */}
      {selectedPerson && (
        <div style={{
          position: 'fixed', bottom: '80px', left: '50%', transform: 'translateX(-50%)',
          background: '#060812', border: '1px solid rgba(220,38,38,0.4)', borderRadius: '4px',
          padding: '12px 16px', zIndex: 60, width: '460px', maxWidth: '95vw',
          boxShadow: '0 0 40px rgba(220,38,38,0.2)',
        }}>
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <span style={{ color: '#ef4444', fontSize: '10px', fontFamily: 'monospace', fontWeight: 700, letterSpacing: '0.12em' }}>
              ⚠ INTERPOL RED NOTICE — WANTED PERSON
            </span>
            <button onClick={() => setSelectedPerson(null)} style={{ color: '#6b7280', fontSize: '12px', cursor: 'pointer', background: 'none', border: 'none' }}>✕</button>
          </div>

          {/* Body: photo + info side by side */}
          <div style={{ display: 'flex', gap: '12px' }}>
            {/* Photo */}
            <div style={{
              width: '90px', height: '110px', flexShrink: 0,
              border: '1px solid rgba(220,38,38,0.3)', borderRadius: '2px',
              background: '#0d1117', overflow: 'hidden', position: 'relative',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              {selectedPerson.thumbnail ? (
                <img
                  src={`/api/persons/photo?url=${encodeURIComponent(selectedPerson.thumbnail)}`}
                  alt="Subject photo"
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                />
              ) : (
                <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="rgba(220,38,38,0.3)" strokeWidth="1.5">
                  <circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/>
                </svg>
              )}
              <div style={{
                position: 'absolute', bottom: 0, left: 0, right: 0,
                background: 'rgba(220,38,38,0.15)', textAlign: 'center',
                fontSize: '7px', fontFamily: 'monospace', color: '#ef4444', padding: '2px',
              }}>SUBJECT PHOTO</div>
            </div>

            {/* Info */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ color: '#f9fafb', fontSize: '14px', fontFamily: 'monospace', fontWeight: 700, marginBottom: '6px', wordBreak: 'break-word' }}>
                {selectedPerson.forename || selectedPerson.surname
                  ? `${selectedPerson.forename} ${selectedPerson.surname}`.trim()
                  : selectedPerson.name || 'IDENTITY UNKNOWN'}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                {selectedPerson.dob && (
                  <div style={{ color: '#9ca3af', fontSize: '10px', fontFamily: 'monospace' }}>
                    <span style={{ color: '#6b7280' }}>DOB  </span>{selectedPerson.dob}
                  </div>
                )}
                <div style={{ color: '#9ca3af', fontSize: '10px', fontFamily: 'monospace' }}>
                  <span style={{ color: '#6b7280' }}>SEX  </span>
                  {selectedPerson.sex === 'M' ? 'MALE' : selectedPerson.sex === 'F' ? 'FEMALE' : 'UNKNOWN'}
                </div>
                {selectedPerson.nationalities.length > 0 && (
                  <div style={{ color: '#9ca3af', fontSize: '10px', fontFamily: 'monospace' }}>
                    <span style={{ color: '#6b7280' }}>NAT  </span>{selectedPerson.nationalities.join(' / ')}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Estimated location block */}
          <div style={{
            marginTop: '10px', padding: '6px 8px',
            border: '1px solid rgba(220,38,38,0.2)', borderRadius: '2px',
            background: 'rgba(220,38,38,0.04)',
          }}>
            <div style={{ color: '#ef4444', fontSize: '9px', fontFamily: 'monospace', fontWeight: 700, marginBottom: '3px', letterSpacing: '0.08em' }}>
              ◎ ESTIMATED LOCATION
            </div>
            <div style={{ color: '#9ca3af', fontSize: '10px', fontFamily: 'monospace' }}>
              {selectedPerson.latitude.toFixed(3)}°{selectedPerson.latitude >= 0 ? 'N' : 'S'} / {selectedPerson.longitude.toFixed(3)}°{selectedPerson.longitude >= 0 ? 'E' : 'W'}
              <span style={{ color: '#4b5563', marginLeft: '8px' }}>±400km CONFIDENCE RADIUS</span>
            </div>
            <div style={{ color: '#6b7280', fontSize: '9px', fontFamily: 'monospace', marginTop: '2px' }}>
              BASED ON LAST KNOWN NATIONALITY — NOT CONFIRMED
            </div>
          </div>

          {/* Charges */}
          {selectedPerson.charges && (
            <div style={{ marginTop: '8px', color: '#fca5a5', fontSize: '10px', fontFamily: 'monospace', borderTop: '1px solid rgba(220,38,38,0.15)', paddingTop: '8px' }}>
              <span style={{ color: '#6b7280' }}>CHARGES: </span>{selectedPerson.charges}
            </div>
          )}

          <div style={{ marginTop: '6px', color: '#374151', fontSize: '8px', fontFamily: 'monospace', display: 'flex', justifyContent: 'space-between' }}>
            <span>SOURCE: INTERPOL PUBLIC RED NOTICES DATABASE</span>
            <span>{new Date().toUTCString().slice(0, 16)} UTC</span>
          </div>
        </div>
      )}

      {/* Military base detail panel */}
      {selectedBase && (
        <div style={{
          position: 'fixed', bottom: '80px', left: '50%', transform: 'translateX(-50%)',
          background: '#060812', border: `1px solid ${selectedBase.alliance === 'RUS' ? 'rgba(239,68,68,0.5)' : selectedBase.alliance === 'CHN' ? 'rgba(245,158,11,0.5)' : 'rgba(34,211,238,0.4)'}`,
          borderRadius: '4px', padding: '12px 16px', zIndex: 60, width: '460px', maxWidth: '95vw',
          boxShadow: '0 0 40px rgba(0,0,0,0.6)',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '10px' }}>
            <div>
              <div style={{ color: '#22d3ee', fontSize: '9px', fontFamily: 'monospace', fontWeight: 700, letterSpacing: '0.12em', marginBottom: '4px' }}>
                ◈ MILITARY INSTALLATION — {selectedBase.alliance}
              </div>
              <div style={{ color: '#f9fafb', fontSize: '14px', fontFamily: 'monospace', fontWeight: 700 }}>
                {selectedBase.name}
              </div>
            </div>
            <button onClick={() => setSelectedBase(null)} style={{ color: '#6b7280', fontSize: '12px', cursor: 'pointer', background: 'none', border: 'none', marginLeft: '8px' }}>✕</button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 16px', marginBottom: '8px' }}>
            {[
              ['COUNTRY', selectedBase.country],
              ['TYPE', selectedBase.type.toUpperCase()],
              ['LAT', `${selectedBase.lat.toFixed(4)}°`],
              ['LON', `${selectedBase.lon.toFixed(4)}°`],
            ].map(([k, v]) => (
              <div key={k} style={{ color: '#9ca3af', fontSize: '10px', fontFamily: 'monospace' }}>
                <span style={{ color: '#6b7280' }}>{k}  </span>{v}
              </div>
            ))}
          </div>
          {selectedBase.notes && (
            <div style={{ color: '#d1d5db', fontSize: '10px', fontFamily: 'monospace', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '8px' }}>
              {selectedBase.notes}
            </div>
          )}
          <div style={{ marginTop: '8px', color: '#374151', fontSize: '8px', fontFamily: 'monospace', display: 'flex', justifyContent: 'space-between' }}>
            <span>SOURCE: OPEN-SOURCE MILITARY INTELLIGENCE DATABASE</span>
            <span>{new Date().toUTCString().slice(0, 16)} UTC</span>
          </div>
        </div>
      )}

      {/* Location Search */}
      {!isMobile && (
        <div style={{ position: 'fixed', top: '12px', right: '60px', zIndex: 50 }}>
          <LocationSearch
            onFlyTo={(lat, lon) => {
              const viewer = viewerRef.current;
              if (!viewer || viewer.isDestroyed()) return;
              viewer.camera.flyTo({
                destination: Cartesian3.fromDegrees(lon, lat, 200_000),
                duration: 2,
              });
            }}
          />
        </div>
      )}

      {/* Intelligence Center toggle button */}
      <button
        onClick={() => setShowIntelPanel((p) => !p)}
        className={`fixed top-4 left-1/2 -translate-x-1/2 px-3 py-1 text-xs font-mono border rounded transition z-50 ${
          showIntelPanel
            ? 'bg-cyan-500/30 border-cyan-400 text-cyan-200'
            : 'bg-black/60 border-cyan-500/40 text-cyan-400 hover:border-cyan-400'
        }`}
      >
        ◉ INTEL CENTER
      </button>

      {/* Intelligence Panel — search, AI analysis */}
      {showIntelPanel && (
        <div className="fixed top-12 left-1/2 -translate-x-1/2 w-80 z-50">
          <IntelligencePanel
            ships={ships.map((s) => ({
              id: String(s.mmsi),
              type: 'ship' as const,
              name: s.name || `MMSI-${s.mmsi}`,
              latitude: s.latitude,
              longitude: s.longitude,
              heading: s.heading ?? undefined,
              speed: s.sog,
              country: s.country ?? undefined,
            }))}
            flights={flights.map((f) => ({
              id: f.icao24,
              type: 'flight' as const,
              name: f.callsign || f.icao24,
              latitude: f.latitude,
              longitude: f.longitude,
              heading: f.heading ?? undefined,
              speed: f.velocity ?? undefined,
              country: f.country,
            }))}
          />
        </div>
      )}
    </div>
  );
}

export default App;
