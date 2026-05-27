# CLAUDE.md — WorldView Project Guide

## Project Overview

WorldView is a real-time tactical intelligence dashboard built on a 3D CesiumJS globe. It overlays live data feeds — flights, satellites, earthquakes, traffic, CCTV cameras, ships, conflict zones, fires, and natural events — onto an interactive Earth with a military/tactical UI aesthetic.

**Tech stack:** React 19 + TypeScript + Vite 7 + CesiumJS (via Resium) + Tailwind CSS v4 + Express 5 backend proxy + WebSocket.

## Quick Commands

```bash
npm run dev:server   # Backend only (port 3001) — MUST use this, not bare node
npm run dev          # Vite frontend (port 5173)
npm run dev:all      # Both simultaneously
npm run build        # Production build
```

**Critical:** Always start server with `npm run dev:server` (uses `--env-file=server/.env`). Bare `node server/index.js` won't load env vars.

## Repository Structure

```
worldview/
├── server/
│   ├── index.js          # ALL backend routes, WebSocket, caching (node-cache)
│   ├── .env              # Server secrets (see Environment Variables below)
│   └── data/sydneyRoads.js
├── src/
│   ├── App.tsx           # Root: all state, hooks, layer composition
│   ├── components/
│   │   ├── globe/
│   │   │   ├── GlobeViewer.tsx        # CesiumJS viewer wrapper
│   │   │   └── EntityClickHandler.tsx # Click detection: flights/CCTV/zones
│   │   ├── layers/
│   │   │   ├── CCTVLayer.tsx          # BillboardCollection (imperative)
│   │   │   ├── ConflictEventsLayer.tsx # ACLED/ReliefWeb PointPrimitiveCollection
│   │   │   ├── EarthquakeLayer.tsx    # Pulsing Resium entities
│   │   │   ├── FireLayer.tsx          # NASA FIRMS PointPrimitiveCollection
│   │   │   ├── FlightLayer.tsx        # 27K+ aircraft, dead-reckoning, 60fps
│   │   │   ├── HeatmapLayer.tsx       # Density heatmap overlay
│   │   │   ├── MilitaryLayer.tsx      # Military aircraft (hex-range filtered)
│   │   │   ├── NaturalEventsLayer.tsx # NASA EONET BillboardCollection
│   │   │   ├── SatelliteLayer.tsx     # SGP4 TLE propagation
│   │   │   ├── ShipLayer.tsx          # AIS vessel markers
│   │   │   ├── TrafficLayer.tsx       # OSM roads + animated vehicle particles
│   │   │   └── ZonesLayer.tsx         # Conflict/exclusion zones (polygons+circles)
│   │   └── ui/
│   │       ├── AudioToggle.tsx        # 🔊/🔇 mute button (bottom-right)
│   │       ├── CCTVPanel.tsx          # Camera grid + live preview
│   │       ├── Crosshair.tsx          # SVG centre crosshair
│   │       ├── FilmGrain.tsx          # Grain overlay effect
│   │       ├── GroqChat.tsx           # ⬡ Floating AI chat (Groq llama-3.3-70b)
│   │       ├── IntelFeed.tsx          # Right-side scrolling event feed
│   │       ├── IntelligencePanel.tsx  # Intel Center modal (search + AI analyst)
│   │       ├── MobileModal.tsx        # Mobile layout modal
│   │       ├── OperationsPanel.tsx    # Left panel: layers, shaders, filters
│   │       ├── SpaceWeatherBar.tsx    # Top bar: Kp, Bz, solar wind, GPS risk
│   │       ├── SplashScreen.tsx       # Boot animation
│   │       ├── StatusBar.tsx          # Bottom bar: coords, UTC, data counts
│   │       ├── TrackedEntityPanel.tsx # Entity lock-on detail panel
│   │       └── ZoneDetailPanel.tsx    # Zone click → recent events + frontline
│   ├── data/
│   │   ├── airports.ts   # IATA → coordinates lookup
│   │   └── zones.ts      # Conflict/exclusion zone definitions (with recentEvents + frontlineNote)
│   ├── hooks/
│   │   ├── useAudio.ts         # Sound effects system
│   │   ├── useCameras.ts       # CCTV aggregation (28 sources)
│   │   ├── useEarthquakes.ts   # USGS polling
│   │   ├── useFlights.ts       # FR24 global flights
│   │   ├── useFlightsLive.ts   # adsb.fi regional high-freq
│   │   ├── useGeolocation.ts   # Browser GPS + IP fallback
│   │   ├── useIntelAI.ts       # AI threat analysis (Groq)
│   │   ├── useIntelBots.ts     # 8 background polling bots (GDACS/WHO/NOAA/etc)
│   │   ├── useIsMobile.ts      # Responsive breakpoint
│   │   ├── useMilitary.ts      # Military aircraft filtering
│   │   ├── useSatellites.ts    # TLE + SGP4
│   │   ├── useShips.ts         # AIS vessel polling
│   │   ├── useSurveillance.ts  # EONET/FIRMS/ACLED/spaceweather aggregation
│   │   └── useTraffic.ts       # OSM road network + vehicle animation
│   ├── shaders/postprocess.ts  # GLSL: CRT, NVG, FLIR post-processing
│   └── types/camera.ts         # CameraFeed, CameraSource, CameraMeta
├── .env                  # Client-side: VITE_GOOGLE_API_KEY, VITE_CESIUM_ION_TOKEN
├── package.json
├── vite.config.ts        # Vite + /api proxy → :3001
└── tsconfig*.json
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

1. **AISStream.io** (WebSocket burst, 25s, global) — primary, has API key
2. **BarentsWatch** (REST, Norwegian/Arctic waters, free, no key)
Both run in parallel, merged by MMSI.

## Intel Bot Network (`useIntelBots.ts`) — 8 bots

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
┌─────────────────────────────────────────────────────────┐
│  ☀ SPACE WEATHER BAR (Kp / Bz / Solar wind / GPS risk) │ ← top
├──────────┬──────────────────────────────┬───────────────┤
│ OPERATIONS│                              │  INTEL FEED  │
│  (left   │        3D GLOBE              │  (right panel)│
│  panel)  │                              │               │
│          │                              │  CCTV PANEL   │
│          │                              │  (below feed) │
└──────────┴──────────────────────────────┴───────────────┤
│  STATUS BAR (lat/lon/alt, UTC, ACFT/SATS/SEIS counts)  │ ← bottom
└─────────────────────────────────────────────────────────┘

Bottom-right buttons (above status bar, right edge):
  bottom:108px  [X/8 BOTS indicator]
  bottom: 68px  [⬡ Groq Chat button]
  bottom: 36px  [🔊/🔇 AudioToggle mute button]
```

