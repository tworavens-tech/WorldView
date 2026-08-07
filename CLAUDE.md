# CLAUDE.md â€” WorldView Project Guide

## Project Overview

WorldView is a real-time tactical intelligence dashboard built on a 3D CesiumJS globe. It overlays live data feeds â€” flights, satellites, earthquakes, traffic, CCTV cameras, ships, conflict zones, fires, and natural events â€” onto an interactive Earth with a military/tactical UI aesthetic.

**Tech stack:** React 19 + TypeScript + Vite 7 + CesiumJS (via Resium) + Tailwind CSS v4 + Express 5 backend proxy + WebSocket.

## Quick Commands

```bash
npm run dev:server   # Backend only (port 3001) â€” MUST use this, not bare node
npm run dev          # Vite frontend (port 5173)
npm run dev:all      # Both simultaneously
npm run build        # Production build
```

**Critical:** Always start server with `npm run dev:server` (uses `--env-file=server/.env`). Bare `node server/index.js` won't load env vars.

## Repository Structure

```
worldview/
â”œâ”€â”€ server/
â”‚   â”œâ”€â”€ index.js          # ALL backend routes, WebSocket, caching (node-cache)
â”‚   â”œâ”€â”€ .env              # Server secrets (see Environment Variables below)
â”‚   â””â”€â”€ data/sydneyRoads.js
â”œâ”€â”€ src/
â”‚   â”œâ”€â”€ App.tsx           # Root: all state, hooks, layer composition
â”‚   â”œâ”€â”€ components/
â”‚   â”‚   â”œâ”€â”€ globe/
â”‚   â”‚   â”‚   â”œâ”€â”€ GlobeViewer.tsx        # CesiumJS viewer wrapper
â”‚   â”‚   â”‚   â””â”€â”€ EntityClickHandler.tsx # Click detection: flights/CCTV/zones
â”‚   â”‚   â”œâ”€â”€ layers/
â”‚   â”‚   â”‚   â”œâ”€â”€ CCTVLayer.tsx          # BillboardCollection (imperative)
â”‚   â”‚   â”‚   â”œâ”€â”€ ConflictEventsLayer.tsx # ACLED/ReliefWeb PointPrimitiveCollection
â”‚   â”‚   â”‚   â”œâ”€â”€ EarthquakeLayer.tsx    # Pulsing Resium entities
â”‚   â”‚   â”‚   â”œâ”€â”€ FireLayer.tsx          # NASA FIRMS PointPrimitiveCollection
â”‚   â”‚   â”‚   â”œâ”€â”€ FlightLayer.tsx        # 27K+ aircraft, dead-reckoning, 60fps
â”‚   â”‚   â”‚   â”œâ”€â”€ HeatmapLayer.tsx       # Density heatmap overlay
â”‚   â”‚   â”‚   â”œâ”€â”€ MilitaryLayer.tsx      # Military aircraft (hex-range filtered)
â”‚   â”‚   â”‚   â”œâ”€â”€ NaturalEventsLayer.tsx # NASA EONET BillboardCollection
â”‚   â”‚   â”‚   â”œâ”€â”€ SatelliteLayer.tsx     # SGP4 TLE propagation
â”‚   â”‚   â”‚   â”œâ”€â”€ ShipLayer.tsx          # AIS vessel markers
â”‚   â”‚   â”‚   â”œâ”€â”€ TrafficLayer.tsx       # OSM roads + animated vehicle particles
â”‚   â”‚   â”‚   â””â”€â”€ ZonesLayer.tsx         # Conflict/exclusion zones (polygons+circles)
â”‚   â”‚   â””â”€â”€ ui/
â”‚   â”‚       â”œâ”€â”€ AudioToggle.tsx        # ðŸ”Š/ðŸ”‡ mute button (bottom-right)
â”‚   â”‚       â”œâ”€â”€ CCTVPanel.tsx          # Camera grid + live preview
â”‚   â”‚       â”œâ”€â”€ Crosshair.tsx          # SVG centre crosshair
â”‚   â”‚       â”œâ”€â”€ FilmGrain.tsx          # Grain overlay effect
â”‚   â”‚       â”œâ”€â”€ GroqChat.tsx           # â¬¡ Floating AI chat (Groq llama-3.3-70b)
â”‚   â”‚       â”œâ”€â”€ IntelFeed.tsx          # Right-side scrolling event feed
â”‚   â”‚       â”œâ”€â”€ IntelligencePanel.tsx  # Intel Center modal (search + AI analyst)
â”‚   â”‚       â”œâ”€â”€ MobileModal.tsx        # Mobile layout modal
â”‚   â”‚       â”œâ”€â”€ OperationsPanel.tsx    # Left panel: layers, shaders, filters
â”‚   â”‚       â”œâ”€â”€ SpaceWeatherBar.tsx    # Top bar: Kp, Bz, solar wind, GPS risk
â”‚   â”‚       â”œâ”€â”€ SplashScreen.tsx       # Boot animation
â”‚   â”‚       â”œâ”€â”€ StatusBar.tsx          # Bottom bar: coords, UTC, data counts
â”‚   â”‚       â”œâ”€â”€ TrackedEntityPanel.tsx # Entity lock-on detail panel
â”‚   â”‚       â””â”€â”€ ZoneDetailPanel.tsx    # Zone click â†’ recent events + frontline
â”‚   â”œâ”€â”€ data/
â”‚   â”‚   â”œâ”€â”€ airports.ts   # IATA â†’ coordinates lookup
â”‚   â”‚   â””â”€â”€ zones.ts      # Conflict/exclusion zone definitions (with recentEvents + frontlineNote)
â”‚   â”œâ”€â”€ hooks/
â”‚   â”‚   â”œâ”€â”€ useAudio.ts         # Sound effects system
â”‚   â”‚   â”œâ”€â”€ useCameras.ts       # CCTV aggregation (28 sources)
â”‚   â”‚   â”œâ”€â”€ useEarthquakes.ts   # USGS polling
â”‚   â”‚   â”œâ”€â”€ useFlights.ts       # FR24 global flights
â”‚   â”‚   â”œâ”€â”€ useFlightsLive.ts   # adsb.fi regional high-freq
â”‚   â”‚   â”œâ”€â”€ useGeolocation.ts   # Browser GPS + IP fallback
â”‚   â”‚   â”œâ”€â”€ useIntelAI.ts       # AI threat analysis (Groq)
â”‚   â”‚   â”œâ”€â”€ useIntelBots.ts     # 8 background polling bots (GDACS/WHO/NOAA/etc)
â”‚   â”‚   â”œâ”€â”€ useIsMobile.ts      # Responsive breakpoint
â”‚   â”‚   â”œâ”€â”€ useMilitary.ts      # Military aircraft filtering
â”‚   â”‚   â”œâ”€â”€ useSatellites.ts    # TLE + SGP4
â”‚   â”‚   â”œâ”€â”€ useShips.ts         # AIS vessel polling
â”‚   â”‚   â”œâ”€â”€ useSurveillance.ts  # EONET/FIRMS/ACLED/spaceweather aggregation
â”‚   â”‚   â””â”€â”€ useTraffic.ts       # OSM road network + vehicle animation
â”‚   â”œâ”€â”€ shaders/postprocess.ts  # GLSL: CRT, NVG, FLIR post-processing
â”‚   â””â”€â”€ types/camera.ts         # CameraFeed, CameraSource, CameraMeta
â”œâ”€â”€ .env                  # Client-side: VITE_GOOGLE_API_KEY, VITE_CESIUM_ION_TOKEN
â”œâ”€â”€ package.json
â”œâ”€â”€ vite.config.ts        # Vite + /api proxy â†’ :3001
â””â”€â”€ tsconfig*.json
```

