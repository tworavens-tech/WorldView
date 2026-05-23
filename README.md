#  WORLDVIEW — Tactical Intelligence Dashboard

A real-time 3D global intelligence dashboard built on CesiumJS. Track flights, ships, earthquakes, satellites, traffic, and live CCTV feeds — all on an interactive globe with optional post‑processing shaders (CRT, NVG, FLIR).

<p align="center">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript" alt="TypeScript" />
  <img src="https://img.shields.io/badge/CesiumJS-1.138-6CADDF?logo=cesium" alt="CesiumJS" />
  <img src="https://img.shields.io/badge/Vite-7-646CFF?logo=vite" alt="Vite" />
  <img src="https://img.shields.io/badge/Tailwind-4-38BDF8?logo=tailwindcss" alt="Tailwind" />
  <img src="https://img.shields.io/badge/Express-5-000000?logo=express" alt="Express" />
</p>

---

##  Quick Start (Zero API Keys)

```bash
# 1. Clone
git clone https://github.com/YOUR_USERNAME/worldview.git
cd worldview

# 2. Install
npm install

# 3.  START ─ works out of the box with OSM + free data sources
npm run start

# → Opens http://localhost:3001 in your browser automatically
```

**No `.env` file needed.** By default WorldView uses:
- **OpenStreetMap** imagery (no API key required)
- **FlightRadar24** + **adsb.fi** (free, no key)
- **USGS** earthquakes (free)
- **CelesTrak** satellites (free TLE data)
- **OpenStreetMap Overpass** traffic roads (free, rate‑limited)
- **NASA EONET** natural events (free)
- **ACLED/ReliefWeb** conflicts (free)
- **NASA FIRMS** fire hotspots (free with `MAP_KEY`, optional)
- **Space Weather** (NOAA, free)

---

##  Optional: Supercharge with API Keys

Want 3D photorealistic terrain, ship AIS data, or extra CCTV feeds? Add keys to `.env` and `server/.env`:

```bash
cp .env.example .env
cp server/.env.example server/.env
```

| Layer | Variable | Where to get it |
|---|---|---|
| 🗺️ **Google 3D Tiles** | `VITE_GOOGLE_API_KEY` | [Google Cloud → Map Tiles API](https://console.cloud.google.com/google/maps-apis) (US$200/mo free tier) |
| 🛰️ **Cesium Ion terrain** | `VITE_CESIUM_ION_TOKEN` | [ion.cesium.com](https://ion.cesium.com/tokens) (free tier) |
| 🚢 **AIS Ship tracking** | `AISSTREAM_API_KEY` | [aisstream.io](https://aisstream.io/) (free) |
| 📹 **NSW CCTV** | `NSW_TRANSPORT_API_KEY` | [opendata.transport.nsw.gov.au](https://opendata.transport.nsw.gov.au/) |
| 🔥 **NASA FIRMS fires** | `NASA_FIRMS_MAP_KEY` | [firms.modaps.eosdis.nasa.gov](https://firms.modaps.eosdis.nasa.gov/api/area/) |
| ✈️ **OpenSky flights** | `OPENSKY_CLIENT_ID`<br>`OPENSKY_CLIENT_SECRET` | [opensky-network.org](https://opensky-network.org/) |
| 💬 **AI Chat** | `OLLAMA_URL` | Local Ollama or any OpenAI-compatible endpoint |

> **Security:** All keys live in `.env` files (already in `.gitignore`). The backend proxies every external API — **no credentials are ever shipped to the browser bundle.**

---

##  Commands

| Command | Purpose |
|---|---|
| `npm run start` | **One‑command start.** Builds the frontend, launches backend, opens browser. |
| `npm run dev:server` | Backend only (port 3001) during development |
| `npm run dev` | Vite dev server (port 5173) with HMR |
| `npm run build` | Production build → `dist/` |
| `npm run preview` | Preview production build locally |

---

##  Mobile Support

WorldView is fully usable on phones and tablets:
- Touch‑optimized camera controls (pinch‑zoom, two‑finger tilt)
- Reduced render resolution on mobile for smooth 60 fps
- Compact bottom‑sheet panels instead of desktop sidebars
- Safe‑area insets for notched devices
- Works as a **Progressive Web App** — add to home screen for fullscreen

---

##  Architecture

```
Browser (React 19 + CesiumJS + Tailwind)
        │
        ▼  /api/*  (REST + WebSocket)
Express Proxy (Node.js ESM, port 3001)
        │
        ├─► FlightRadar24 / adsb.fi / OpenSky
        ├─► USGS / NASA EONET / NASA FIRMS
        ├─► AISStream.io / MarineTraffic
        ├─► CelesTrak TLE / Overpass API
        └─► Local Ollama AI chat
```

---

##  Design System

| Token | Hex | Usage |
|---|---|---|
| `wv-black` | `#0A0A0A` | Background |
| `wv-cyan` | `#00D4FF` | Primary accent (flights) |
| `wv-green` | `#39FF14` | Satellites, success |
| `wv-amber` | `#FF9500` | Warnings, earthquakes |
| `wv-red` | `#FF3B30` | Errors, military, alerts |

---

##  License

MIT © Simon Eggert