## Zone System (`src/data/zones.ts`)

Zones have `geometry: { kind: 'polygon'|'circle', ... }` and optional `recentEvents[]` + `frontlineNote`. Clicking a zone label (named `zone:<id>`) opens `ZoneDetailPanel`.

## Known Issues / TODO

- **GroqChat button hidden** — the ⬡ button at bottom-right (bottom:68px) is behind the CCTV panel when it's open. Fix: add z-index or reposition.
- **Intel Feed not clickable** — items don't fly to location yet. TODO: parse lat/lon from feed items and call viewer.camera.flyTo().
- **Location search** — not implemented yet. TODO: geocoding input box (Nominatim/Google).
- **Traffic not loading** — Overpass API rate-limit issue. Check `/api/traffic/roads` endpoint.
- **AI analysis slow** — Groq llama-3.3-70b is fast but the endpoint at `/api/ai/analyze` might have a bug. Check for duplicate route registration.

## Architecture Decisions

- **Imperative Cesium rendering** — FlightLayer, CCTVLayer, FireLayer, NaturalEventsLayer, ConflictEventsLayer, ShipLayer bypass Resium and use raw Cesium primitive collections for 60fps with 27K+ entities.
- **Backend proxy** — All external API calls through Express to hide credentials and cache (node-cache).
- **Dead-reckoning** — FlightLayer extrapolates positions between 30s updates using heading+velocity.
- **SGP4** — Satellites use TLE + satellite.js, not pre-computed paths.
- **Zone click detection** — Entities named `zone:<id>` trigger ZoneDetailPanel via EntityClickHandler → GlobeViewer → App.tsx.
- **Bot stagger** — useIntelBots staggers initial runs by 2s each to avoid thundering herd.
- **AIS merge** — Ship data merged by MMSI map; BarentsWatch supplements AISStream.
- **ACLED fallback** — When no ACLED credentials, `/api/events/acled` auto-falls back to UN ReliefWeb.
- **Groq model** — `llama-3.3-70b-versatile` (previous `llama3-8b-8192` was decommissioned).
- **Duplicate endpoint bug** — Old `simulateAIAnalysis()` endpoint was blocking Groq; removed. Watch for this pattern.

## Coding Conventions

- TypeScript strict (`noUnusedLocals`, `noUnusedParameters`)
- Functional React only, hooks everywhere
- `useCallback`/`useMemo` for Cesium render loop stability
- `CallbackProperty` for smooth entity position tracking
- Imperative refs for layer primitive collections
- No comments unless WHY is non-obvious
- Server: plain ESM JS, no TypeScript