## Environment Variables

### `server/.env`
```
AISSTREAM_API_KEY=YOUR_AISSTREAM_API_KEY_HERE
WINDY_API_KEY=YOUR_WINDY_API_KEY_HERE
NASA_FIRMS_MAP_KEY=YOUR_NASA_FIRMS_MAP_KEY_HERE
OPENSKY_CLIENT_ID=YOUR_OPENSKY_CLIENT_ID_HERE
OPENSKY_CLIENT_SECRET=YOUR_OPENSKY_CLIENT_SECRET_HERE
GROQ_API_KEY=YOUR_GROQ_API_KEY_HERE
ACLED_API_KEY=          # empty — using ReliefWeb fallback
ACLED_EMAIL=            # empty
N2YO_API_KEY=           # empty
```

### `.env` (client-side)
```
VITE_GOOGLE_API_KEY=...
VITE_CESIUM_ION_TOKEN=...
```

## All Backend API Endpoints (`server/index.js`)

| Endpoint | Method | Description |
|---|---|---|
| `/api/earthquakes` | GET | USGS seismic data |
| `/api/satellites` | GET | TLE satellite data |
| `/api/traffic/roads` | GET | OSM road network |
| `/api/cctv` | GET | Aggregated cameras (28 sources, ?country=XX) |
| `/api/cctv/image` | GET | Image proxy (CORS bypass) |
| `/api/geolocation` | GET | IP geolocation |
| `/api/zones` | GET | Conflict zone definitions |
| `/api/ships` | GET | AIS vessels (?moving=1) |
| `/api/ships/regional` | GET | Regional AIS burst |
| `/api/military` | GET | Military aircraft |
| `/api/events/natural` | GET | NASA EONET |
| `/api/events/fires` | GET | NASA FIRMS |
| `/api/events/conflicts` | GET | GDELT conflict news |
| `/api/events/seismic` | GET | EMSC earthquakes |
| `/api/events/spaceweather` | GET | NOAA space weather |
| `/api/events/maritime` | GET | Maritime advisories |
| `/api/events/acled` | GET | ACLED (falls back to ReliefWeb) |
| `/api/ai/analyze` | POST | Groq AI entity analysis |
| `/api/chat` | POST | Groq multi-turn chat |
| `/api/intel/gdacs` | GET | GDACS disaster alerts (RSS) |
| `/api/intel/who` | GET | WHO disease outbreaks (RSS) |
| `/api/intel/noaa-storms` | GET | NOAA hurricane center (RSS) |
| `/api/health` | GET | Health check |

## CCTV Sources (28 total)

TfL (GB), Austin TX (US), NSW (AU), NYC DOT (US), Singapore LTA (SG), Windy webcams (multi), German Autobahn (DE ~600), Finland Digitraffic (FI ~900), Norway Vegvesen (NO), Sweden Trafikverket (SE), WSDOT Washington (US), BC Ministry (CA), Alberta 511 (CA), Ontario 511 (CA), Michigan 511 (US), Minnesota 511 (US), Iowa 511 (US), Georgia 511 (US), Florida 511 (US), Tennessee 511 (US), Virginia 511 (US), Colorado CoTrip (US), Oregon TripCheck (US), NZTA New Zealand (NZ), Queensland TMR (AU), Taiwan TISVCLOUD (TW), Maryland SHA (US)

## Ship Sources

1. **AISStream.io** (WebSocket burst, 25s, global) â€” primary, has API key
2. **BarentsWatch** (REST, Norwegian/Arctic waters, free, no key)
Both run in parallel, merged by MMSI.

## Intel Bot Network (`useIntelBots.ts`) â€” 8 bots

| Bot | Source | Interval |
|---|---|---|
| USGS Seismic | `/api/earthquakes` | 30s |
| GDACS Disasters | `/api/intel/gdacs` | 60s |
| NOAA Storms | `/api/intel/noaa-storms` | 60s |
| Space Weather | `/api/events/spaceweather` | 60s |
| NASA FIRMS | `/api/events/fires` | 120s |
| NASA EONET | `/api/events/natural` | 120s |
| ACLED Conflicts | `/api/events/acled` | 300s |
| WHO Outbreaks | `/api/intel/who` | 300s |

## UI Layout

```
â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
â”‚  â˜€ SPACE WEATHER BAR (Kp / Bz / Solar wind / GPS risk) â”‚ â† top
â”œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¤
â”‚ OPERATIONSâ”‚                              â”‚  INTEL FEED  â”‚
â”‚  (left   â”‚        3D GLOBE              â”‚  (right panel)â”‚
â”‚  panel)  â”‚                              â”‚               â”‚
â”‚          â”‚                              â”‚  CCTV PANEL   â”‚
â”‚          â”‚                              â”‚  (below feed) â”‚
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¤
â”‚  STATUS BAR (lat/lon/alt, UTC, ACFT/SATS/SEIS counts)  â”‚ â† bottom
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜

Bottom-right buttons (above status bar, right edge):
  bottom:108px  [X/8 BOTS indicator]
  bottom: 68px  [â¬¡ Groq Chat button]
  bottom: 36px  [ðŸ”Š/ðŸ”‡ AudioToggle mute button]
```

## Zone System (`src/data/zones.ts`)

Zones have `geometry: { kind: 'polygon'|'circle', ... }` and optional `recentEvents[]` + `frontlineNote`. Clicking a zone label (named `zone:<id>`) opens `ZoneDetailPanel`.

## Known Issues / TODO

- **GroqChat button hidden** â€” the â¬¡ button at bottom-right (bottom:68px) is behind the CCTV panel when it's open. Fix: add z-index or reposition.
- **Intel Feed not clickable** â€” items don't fly to location yet. TODO: parse lat/lon from feed items and call viewer.camera.flyTo().
- **Location search** â€” not implemented yet. TODO: geocoding input box (Nominatim/Google).
- **Traffic not loading** â€” Overpass API rate-limit issue. Check `/api/traffic/roads` endpoint.
- **AI analysis slow** â€” Groq llama-3.3-70b is fast but the endpoint at `/api/ai/analyze` might have a bug. Check for duplicate route registration.

## Architecture Decisions

- **Imperative Cesium rendering** â€” FlightLayer, CCTVLayer, FireLayer, NaturalEventsLayer, ConflictEventsLayer, ShipLayer bypass Resium and use raw Cesium primitive collections for 60fps with 27K+ entities.
- **Backend proxy** â€” All external API calls through Express to hide credentials and cache (node-cache).
- **Dead-reckoning** â€” FlightLayer extrapolates positions between 30s updates using heading+velocity.
- **SGP4** â€” Satellites use TLE + satellite.js, not pre-computed paths.
- **Zone click detection** â€” Entities named `zone:<id>` trigger ZoneDetailPanel via EntityClickHandler â†’ GlobeViewer â†’ App.tsx.
- **Bot stagger** â€” useIntelBots staggers initial runs by 2s each to avoid thundering herd.
- **AIS merge** â€” Ship data merged by MMSI map; BarentsWatch supplements AISStream.
- **ACLED fallback** â€” When no ACLED credentials, `/api/events/acled` auto-falls back to UN ReliefWeb.
- **Groq model** â€” `llama-3.3-70b-versatile` (previous `llama3-8b-8192` was decommissioned).
- **Duplicate endpoint bug** â€” Old `simulateAIAnalysis()` endpoint was blocking Groq; removed. Watch for this pattern.

## Coding Conventions

- TypeScript strict (`noUnusedLocals`, `noUnusedParameters`)
- Functional React only, hooks everywhere
- `useCallback`/`useMemo` for Cesium render loop stability
- `CallbackProperty` for smooth entity position tracking
- Imperative refs for layer primitive collections
- No comments unless WHY is non-obvious
- Server: plain ESM JS, no TypeScript
