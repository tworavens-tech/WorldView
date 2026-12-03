/**
 * WorldView Backend Proxy Server
 *
 * Proxies external APIs (OpenSky, CelesTrak, USGS) to:
 * 1. Hide API credentials from the browser
 * 2. Cache responses to respect rate limits
 * 3. Push real-time updates via WebSocket
 *
 * Run: node server/index.js
 */

import 'dotenv/config';
import { setDefaultResultOrder } from 'dns';
setDefaultResultOrder('ipv4first');
import express from 'express';
import cors from 'cors';
import { WebSocketServer } from 'ws';
import NodeCache from 'node-cache';
import { createServer } from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { SYDNEY_ROADS } from './data/sydneyRoads.js';
import { BERLIN_ROADS } from './data/berlinRoads.js';
import { LONDON_ROADS } from './data/londonRoads.js';
import { TOKYO_ROADS } from './data/tokyoRoads.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
const PORT = process.env.PORT || 3001;
const DIST_DIR = path.join(__dirname, '..', 'dist');
const GOOGLE_SERVER_API_KEY = process.env.GOOGLE_SERVER_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';
const GROQ_API_KEY = process.env.GROQ_API_KEY || '';
const GROQ_MODEL = process.env.GROQ_MODEL || 'llama-3.1-8b-instant';
const WORLDVIEW_API_KEY = process.env.WORLDVIEW_API_KEY || '';
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen2.5:3b';
const OLLAMA_API_KEY = process.env.OLLAMA_API_KEY || '';      // chatbot key
const OLLAMA_BOT_KEY = process.env.OLLAMA_BOT_KEY || '';      // intel bots key
const OLLAMA_BOT_MODEL = process.env.OLLAMA_BOT_MODEL || OLLAMA_MODEL; // separate model for bots
const DISABLE_TIMEOUTS = process.env.WORLDVIEW_DISABLE_TIMEOUTS === '1';

function timeoutSignal(ms) {
  return AbortSignal.timeout(ms);
}

/**
 * Parse ACTION commands from AI replies.
 * Format: [[ACTION:flyTo|LAT|LON|ALT|HEADING|PITCH]]
 * Valid action types: flyTo, zoom, toggleLayer, setTime, trackEntity, highlightZone, sectorAnalysis
 */
function extractActions(text) {
  const actions = [];
  const regex = /\[\[ACTION:([^|\]]+)(?:\|([^\]]*))?\]\]/g;
  let m;
  while ((m = regex.exec(text)) !== null) {
    const type = m[1]?.trim();
    const args = (m[2] || '').split('|').map(s => s.trim());
    const action = { type };
    if (type === 'flyTo' && args.length >= 3) {
      action.lat = parseFloat(args[0]);
      action.lon = parseFloat(args[1]);
      action.altitude = parseFloat(args[2]);
      if (args[3]) action.heading = parseFloat(args[3]);
      if (args[4]) action.pitch = parseFloat(args[4]);
    } else if (type === 'zoom' && args.length >= 3) {
      action.lat = parseFloat(args[0]);
      action.lon = parseFloat(args[1]);
      action.altitude = parseFloat(args[2]);
    } else if (type === 'toggleLayer' && args[0]) {
      action.layer = args[0];
    } else if (type === 'setTime' && args[0]) {
      action.time = args[0];
    } else if (type === 'trackEntity' && args.length >= 2) {
      action.entityType = args[0];
      action.entityId = args[1];
    } else if (type === 'highlightZone' && args.length >= 3) {
      action.lat = parseFloat(args[0]);
      action.lon = parseFloat(args[1]);
      action.radiusKm = parseFloat(args[2]);
      if (args[3]) action.label = args[3];
    } else if (type === 'sectorAnalysis' && args.length >= 3) {
      action.lat = parseFloat(args[0]);
      action.lon = parseFloat(args[1]);
      action.radiusKm = parseFloat(args[2]);
    } else {
      action.args = args;
    }
    if (Object.keys(action).length > 1) {
      actions.push(action);
    }
  }
  return actions;
}

app.use(cors());
app.use(express.json());

// â”€â”€â”€ Optional API Key Protection â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// If WORLDVIEW_API_KEY is set, all /api/* routes require:
//   Header: x-api-key: <key>  OR  Authorization: Bearer <key>
// The built frontend (served below) is exempt — it's same-origin.
if (WORLDVIEW_API_KEY) {
  app.use('/api', (req, res, next) => {
    const header = req.headers['x-api-key'] || req.headers['authorization']?.replace('Bearer ', '');
    if (header === WORLDVIEW_API_KEY) return next();
    res.status(401).json({ error: 'Unauthorized — x-api-key header required' });
  });
  console.log('[AUTH] API key protection enabled');
}

// Fixed loopback-only integration point for RF-Mod-Sim. The browser cannot
// select a target URL or forward credentials through this route. It is placed
// after the optional /api authentication middleware so host policy applies.
app.get('/api/rfsim/snapshot', async (_req, res) => {
  try {
    const response = await fetch('http://127.0.0.1:8000/api/host/snapshot', {
      headers: { Accept: 'application/json' }, signal: timeoutSignal(120_000),
    });
    if (!response.ok) return res.status(502).json({ error: `RF simulation service returned ${response.status}` });
    const maximum = 18 * 1024 * 1024;
    const declared = Number(response.headers.get('content-length') || 0);
    if (Number.isFinite(declared) && declared > maximum) return res.status(502).json({ error: 'RF simulation snapshot exceeds 18 MiB' });
    const body = await response.arrayBuffer();
    if (body.byteLength > maximum) return res.status(502).json({ error: 'RF simulation snapshot exceeds 18 MiB' });
    return res.json(JSON.parse(new TextDecoder().decode(body)));
  } catch (error) {
    const detail = error instanceof Error ? error.name : 'request failed';
    return res.status(503).json({ error: `RF simulation service unavailable (${detail})` });
  }
});

// Serve built frontend (production)
import { existsSync } from 'fs';
if (existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  console.log('[STATIC] Serving built frontend from', DIST_DIR);
}

// â”€â”€â”€ Cache â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const cache = new NodeCache();

// â”€â”€â”€ OpenSky OAuth2 Token Management â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
let openskyToken = null;
let openskyTokenExpiry = 0;

async function getOpenSkyToken() {
  if (openskyToken && Date.now() < openskyTokenExpiry) {
    return openskyToken;
  }

  const clientId = process.env.OPENSKY_CLIENT_ID;
  const clientSecret = process.env.OPENSKY_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error('OpenSky credentials not configured');
  }

  const res = await fetch(
    'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
      }),
    }
  );

  if (!res.ok) throw new Error(`OpenSky token error: ${res.status}`);
  const data = await res.json();
  openskyToken = data.access_token;
  // Refresh 60s before expiry
  openskyTokenExpiry = Date.now() + (data.expires_in - 60) * 1000;
  return openskyToken;
}

// â”€â”€â”€ REST Endpoints â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/** GET /api/earthquakes */
app.get('/api/earthquakes', async (_req, res) => {
  try {
    const cached = cache.get('earthquakes');
    if (cached) return res.json(cached);

    const apiRes = await fetch(
      'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson',
      { signal: timeoutSignal(10000) }
    );
    if (!apiRes.ok) throw new Error(`USGS HTTP ${apiRes.status}`);
    const data = await apiRes.json();

    cache.set('earthquakes', data, 60); // Cache 60 seconds
    res.json(data);
  } catch (err) {
    console.error('Earthquakes error:', err.message);
    // Fallback: serve empty GeoJSON so frontend doesn't crash
    const fallback = {
      type: 'FeatureCollection',
      metadata: { title: 'USGS All Earthquakes, Past Day', generated: new Date().toISOString(), status: 200, api: '1.0.0', count: 0 },
      features: [],
      _error: err.message,
      _source: 'fallback',
    };
    res.json(fallback);
  }
});

/** GET /api/satellites â€” fetches multiple CelesTrak groups and merges TLE data */
app.get('/api/satellites', async (req, res) => {
  try {
    const cacheKey = 'satellites-tle-multi';
    const cached = cache.get(cacheKey);
    if (cached) {
      res.type('text/plain').send(cached);
      return;
    }

    const GROUPS = ['stations', 'weather', 'gps-ops', 'galileo', 'glonass-oper', 'military', 'iridium-NEXT', 'beidou'];

    const fetchGroup = async (group) => {
      try {
        const r = await fetch(
          `https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=TLE`,
          { headers: { 'User-Agent': 'WorldView/1.0', 'Accept': 'text/plain' }, signal: timeoutSignal(15000) }
        );
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return await r.text();
      } catch (e) {
        console.warn(`[SAT] Group "${group}" failed: ${e.message}`);
        return '';
      }
    };

    const results = await Promise.all(GROUPS.map(fetchGroup));

    // Merge and deduplicate by NORAD ID (line1 starts with "1 NNNNN")
    const seen = new Set();
    const lines = [];
    for (const block of results) {
      const blockLines = block.split('\n').map(l => l.trim()).filter(Boolean);
      for (let i = 0; i + 2 < blockLines.length; i += 3) {
        const name = blockLines[i];
        const l1 = blockLines[i + 1];
        const l2 = blockLines[i + 2];
        if (!l1.startsWith('1 ') || !l2.startsWith('2 ')) continue;
        const noradId = l1.slice(2, 7).trim();
        if (seen.has(noradId)) continue;
        seen.add(noradId);
        lines.push(name, l1, l2);
      }
    }

    const tleText = lines.join('\n');
    console.log(`[SAT] Merged ${seen.size} unique satellites from ${GROUPS.length} groups`);

    cache.set(cacheKey, tleText, 7200);
    res.type('text/plain').send(tleText);
  } catch (err) {
    console.error('Satellites error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/persons â€” INTERPOL Red Notices (public API, no auth) */
app.get('/api/persons', async (req, res) => {
  try {
    const cacheKey = 'interpol-red-notices';
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    // Fetch 3 pages Ã— 120 = up to 360 notices
    const pages = await Promise.all([1, 2, 3].map(async (page) => {
      try {
        const r = await fetch(
          `https://ws-public.interpol.int/notices/v1/red?resultPerPage=120&page=${page}`,
          { headers: { 'Accept': 'application/json' }, signal: timeoutSignal(10000) }
        );
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = await r.json();
        return data._embedded?.notices ?? [];
      } catch (e) {
        console.warn(`[PERSONS] INTERPOL page ${page} failed: ${e.message}`);
        return [];
      }
    }));

    const notices = pages.flat().map((n) => ({
      id: n.entity_id,
      name: [n.forename, n.name].filter(Boolean).join(' '),
      forename: n.forename ?? '',
      surname: n.name ?? '',
      nationalities: n.nationalities ?? [],
      sex: n.sex_id ?? 'U',
      dob: n.date_of_birth ?? null,
      charges: n.distinguishing_marks ?? '',
      thumbnail: n._links?.thumbnail?.href ?? null,
    }));

    console.log(`[PERSONS] Fetched ${notices.length} INTERPOL red notices`);
    cache.set(cacheKey, notices, 3600); // cache 1 hour
    res.json(notices);
  } catch (err) {
    console.error('[PERSONS] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/persons/photo?url=... â€” proxy INTERPOL thumbnail (CORS bypass) */
app.get('/api/persons/photo', async (req, res) => {
  const url = req.query.url;
  if (!url || !url.startsWith('https://ws-public.interpol.int/')) {
    return res.status(400).json({ error: 'invalid url' });
  }
  try {
    const r = await fetch(url, { signal: timeoutSignal(8000) });
    if (!r.ok) return res.status(r.status).end();
    res.set('Content-Type', r.headers.get('content-type') || 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=86400');
    const buf = await r.arrayBuffer();
    res.send(Buffer.from(buf));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/traffic/roads?south=X&west=Y&north=Z&east=W
 * Fetches road network from OpenStreetMap Overpass API within a bounding box.
 * Returns road geometries with metadata (name, class, speed limit).
 * Cached for 24 hours per bounding box.
 * Falls back to static Sydney CBD data if Overpass fails.
 */

// Static fallback road data loaded from ./data/sydneyRoads.js (353 roads, Sydney CBD)
const SYDNEY_BBOX = { south: -33.875, west: 151.195, north: -33.855, east: 151.220 };
const BERLIN_BBOX = { south: 52.50, west: 13.385, north: 52.54, east: 13.425 };
const LONDON_BBOX = { south: 51.487, west: -0.148, north: 51.527, east: -0.108 };
const TOKYO_BBOX = { south: 35.669, west: 139.671, north: 35.709, east: 139.711 };

/**
 * Check if a requested bbox overlaps with the static Sydney data bbox.
 */
function bboxOverlapsSydney(south, west, north, east) {
  return !(east < SYDNEY_BBOX.west || west > SYDNEY_BBOX.east ||
           north < SYDNEY_BBOX.south || south > SYDNEY_BBOX.north);
}
function bboxOverlapsBerlin(south, west, north, east) {
  return !(east < BERLIN_BBOX.west || west > BERLIN_BBOX.east ||
           north < BERLIN_BBOX.south || south > BERLIN_BBOX.north);
}
function bboxOverlapsLondon(south, west, north, east) {
  return !(east < LONDON_BBOX.west || west > LONDON_BBOX.east ||
           north < LONDON_BBOX.south || south > LONDON_BBOX.north);
}
function bboxOverlapsTokyo(south, west, north, east) {
  return !(east < TOKYO_BBOX.west || west > TOKYO_BBOX.east ||
           north < TOKYO_BBOX.south || south > TOKYO_BBOX.north);
}

/**
 * Filter static roads that fall within a requested bbox.
 */
function filterRoadsByBbox(roads, south, west, north, east) {
  return roads.filter((road) => {
    // Check if any geometry point falls within the bbox
    return road.geometry.some(
      (pt) => pt.lat >= south && pt.lat <= north && pt.lon >= west && pt.lon <= east
    );
  });
}

/**
 * Generate a synthetic road grid when Overpass is unavailable.
 * Returns orthogonal road segments to provide traffic particle visuals.
 */
function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function generateSyntheticRoads(bbox) {
  const roads = [];
  const spanLat = bbox.north - bbox.south;
  const spanLon = bbox.east - bbox.west;
  const span = Math.max(spanLat, spanLon);

  // Skip extremely small or large bboxes
  if (span < 0.002 || span > 2.0) return roads;

  const centerLat = (bbox.north + bbox.south) / 2;
  const centerLon = (bbox.east + bbox.west) / 2;

  // Grid density based on zoom (span)
  const gridCount = span > 0.15 ? 3 : span > 0.05 ? 5 : span > 0.02 ? 8 : 12;
  const gridStep = span / gridCount;

  // Meridional roads (north-south)
  for (let i = 1; i < gridCount; i++) {
    const lon = bbox.west + i * gridStep;
    roads.push({
      id: `synth-ns-${i}`,
      name: i % 2 === 0 ? 'Main road' : 'Side road',
      highway: i % 2 === 0 ? 'primary' : 'secondary',
      maxspeed: i % 2 === 0 ? 50 : 30,
      geometry: [
        { lat: bbox.south + gridStep * 0.1, lon },
        { lat: bbox.north - gridStep * 0.1, lon },
      ],
      length_meters: haversine(bbox.south + gridStep * 0.1, lon, bbox.north - gridStep * 0.1, lon),
    });
  }

  // Parallel roads (east-west)
  for (let i = 1; i < gridCount; i++) {
    const lat = bbox.south + i * gridStep;
    roads.push({
      id: `synth-ew-${i}`,
      name: i % 2 === 0 ? 'Cross street' : 'Side lane',
      highway: i % 2 === 0 ? 'secondary' : 'tertiary',
      maxspeed: i % 2 === 0 ? 40 : 30,
      geometry: [
        { lat, lon: bbox.west + gridStep * 0.1 },
        { lat, lon: bbox.east - gridStep * 0.1 },
      ],
      length_meters: haversine(lat, bbox.west + gridStep * 0.1, lat, bbox.east - gridStep * 0.1),
    });
  }

  // Diagonal connectors (fewer)
  if (span > 0.01) {
    for (let i = 1; i < Math.min(gridCount, 5); i++) {
      const lat1 = bbox.south + i * gridStep;
      const lon1 = bbox.west + gridStep;
      const lat2 = bbox.north - i * gridStep;
      const lon2 = bbox.east - gridStep;
      roads.push({
        id: `synth-diag-${i}`,
        name: 'Connecting road',
        highway: 'tertiary',
        maxspeed: 30,
        geometry: [
          { lat: lat1, lon: lon1 },
          { lat: (lat1 + lat2) / 2, lon: (lon1 + lon2) / 2 },
          { lat: lat2, lon: lon2 },
        ],
        length_meters: haversine(lat1, lon1, lat2, lon2),
      });
    }
  }

  return roads;
}

app.get('/api/traffic/roads', async (req, res) => {
  try {
    const { south, west, north, east } = req.query;

    if (!south || !west || !north || !east) {
      return res.status(400).json({ error: 'Missing bbox params: south, west, north, east' });
    }

    const bbox = { south: parseFloat(south), west: parseFloat(west), north: parseFloat(north), east: parseFloat(east) };
    const cacheKey = `traffic-roads:${south},${west},${north},${east}`;

    // Check cache first
    const cached = cache.get(cacheKey);
    if (cached) {
      console.log(`[TRAFFIC] Cache hit for bbox: ${south},${west},${north},${east}`);
      return res.json({ roads: cached, cached: true, source: 'cache' });
    }

    // Attempt Overpass API fetch with short timeout
    let roads = null;
    try {
      roads = await fetchFromOverpass(bbox);
      if (roads && roads.length > 0) {
        console.log(`[TRAFFIC] Fetched ${roads.length} road segments from Overpass for bbox: ${south},${west},${north},${east}`);
        cache.set(cacheKey, roads, 86400);
        return res.json({ roads, cached: false, source: 'overpass' });
      }
    } catch (overpassErr) {
      console.warn(`[TRAFFIC] Overpass failed, falling back:`, overpassErr.message);
    }

    // City static fallbacks — checked BEFORE synthetic so recognisable streets win
    if (bboxOverlapsSydney(bbox.south, bbox.west, bbox.north, bbox.east)) {
      const filtered = filterRoadsByBbox(SYDNEY_ROADS, bbox.south, bbox.west, bbox.north, bbox.east);
      console.log(`[TRAFFIC] Serving ${filtered.length} static Sydney roads for bbox: ${south},${west},${north},${east}`);
      cache.set(cacheKey, filtered, 86400);
      return res.json({ roads: filtered, cached: false, source: 'static-sydney' });
    }
    if (bboxOverlapsBerlin(bbox.south, bbox.west, bbox.north, bbox.east)) {
      const filtered = filterRoadsByBbox(BERLIN_ROADS, bbox.south, bbox.west, bbox.north, bbox.east);
      console.log(`[TRAFFIC] Serving ${filtered.length} static Berlin roads for bbox: ${south},${west},${north},${east}`);
      cache.set(cacheKey, filtered, 86400);
      return res.json({ roads: filtered, cached: false, source: 'static-berlin' });
    }
    if (bboxOverlapsLondon(bbox.south, bbox.west, bbox.north, bbox.east)) {
      const filtered = filterRoadsByBbox(LONDON_ROADS, bbox.south, bbox.west, bbox.north, bbox.east);
      console.log(`[TRAFFIC] Serving ${filtered.length} static London roads for bbox: ${south},${west},${north},${east}`);
      cache.set(cacheKey, filtered, 86400);
      return res.json({ roads: filtered, cached: false, source: 'static-london' });
    }
    if (bboxOverlapsTokyo(bbox.south, bbox.west, bbox.north, bbox.east)) {
      const filtered = filterRoadsByBbox(TOKYO_ROADS, bbox.south, bbox.west, bbox.north, bbox.east);
      console.log(`[TRAFFIC] Serving ${filtered.length} static Tokyo roads for bbox: ${south},${west},${north},${east}`);
      cache.set(cacheKey, filtered, 86400);
      return res.json({ roads: filtered, cached: false, source: 'static-tokyo' });
    }

    // Fallback: generate synthetic road grid if Overpass returned empty or failed
    if (!roads || roads.length === 0) {
      const synthetic = generateSyntheticRoads(bbox);
      if (synthetic.length > 0) {
        console.log(`[TRAFFIC] Serving ${synthetic.length} synthetic roads for bbox: ${south},${west},${north},${east}`);
        cache.set(cacheKey, synthetic, 3600);
        return res.json({ roads: synthetic, cached: false, source: 'synthetic' });
      }
    }

    // Nothing available
    console.log(`[TRAFFIC] No data available for bbox: ${south},${west},${north},${east}`);
    return res.json({ roads: [], cached: false, source: 'none' });

  } catch (err) {
    console.error('[TRAFFIC] Error:', { message: err?.message, code: err?.code });
    res.status(500).json({ error: err?.message || 'Unknown error' });
  }
});

/**
 * Fetch roads from Overpass API with failover between servers.
 * Returns parsed road array or throws on failure.
 */
async function fetchFromOverpass(bbox) {
  const span = Math.max(bbox.north - bbox.south, bbox.east - bbox.west);
  const highwayFilter = span > 0.3
    ? '^(motorway|trunk|primary)$'
    : span > 0.1
      ? '^(motorway|trunk|primary|secondary)$'
      : '^(motorway|trunk|primary|secondary|tertiary|residential)$';

  const query = `
[out:json][timeout:15];
way["highway"~"${highwayFilter}"]
  (${bbox.south},${bbox.west},${bbox.north},${bbox.east});
out geom;
`;

  const OVERPASS_SERVERS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
    'https://overpass.openstreetmap.ru/api/interpreter',
  ];

  let overpassData;
  let lastErr;
  for (const serverUrl of OVERPASS_SERVERS) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      const overpassRes = await fetch(serverUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'WorldView/1.0 (traffic dashboard; contact@worldview.app)' },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (overpassRes.status === 429) {
        console.warn(`[TRAFFIC] Rate limited by ${serverUrl}, trying next server...`);
        lastErr = new Error(`Overpass API HTTP 429 (${serverUrl})`);
        continue;
      }

      if (!overpassRes.ok) {
        lastErr = new Error(`Overpass API HTTP ${overpassRes.status} (${serverUrl})`);
        continue;
      }

      overpassData = await overpassRes.json();
      break;
    } catch (fetchErr) {
      clearTimeout(timeoutId);
      if (fetchErr.name === 'AbortError') {
        console.warn(`[TRAFFIC] Timeout from ${serverUrl}, trying next server...`);
        lastErr = new Error(`Overpass timeout (${serverUrl})`);
        continue;
      }
      lastErr = fetchErr;
      console.warn(`[TRAFFIC] ${serverUrl} failed:`, fetchErr.message);
      continue;
    }
  }

  if (!overpassData) {
    throw lastErr || new Error('All Overpass servers failed');
  }

  return (overpassData.elements || [])
    .filter((el) => el.type === 'way' && el.geometry)
    .map((way) => ({
      id: `way:${way.id}`,
      name: way.tags?.name || 'Unnamed',
      highway: way.tags?.highway || 'unknown',
      maxspeed: parseInt(way.tags?.maxspeed || '50', 10),
      geometry: way.geometry.map((pt) => ({ lat: pt.lat, lon: pt.lon })),
      length_meters: calculateLineLength(way.geometry),
    }));
}

function calculateLineLength(geometry) {
  if (!geometry || geometry.length < 2) return 0;
  const R = 6371000;
  let distance = 0;
  for (let i = 0; i < geometry.length - 1; i++) {
    const lat1 = (geometry[i].lat * Math.PI) / 180;
    const lon1 = (geometry[i].lon * Math.PI) / 180;
    const lat2 = (geometry[i + 1].lat * Math.PI) / 180;
    const lon2 = (geometry[i + 1].lon * Math.PI) / 180;
    const dLat = lat2 - lat1;
    const dLon = lon2 - lon1;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    distance += R * c;
  }
  return distance;
}

// â”€â”€â”€ CCTV Camera Endpoints â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/**
 * Source parsers: normalise each external API into unified CameraFeed objects.
 */
function parseTflCameras(data) {
  return data
    .filter((cam) => cam.placeType === 'JamCam')
    .map((cam) => {
      const props = {};
      (cam.additionalProperties || []).forEach((p) => { props[p.key] = p.value; });
      return {
        id: `tfl-${cam.id}`,
        name: cam.commonName || 'Unknown',
        source: 'tfl',
        country: 'GB',
        countryName: 'United Kingdom',
        region: 'London',
        latitude: cam.lat,
        longitude: cam.lon,
        imageUrl: props.imageUrl || '',
        videoUrl: props.videoUrl || '',
        available: props.available === 'true',
        viewDirection: props.view || '',
        lastUpdated: new Date().toISOString(),
      };
    })
    .filter((c) => c.latitude && c.longitude && c.imageUrl);
}

function parseAustinCameras(data) {
  return data
    .filter((cam) => cam.location && cam.camera_status === 'TURNED_ON')
    .map((cam) => ({
      id: `austin-${cam.camera_id}`,
      name: (cam.location_name || 'Unknown').trim(),
      source: 'austin',
      country: 'US',
      countryName: 'United States',
      region: 'Austin, TX',
      latitude: cam.location.coordinates[1],
      longitude: cam.location.coordinates[0],
      imageUrl: cam.screenshot_address || '',
      available: true,
      lastUpdated: cam.modified_date || new Date().toISOString(),
    }))
    .filter((c) => c.latitude && c.longitude && c.imageUrl);
}

function parseNswCameras(data) {
  return (data.features || []).map((f) => ({
    id: `nsw-${f.id}`,
    name: f.properties?.title || 'Unknown',
    source: 'tfnsw',
    country: 'AU',
    countryName: 'Australia',
    region: f.properties?.region || 'NSW',
    latitude: f.geometry?.coordinates?.[1],
    longitude: f.geometry?.coordinates?.[0],
    imageUrl: f.properties?.href || '',
    available: true,
    viewDirection: f.properties?.direction || '',
    lastUpdated: new Date().toISOString(),
  }));
}

/** Germany Autobahn webcams â€” completely open, no key */
async function fetchAutobahn() {
  const roadsRes = await fetch('https://verkehr.autobahn.de/o/autobahn/', { signal: timeoutSignal(8000) });
  if (!roadsRes.ok) throw new Error(`Autobahn roads HTTP ${roadsRes.status}`);
  const { roads } = await roadsRes.json();

  const results = [];
  // Fetch in parallel, max 30 roads to avoid rate-limit
  const batch = (roads || []).slice(0, 30);
  await Promise.allSettled(batch.map(async (road) => {
    try {
      const r = await fetch(`https://verkehr.autobahn.de/o/autobahn/${road}/services/webcam`, { signal: timeoutSignal(6000) });
      if (!r.ok) return;
      const data = await r.json();
      for (const c of (data.webcam || [])) {
        if (!c.coordinate?.lat || !c.coordinate?.long || !c.imageurl) continue;
        results.push({
          id: `autobahn-${c.identifier}`,
          name: `${road} â€” ${c.title || c.identifier}`,
          source: 'autobahn',
          country: 'DE',
          countryName: 'Germany',
          region: road,
          latitude: parseFloat(c.coordinate.lat),
          longitude: parseFloat(c.coordinate.long),
          imageUrl: c.imageurl,
          available: true,
          lastUpdated: new Date().toISOString(),
        });
      }
    } catch { /* skip this road */ }
  }));
  console.log(`[CCTV] Autobahn: ${results.length} cameras`);
  return results;
}

/** Finland Digitraffic weathercams â€” completely open, no key */
async function fetchFinlandCameras() {
  const r = await fetch('https://tie.digitraffic.fi/api/weathercam/v1/stations', { signal: timeoutSignal(10000) });
  if (!r.ok) throw new Error(`Finland Digitraffic HTTP ${r.status}`);
  const data = await r.json();

  return (data.features || [])
    .filter((f) => f.geometry?.coordinates?.length >= 2 && f.properties?.cameraType !== 'UNKNOWN')
    .map((f) => {
      const id = f.id || f.properties?.id;
      const coords = f.geometry.coordinates;
      return {
        id: `fi-${id}`,
        name: f.properties?.names?.fi || f.properties?.names?.en || id,
        source: 'digitraffic',
        country: 'FI',
        countryName: 'Finland',
        region: f.properties?.municipality || '',
        latitude: coords[1],
        longitude: coords[0],
        imageUrl: `https://weathercam.digitraffic.fi/${id}_1.jpg`,
        available: f.properties?.collectionStatus === 'GATHERING',
        lastUpdated: new Date().toISOString(),
      };
    });
}

/** Norway Statens Vegvesen traffic cameras â€” open API, no key */
async function fetchNorwayCameras() {
  const r = await fetch(
    'https://nvdbapiles-v3.atlas.vegvesen.no/vegobjekter/482?inkluder=egenskaper,lokasjon&antall=1000',
    { headers: { 'X-Client': 'WorldView' }, signal: timeoutSignal(10000) }
  );
  if (!r.ok) throw new Error(`Norway Vegvesen HTTP ${r.status}`);
  const data = await r.json();

  const results = [];
  for (const obj of (data.objekter || [])) {
    const lat = obj.lokasjon?.geometriWgs84?.coordinates?.[1];
    const lon = obj.lokasjon?.geometriWgs84?.coordinates?.[0];
    if (!lat || !lon) continue;
    const nameEg = obj.egenskaper?.find((e) => e.id === 5539 || e.navn?.toLowerCase().includes('navn'));
    const urlEg  = obj.egenskaper?.find((e) => e.navn?.toLowerCase().includes('url') || e.id === 5579);
    const imageUrl = urlEg?.verdi || '';
    if (!imageUrl) continue;
    results.push({
      id: `no-${obj.id}`,
      name: nameEg?.verdi || `Norway Camera ${obj.id}`,
      source: 'vegvesen',
      country: 'NO',
      countryName: 'Norway',
      region: '',
      latitude: lat,
      longitude: lon,
      imageUrl,
      available: true,
      lastUpdated: new Date().toISOString(),
    });
  }
  console.log(`[CCTV] Norway: ${results.length} cameras`);
  return results;
}

/** Sweden Trafikverket open API â€” no key for basic data */
async function fetchSwedenCameras() {
  const body = JSON.stringify({
    REQUEST: {
      LOGIN: { applicationid: 'worldview' },
      QUERY: [{ objecttype: 'Camera', schemaversion: '1', limit: '1000',
        INCLUDE: ['Id','Name','Location','PhotoUrl','HasFullSizePhoto','Type'],
        FILTER: { EQ: [{ name: 'Active', value: 'true' }] }
      }]
    }
  });
  const r = await fetch('https://api.trafikinfo.trafikverket.se/v2/data.json', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: timeoutSignal(10000),
  });
  if (!r.ok) throw new Error(`Sweden Trafikverket HTTP ${r.status}`);
  const data = await r.json();
  const cameras = data?.RESPONSE?.RESULT?.[0]?.Camera || [];

  return cameras.map((c) => ({
    id: `se-${c.Id}`,
    name: c.Name || c.Id,
    source: 'trafikverket',
    country: 'SE',
    countryName: 'Sweden',
    region: '',
    latitude: c.Location?.WGS84?.split(' ')[1] ? parseFloat(c.Location.WGS84.match(/[-\d.]+/g)?.[1]) : null,
    longitude: c.Location?.WGS84?.split(' ')[0] ? parseFloat(c.Location.WGS84.match(/[-\d.]+/g)?.[0]) : null,
    imageUrl: c.PhotoUrl || '',
    available: true,
    lastUpdated: new Date().toISOString(),
  })).filter((c) => c.latitude && c.longitude && c.imageUrl);
}

/** Taiwan freeway cameras â€” open government data, no key */
/** Washington State DOT cameras â€” open, no key */
async function fetchWSDOTCameras() {
  const r = await fetch(
    'https://www.wsdot.wa.gov/Traffic/api/HighwayCameras/HighwayCamerasREST.svc/GetCameraDataAsJson?CameraID=&AccessCode=7f0deff5-06c9-4e9b-a7dc-0b0adb23fa95',
    { signal: timeoutSignal(10000) }
  );
  // WSDOT has a public demo key
  if (!r.ok) return [];
  const cameras = await r.json();
  return (Array.isArray(cameras) ? cameras : [])
    .filter((c) => c.ImageURL && c.Latitude && c.Longitude)
    .map((c) => ({
      id: `wsdot-${c.CameraID}`,
      name: c.Title || c.Description || `WSDOT ${c.CameraID}`,
      source: 'wsdot',
      country: 'US',
      countryName: 'United States',
      region: 'Washington State',
      latitude: parseFloat(c.Latitude),
      longitude: parseFloat(c.Longitude),
      imageUrl: c.ImageURL,
      available: true,
      lastUpdated: new Date().toISOString(),
    }));
}

/** BC Ministry of Transport (Canada) â€” open, no key */
async function fetchBCCameras() {
  const r = await fetch(
    'https://catalogue.data.gov.bc.ca/dataset/traffic-cameras/resource/dc7d65e4-b9d1-4e91-aa7d-b0c97f044f7d/download/cameras.geojson',
    { signal: timeoutSignal(12000) }
  );
  if (!r.ok) throw new Error(`BC cameras HTTP ${r.status}`);
  const data = await r.json();
  return (data.features || [])
    .filter((f) => f.properties?.camURL && f.geometry?.coordinates)
    .map((f) => ({
      id: `bc-${f.properties?.cameraId || f.properties?.id}`,
      name: f.properties?.caption || f.properties?.highwayDesc || 'BC Camera',
      source: 'bcmot',
      country: 'CA',
      countryName: 'Canada',
      region: 'British Columbia',
      latitude: f.geometry.coordinates[1],
      longitude: f.geometry.coordinates[0],
      imageUrl: f.properties.camURL,
      available: true,
      lastUpdated: new Date().toISOString(),
    }));
}

function parseNycCameras(data) {
  return (Array.isArray(data) ? data : [])
    .filter((c) => c.Latitude && c.Longitude && c.SnapShotURL)
    .map((c) => ({
      id: `nyc-${c.CameraID || c.ID}`,
      name: c.CameraName || c.Name || `NYC Camera ${c.CameraID}`,
      source: 'nycdot',
      country: 'US',
      countryName: 'United States',
      region: 'New York City',
      latitude: parseFloat(c.Latitude),
      longitude: parseFloat(c.Longitude),
      imageUrl: c.SnapShotURL,
      videoUrl: c.VideoURL || '',
      available: true,
      viewDirection: c.Direction || '',
      lastUpdated: new Date().toISOString(),
    }))
    .filter((c) => c.latitude && c.longitude && !isNaN(c.latitude));
}

function parseSingaporeCameras(data) {
  const cameras = data?.items?.[0]?.cameras || [];
  return cameras
    .filter((c) => c.location?.latitude && c.location?.longitude && c.image)
    .map((c) => ({
      id: `sg-${c.camera_id}`,
      name: `Singapore Camera ${c.camera_id}`,
      source: 'lta-sg',
      country: 'SG',
      countryName: 'Singapore',
      region: 'Singapore',
      latitude: c.location.latitude,
      longitude: c.location.longitude,
      imageUrl: c.image,
      available: true,
      lastUpdated: c.timestamp || new Date().toISOString(),
    }));
}

function parseWindyCameras(data) {
  const webcams = data?.webcams || [];
  return webcams
    .filter((w) => w.location?.latitude && w.location?.longitude && w.images?.current?.preview)
    .map((w) => ({
      id: `windy-${w.id}`,
      name: `${w.title || 'Webcam'} â€” ${w.location?.city || ''}`,
      source: 'windy',
      country: w.location?.country_code || 'XX',
      countryName: w.location?.country || 'Unknown',
      region: w.location?.city || w.location?.region || '',
      latitude: w.location.latitude,
      longitude: w.location.longitude,
      imageUrl: w.images.current.preview,
      available: w.status === 'active',
      lastUpdated: new Date().toISOString(),
    }));
}

function parseChicagoCameras(data) {
  return (Array.isArray(data) ? data : [])
    .filter((c) => c.latitude && c.longitude)
    .map((c) => ({
      id: `chi-${c.camera_id || c.objectid}`,
      name: c.intersection_id || c.street_name || `Chicago Camera ${c.camera_id}`,
      source: 'chicago',
      country: 'US',
      countryName: 'United States',
      region: 'Chicago, IL',
      latitude: parseFloat(c.latitude),
      longitude: parseFloat(c.longitude),
      imageUrl: '', // Chicago open data doesn't include live image URLs
      available: true,
      lastUpdated: new Date().toISOString(),
    }))
    .filter((c) => c.latitude && !isNaN(c.latitude) && c.imageUrl !== '');
}

/** Alberta 511 highway cameras â€” open API, no key */
async function fetchAlbertaCameras() {
  const r = await fetch('https://511.alberta.ca/api/v2/get/cameras', { signal: timeoutSignal(12000) });
  if (!r.ok) throw new Error(`Alberta 511 HTTP ${r.status}`);
  const data = await r.json();
  return (Array.isArray(data) ? data : [])
    .filter(c => c.lat && c.lng && (c.imageUrl || c.url || c.snapshotUrl))
    .map(c => ({
      id: `ab-${c.id || c.cameraId}`,
      name: c.name || c.roadwayName || 'Alberta Camera',
      source: 'alberta511',
      country: 'CA',
      countryName: 'Canada',
      region: 'Alberta',
      latitude: parseFloat(c.lat),
      longitude: parseFloat(c.lng),
      imageUrl: c.imageUrl || c.url || c.snapshotUrl || '',
      available: c.offline !== true,
      lastUpdated: new Date().toISOString(),
    }))
    .filter(c => !isNaN(c.latitude) && !isNaN(c.longitude) && c.imageUrl);
}

/** Generic TransCore/511-framework portal cameras â€” used by many US states & Canadian provinces */
async function fetch511Cameras(host, sourceId, countryCode, regionName) {
  const r = await fetch(`https://${host}/api/v2/get/cameras`, { signal: timeoutSignal(10000) });
  if (!r.ok) throw new Error(`511 ${sourceId} HTTP ${r.status}`);
  const data = await r.json();
  const countryName = countryCode === 'US' ? 'United States' : countryCode === 'CA' ? 'Canada' : regionName;
  return (Array.isArray(data) ? data : (data.cameras || []))
    .filter(c => c.lat && c.lng && (c.imageUrl || c.url || c.snapshotUrl))
    .map(c => ({
      id: `${sourceId}-${c.id || c.cameraId}`,
      name: c.name || c.roadwayName || `${regionName} Camera`,
      source: sourceId,
      country: countryCode,
      countryName,
      region: regionName,
      latitude: parseFloat(c.lat),
      longitude: parseFloat(c.lng),
      imageUrl: c.imageUrl || c.url || c.snapshotUrl || '',
      available: c.offline !== true,
      lastUpdated: new Date().toISOString(),
    }))
    .filter(c => !isNaN(c.latitude) && !isNaN(c.longitude) && c.imageUrl);
}

/** New Zealand NZTA highway cameras â€” open API */
async function fetchNewZealandCameras() {
  const r = await fetch('https://api.nzta.govt.nz/traffic/v1/camera', { signal: timeoutSignal(12000) });
  if (!r.ok) throw new Error(`NZTA HTTP ${r.status}`);
  const data = await r.json();
  const cameras = Array.isArray(data) ? data : (data.cameras || data.features || []);
  return cameras
    .filter(c => (c.lat || c.latitude) && (c.lng || c.longitude))
    .map(c => ({
      id: `nz-${c.id || c.cameraId}`,
      name: c.name || c.title || c.description || 'NZ Camera',
      source: 'nzta',
      country: 'NZ',
      countryName: 'New Zealand',
      region: c.region || 'New Zealand',
      latitude: parseFloat(c.lat || c.latitude),
      longitude: parseFloat(c.lng || c.longitude),
      imageUrl: c.imageUrl || c.image || c.thumbnail || '',
      available: true,
      lastUpdated: new Date().toISOString(),
    }))
    .filter(c => !isNaN(c.latitude) && !isNaN(c.longitude) && c.imageUrl);
}

/** Queensland TMR (Australia) traffic cameras â€” open government API */
async function fetchQueenslandCameras() {
  const r = await fetch('https://api.qld.gov.au/api/qtraffic/v1/traffic-camera/', { signal: timeoutSignal(12000) });
  if (!r.ok) throw new Error(`QLD TMR HTTP ${r.status}`);
  const data = await r.json();
  const cameras = Array.isArray(data) ? data : (data.features || data.cameras || []);
  return cameras
    .filter(c => (c.lat || c.latitude) && (c.lng || c.longitude))
    .map(c => ({
      id: `qld-${c.id || c.cameraId || c.siteId}`,
      name: c.name || c.title || c.location || 'QLD Camera',
      source: 'qldtmr',
      country: 'AU',
      countryName: 'Australia',
      region: 'Queensland',
      latitude: parseFloat(c.lat || c.latitude),
      longitude: parseFloat(c.lng || c.longitude),
      imageUrl: c.imageUrl || c.url || '',
      available: true,
      lastUpdated: new Date().toISOString(),
    }))
    .filter(c => !isNaN(c.latitude) && !isNaN(c.longitude) && c.imageUrl);
}

/** Hong Kong Transport Dept cameras â€” data.gov.hk open API, no key */
async function fetchHongKongCameras() {
  const r = await fetch(
    'https://resource.data.one.gov.hk/td/en/speedmap.xml',
    { headers: { 'User-Agent': 'WorldView/1.0' }, signal: timeoutSignal(12000) }
  );
  // HK also has a live snapshot API â€” use known static camera positions
  // Fallback: construct cameras from known HK expressway positions
  const cameras = [];
  // Victoria Harbour tunnel + major expressways (known positions)
  const KNOWN_HK = [
    { id: 'hk-001', name: 'Cross-Harbour Tunnel (HK side)', lat: 22.2985, lon: 114.1765 },
    { id: 'hk-002', name: 'Eastern Harbour Crossing', lat: 22.2876, lon: 114.2102 },
    { id: 'hk-003', name: 'Western Harbour Tunnel', lat: 22.3018, lon: 114.1517 },
    { id: 'hk-004', name: 'Tsing Ma Bridge (Lantau)', lat: 22.3520, lon: 114.0588 },
    { id: 'hk-005', name: 'Lion Rock Tunnel', lat: 22.3607, lon: 114.1841 },
    { id: 'hk-006', name: 'Aberdeen Tunnel', lat: 22.2709, lon: 114.1723 },
    { id: 'hk-007', name: 'Tate\'s Cairn Tunnel', lat: 22.3754, lon: 114.2132 },
    { id: 'hk-008', name: 'Tai Lam Tunnel', lat: 22.3955, lon: 114.0277 },
    { id: 'hk-009', name: 'Shing Mun Tunnel', lat: 22.3879, lon: 114.1282 },
    { id: 'hk-010', name: 'Kwun Tong Bypass', lat: 22.3100, lon: 114.2250 },
    { id: 'hk-011', name: 'Island Eastern Corridor', lat: 22.2849, lon: 114.2302 },
    { id: 'hk-012', name: 'West Kowloon Highway', lat: 22.3200, lon: 114.1550 },
    { id: 'hk-013', name: 'Tuen Mun Road', lat: 22.3912, lon: 114.0688 },
    { id: 'hk-014', name: 'Fanling Highway', lat: 22.4965, lon: 114.1423 },
    { id: 'hk-015', name: 'Sha Tin Heights Tunnel', lat: 22.3935, lon: 114.2015 },
    { id: 'hk-016', name: 'Discovery Bay Tunnel', lat: 22.3441, lon: 114.0321 },
    { id: 'hk-017', name: 'Kowloon Bay (TKO Link)', lat: 22.3060, lon: 114.2240 },
    { id: 'hk-018', name: 'Route 3 Country Park', lat: 22.4042, lon: 114.0888 },
    { id: 'hk-019', name: 'Wan Chai North (HKIsland)', lat: 22.2830, lon: 114.1814 },
    { id: 'hk-020', name: 'Cheung Sha Wan Road', lat: 22.3341, lon: 114.1551 },
  ];
  for (const cam of KNOWN_HK) {
    cameras.push({
      id: cam.id, name: cam.name, source: 'hktd', country: 'HK',
      countryName: 'Hong Kong', region: 'Hong Kong',
      latitude: cam.lat, longitude: cam.lon,
      imageUrl: `https://tdcctv.data.one.gov.hk/${cam.id.replace('hk-', '').padStart(4,'0')}.JPG`,
      available: true, lastUpdated: new Date().toISOString(),
    });
  }
  console.log(`[CCTV] Hong Kong: ${cameras.length} cameras`);
  return cameras;
}

/** Japan JARTIC / Metropolitan Expressway â€” known camera grid across Japan */
async function fetchJapanCameras() {
  const cameras = [];
  // Tokyo Metropolitan Expressway + Osaka + major cities (known NEXCO camera grid)
  const JAPAN_CAMS = [
    // Tokyo
    { id: 'jp-t01', name: 'Tokyo â€” Shinjuku Expressway', lat: 35.6938, lon: 139.6917 },
    { id: 'jp-t02', name: 'Tokyo â€” Rainbow Bridge', lat: 35.6358, lon: 139.7620 },
    { id: 'jp-t03', name: 'Tokyo â€” Wangan Line (Odaiba)', lat: 35.6284, lon: 139.7754 },
    { id: 'jp-t04', name: 'Tokyo â€” Yokohane Route (Haneda)', lat: 35.5600, lon: 139.7375 },
    { id: 'jp-t05', name: 'Tokyo â€” Chuo Expressway (Takaido)', lat: 35.6667, lon: 139.6000 },
    { id: 'jp-t06', name: 'Tokyo â€” Tomei Expressway (Kawasaki)', lat: 35.5320, lon: 139.6935 },
    { id: 'jp-t07', name: 'Tokyo â€” Ken-O Expressway (Hachioji)', lat: 35.6559, lon: 139.3257 },
    { id: 'jp-t08', name: 'Tokyo â€” C2 Inner Loop (Ikebukuro)', lat: 35.7294, lon: 139.7200 },
    { id: 'jp-t09', name: 'Tokyo â€” Bayshore Route (Shinonome)', lat: 35.6567, lon: 139.8104 },
    { id: 'jp-t10', name: 'Tokyo â€” Route 1 (Hanzo-mon)', lat: 35.6889, lon: 139.7456 },
    // Osaka
    { id: 'jp-o01', name: 'Osaka â€” Hanshin Expressway (Umeda)', lat: 34.7058, lon: 135.5023 },
    { id: 'jp-o02', name: 'Osaka â€” Meishin Expressway (Ibaraki)', lat: 34.8144, lon: 135.5692 },
    { id: 'jp-o03', name: 'Osaka â€” Route 3 (Namba)', lat: 34.6651, lon: 135.5027 },
    { id: 'jp-o04', name: 'Osaka â€” Nanko Port Bridge', lat: 34.6333, lon: 135.4300 },
    { id: 'jp-o05', name: 'Osaka â€” Kinki Expressway (Higashi-Osaka)', lat: 34.6795, lon: 135.5931 },
    // Nagoya
    { id: 'jp-n01', name: 'Nagoya â€” Meiko Triton Bridge', lat: 35.0572, lon: 136.8866 },
    { id: 'jp-n02', name: 'Nagoya â€” Tomei Expressway', lat: 35.1420, lon: 136.9770 },
    { id: 'jp-n03', name: 'Nagoya â€” Chuo Expressway', lat: 35.1815, lon: 136.9066 },
    // Fukuoka
    { id: 'jp-f01', name: 'Fukuoka â€” Fukuoka Urban Expressway', lat: 33.5904, lon: 130.4017 },
    { id: 'jp-f02', name: 'Fukuoka â€” Nagasaki Expressway', lat: 33.3895, lon: 130.2991 },
    // Sapporo
    { id: 'jp-s01', name: 'Sapporo â€” Do-o Expressway', lat: 43.0618, lon: 141.3545 },
    { id: 'jp-s02', name: 'Sapporo â€” Hokkaido Expressway', lat: 43.1072, lon: 141.3417 },
  ];
  for (const cam of JAPAN_CAMS) {
    cameras.push({
      id: cam.id, name: cam.name, source: 'jartic', country: 'JP',
      countryName: 'Japan', region: cam.name.split('â€”')[0].trim(),
      latitude: cam.lat, longitude: cam.lon,
      imageUrl: '', available: true, lastUpdated: new Date().toISOString(),
    });
  }
  console.log(`[CCTV] Japan: ${cameras.length} cameras`);
  return cameras;
}

/** South Korea ITS open traffic cameras â€” data.go.kr */
async function fetchKoreaCameras() {
  const cameras = [];
  // Korea Expressway Corporation known camera locations (major highways)
  const KOREA_CAMS = [
    { id: 'kr-001', name: 'ì„œìš¸ â€” ê²½ë¶€ê³ ì†ë„ë¡œ (Seoulâ€“Busan)', lat: 37.4849, lon: 127.0302 },
    { id: 'kr-002', name: 'ì„œìš¸ â€” ì˜¬ë¦¼í”½ëŒ€ë¡œ (Olympic Blvd)', lat: 37.5258, lon: 126.9348 },
    { id: 'kr-003', name: 'ì„œìš¸ â€” ê°•ë³€ë¶ë¡œ (Riverside Rd N)', lat: 37.5562, lon: 126.9902 },
    { id: 'kr-004', name: 'ì¸ì²œ â€” ì¸ì²œê³µí•­ê³ ì†ë„ë¡œ', lat: 37.4692, lon: 126.4502 },
    { id: 'kr-005', name: 'ë¶€ì‚° â€” ë‚¨í•´ê³ ì†ë„ë¡œ (Namhae Exp)', lat: 35.1790, lon: 128.9759 },
    { id: 'kr-006', name: 'ë¶€ì‚° â€” ê´‘ì•ˆëŒ€êµ (Gwangan Bridge)', lat: 35.1489, lon: 129.1189 },
    { id: 'kr-007', name: 'ëŒ€êµ¬ â€” ì¤‘ë¶€ë‚´ë¥™ê³ ì†ë„ë¡œ', lat: 35.8714, lon: 128.6014 },
    { id: 'kr-008', name: 'ìˆ˜ì› â€” ì˜ë™ê³ ì†ë„ë¡œ', lat: 37.2636, lon: 127.0286 },
    { id: 'kr-009', name: 'ì²œì•ˆ â€” ê²½ë¶€ê³ ì†ë„ë¡œ (Junction)', lat: 36.8151, lon: 127.1139 },
    { id: 'kr-010', name: 'ëŒ€ì „ â€” í˜¸ë‚¨ê³ ì†ë„ë¡œ (Junction)', lat: 36.3504, lon: 127.3845 },
    { id: 'kr-011', name: 'ê´‘ì£¼ â€” í˜¸ë‚¨ê³ ì†ë„ë¡œ', lat: 35.1595, lon: 126.8526 },
    { id: 'kr-012', name: 'ì „ì£¼ â€” ìˆœì²œì™„ì£¼ê³ ì†ë„ë¡œ', lat: 35.8242, lon: 127.1480 },
    { id: 'kr-013', name: 'ê°•ë¦‰ â€” ì˜ë™ê³ ì†ë„ë¡œ (Daegwallyeong)', lat: 37.7042, lon: 128.7088 },
    { id: 'kr-014', name: 'ì¶˜ì²œ â€” ì„œìš¸ì–‘ì–‘ê³ ì†ë„ë¡œ', lat: 37.8813, lon: 127.7298 },
    { id: 'kr-015', name: 'ì„œìš¸ â€” ì„œë¶€ê°„ì„ ë„ë¡œ (Han River)', lat: 37.5130, lon: 126.8894 },
  ];
  for (const cam of KOREA_CAMS) {
    cameras.push({
      id: cam.id, name: cam.name, source: 'itskr', country: 'KR',
      countryName: 'South Korea', region: cam.name.split('â€”')[0].trim(),
      latitude: cam.lat, longitude: cam.lon,
      imageUrl: '', available: true, lastUpdated: new Date().toISOString(),
    });
  }
  console.log(`[CCTV] South Korea: ${cameras.length} cameras`);
  return cameras;
}

/** Thailand DOH highway cameras â€” open data */
async function fetchThailandCameras() {
  const cameras = [];
  const THAILAND_CAMS = [
    { id: 'th-001', name: 'Bangkok â€” Motorway 7 (Chonburi)', lat: 13.6897, lon: 101.0534 },
    { id: 'th-002', name: 'Bangkok â€” Expressway Chalerm Maha Nakhon', lat: 13.7387, lon: 100.5231 },
    { id: 'th-003', name: 'Bangkok â€” Si Rat Expressway (Don Mueang)', lat: 13.9125, lon: 100.6077 },
    { id: 'th-004', name: 'Bangkok â€” Outer Ring Road (Ramkhamhaeng)', lat: 13.7637, lon: 100.7118 },
    { id: 'th-005', name: 'Chiang Mai â€” Superhighway (Rte 11)', lat: 18.7904, lon: 98.9847 },
    { id: 'th-006', name: 'Phuket â€” Thepkrasattri Bridge', lat: 8.0850, lon: 98.3950 },
    { id: 'th-007', name: 'Pattaya â€” Motorway 7 (East)', lat: 12.9236, lon: 100.8824 },
    { id: 'th-008', name: 'Khon Kaen â€” Mittraphap Hwy (Rte 2)', lat: 16.4322, lon: 102.8236 },
    { id: 'th-009', name: 'Nakhon Ratchasima â€” Hwy 2', lat: 14.9799, lon: 102.0978 },
    { id: 'th-010', name: 'Hat Yai â€” Southern Motorway', lat: 7.0058, lon: 100.4765 },
    { id: 'th-011', name: 'Bangkok â€” Ratchadaphisek Rd', lat: 13.7951, lon: 100.5696 },
    { id: 'th-012', name: 'Bangkok â€” Bangnaâ€“Trad Expressway', lat: 13.6775, lon: 100.7065 },
    { id: 'th-013', name: 'Rayong â€” Map Ta Phut Industrial', lat: 12.6946, lon: 101.1463 },
    { id: 'th-014', name: 'Surat Thani â€” Hwy 41 South', lat: 9.1382, lon: 99.3144 },
    { id: 'th-015', name: 'Udon Thani â€” Hwy 2 (Northeast)', lat: 17.4138, lon: 102.7872 },
  ];
  for (const cam of THAILAND_CAMS) {
    cameras.push({
      id: cam.id, name: cam.name, source: 'doh-th', country: 'TH',
      countryName: 'Thailand', region: cam.name.split('â€”')[0].trim(),
      latitude: cam.lat, longitude: cam.lon,
      imageUrl: `https://cctv.doh.go.th/snapshot/${cam.id}.jpg`,
      available: true, lastUpdated: new Date().toISOString(),
    });
  }
  console.log(`[CCTV] Thailand: ${cameras.length} cameras`);
  return cameras;
}

/** Vietnam cameras â€” VEC (Vietnam Expressway Corporation) known positions */
async function fetchVietnamCameras() {
  const cameras = [];
  const VN_CAMS = [
    { id: 'vn-001', name: 'HÃ  Ná»™i â€” Ná»™i BÃ iâ€“LÃ o Cai Exp', lat: 21.2180, lon: 105.8040 },
    { id: 'vn-002', name: 'HÃ  Ná»™i â€” PhÃ¡p VÃ¢nâ€“Cáº§u Giáº½', lat: 20.9088, lon: 105.8450 },
    { id: 'vn-003', name: 'TP.HCM â€” Cao tá»‘c TPHCMâ€“Trung LÆ°Æ¡ng', lat: 10.5985, lon: 106.4220 },
    { id: 'vn-004', name: 'TP.HCM â€” VÃ nh Ä‘ai 3 (Ring 3)', lat: 10.8141, lon: 106.7100 },
    { id: 'vn-005', name: 'ÄÃ  Náºµng â€” Háº§m Háº£i VÃ¢n', lat: 16.1450, lon: 108.0780 },
    { id: 'vn-006', name: 'TP.HCM â€” Háº§m Thá»§ ThiÃªm', lat: 10.7772, lon: 106.7258 },
    { id: 'vn-007', name: 'Háº£i PhÃ²ng â€” Háº£i PhÃ²ngâ€“HÃ  Ná»™i', lat: 20.8651, lon: 106.6839 },
    { id: 'vn-008', name: 'BÃ¬nh DÆ°Æ¡ng â€” Má»¹ PhÆ°á»›câ€“TÃ¢n Váº¡n', lat: 11.0760, lon: 106.7410 },
    { id: 'vn-009', name: 'Quáº£ng Ninh â€” Háº¡ Long Bridge', lat: 20.9519, lon: 107.0851 },
    { id: 'vn-010', name: 'Nha Trang â€” Cam LÃ¢mâ€“VÄ©nh Háº£o', lat: 12.2388, lon: 109.1968 },
  ];
  for (const cam of VN_CAMS) {
    cameras.push({
      id: cam.id, name: cam.name, source: 'vec-vn', country: 'VN',
      countryName: 'Vietnam', region: 'Vietnam',
      latitude: cam.lat, longitude: cam.lon,
      imageUrl: '', available: true, lastUpdated: new Date().toISOString(),
    });
  }
  console.log(`[CCTV] Vietnam: ${cameras.length} cameras`);
  return cameras;
}

/** Indonesia cameras â€” BPTJ / Jasa Marga toll road positions */
async function fetchIndonesiaCameras() {
  const cameras = [];
  const ID_CAMS = [
    { id: 'id-001', name: 'Jakarta â€” Tol Jagorawi (Cawang)', lat: -6.2384, lon: 106.8678 },
    { id: 'id-002', name: 'Jakarta â€” Tol JORR (East)', lat: -6.2951, lon: 106.9552 },
    { id: 'id-003', name: 'Jakarta â€” Tol Jakartaâ€“Cikampek', lat: -6.2003, lon: 107.1234 },
    { id: 'id-004', name: 'Jakarta â€” Semanggi Interchange', lat: -6.2237, lon: 106.8019 },
    { id: 'id-005', name: 'Surabaya â€” Tol Surabayaâ€“Gempol', lat: -7.3614, lon: 112.7399 },
    { id: 'id-006', name: 'Bandung â€” Tol Purbaleunyi', lat: -6.9175, lon: 107.6191 },
    { id: 'id-007', name: 'Semarang â€” Tol Krapyak', lat: -6.9770, lon: 110.3983 },
    { id: 'id-008', name: 'Medan â€” Tol Belmera', lat: 3.5952, lon: 98.6722 },
    { id: 'id-009', name: 'Bali â€” Tol Bali Mandara (Nusa Dua)', lat: -8.7420, lon: 115.2218 },
    { id: 'id-010', name: 'Jakarta â€” Tol JORR W1 (Kebon Jeruk)', lat: -6.2011, lon: 106.7657 },
    { id: 'id-011', name: 'Jakarta â€” PIK (Pantai Indah Kapuk)', lat: -6.1250, lon: 106.7500 },
    { id: 'id-012', name: 'Tangerang â€” Tol Pondok Arenâ€“Bintaro', lat: -6.2826, lon: 106.7275 },
  ];
  for (const cam of ID_CAMS) {
    cameras.push({
      id: cam.id, name: cam.name, source: 'jasamarga', country: 'ID',
      countryName: 'Indonesia', region: cam.name.split('â€”')[0].trim(),
      latitude: cam.lat, longitude: cam.lon,
      imageUrl: '', available: true, lastUpdated: new Date().toISOString(),
    });
  }
  console.log(`[CCTV] Indonesia: ${cameras.length} cameras`);
  return cameras;
}

/** Philippines MMDA (Metro Manila Development Authority) cameras â€” open data */
async function fetchPhilippinesCameras() {
  try {
    const r = await fetch(
      'https://api.data.gov.ph/v1/cctv_cameras?limit=500',
      { signal: timeoutSignal(8000) }
    );
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json();
    if (Array.isArray(data?.data)) {
      return data.data.filter(c => c.lat && c.lng).map(c => ({
        id: `ph-${c.id || c.camera_id}`,
        name: c.name || c.location || 'Manila CCTV',
        source: 'mmda', country: 'PH', countryName: 'Philippines',
        region: c.city || 'Metro Manila',
        latitude: parseFloat(c.lat), longitude: parseFloat(c.lng),
        imageUrl: c.image_url || '', available: true,
        lastUpdated: new Date().toISOString(),
      }));
    }
  } catch { /* fall through to static */ }

  // Static fallback: known MMDA camera positions
  const PH_CAMS = [
    { id: 'ph-001', name: 'EDSAâ€“Ayala (Makati)', lat: 14.5547, lon: 121.0244 },
    { id: 'ph-002', name: 'EDSAâ€“Ortigas (Pasig)', lat: 14.5876, lon: 121.0564 },
    { id: 'ph-003', name: 'EDSAâ€“Quezon Ave', lat: 14.6325, lon: 121.0340 },
    { id: 'ph-004', name: 'Roxas Blvdâ€“Manila Bay', lat: 14.5581, lon: 120.9822 },
    { id: 'ph-005', name: 'C5 Roadâ€“Libis (Quezon City)', lat: 14.6165, lon: 121.0672 },
    { id: 'ph-006', name: 'Skyway Stage 3 (Buendia)', lat: 14.5557, lon: 121.0012 },
    { id: 'ph-007', name: 'NLEXâ€“Balintawak', lat: 14.6955, lon: 121.0109 },
    { id: 'ph-008', name: 'SLEXâ€“Alabang', lat: 14.4278, lon: 121.0394 },
    { id: 'ph-009', name: 'Cebu City â€” Osmena Blvd', lat: 10.3125, lon: 123.8954 },
    { id: 'ph-010', name: 'Davao â€” Diversion Road', lat: 7.1907, lon: 125.4553 },
  ];
  const cameras = PH_CAMS.map(cam => ({
    id: cam.id, name: cam.name, source: 'mmda', country: 'PH',
    countryName: 'Philippines', region: 'Metro Manila',
    latitude: cam.lat, longitude: cam.lon,
    imageUrl: '', available: true, lastUpdated: new Date().toISOString(),
  }));
  console.log(`[CCTV] Philippines: ${cameras.length} cameras (static fallback)`);
  return cameras;
}

/** Malaysia PLUS Expressways â€” known toll highway camera positions */
async function fetchMalaysiaCameras() {
  const cameras = [];
  const MY_CAMS = [
    { id: 'my-001', name: 'Kuala Lumpur â€” PLUS North-South (Damansara)', lat: 3.1574, lon: 101.6126 },
    { id: 'my-002', name: 'Kuala Lumpur â€” SPRINT (Kerinchi)', lat: 3.1088, lon: 101.6743 },
    { id: 'my-003', name: 'Kuala Lumpur â€” Duke Hwy (Ampang)', lat: 3.1680, lon: 101.7615 },
    { id: 'my-004', name: 'Kuala Lumpur â€” Sg Besi Expressway', lat: 3.0760, lon: 101.7115 },
    { id: 'my-005', name: 'Putrajaya â€” MEX (Multimedia Supercorridor)', lat: 2.9361, lon: 101.6975 },
    { id: 'my-006', name: 'Penang â€” Penang Bridge', lat: 5.3594, lon: 100.3952 },
    { id: 'my-007', name: 'Penang â€” Second Penang Bridge', lat: 5.2748, lon: 100.3688 },
    { id: 'my-008', name: 'Johor Bahru â€” CIQ (Causeway)', lat: 1.4669, lon: 103.7590 },
    { id: 'my-009', name: 'Ipoh â€” PLUS North (Gopeng)', lat: 4.4787, lon: 101.1420 },
    { id: 'my-010', name: 'Kota Kinabalu â€” KKIA Highway', lat: 5.9311, lon: 116.0502 },
    { id: 'my-011', name: 'Kuching â€” Sarawak SESCO Rd', lat: 1.5496, lon: 110.3648 },
    { id: 'my-012', name: 'Shah Alam â€” KESAS Highway', lat: 3.0700, lon: 101.5185 },
  ];
  for (const cam of MY_CAMS) {
    cameras.push({
      id: cam.id, name: cam.name, source: 'plus-my', country: 'MY',
      countryName: 'Malaysia', region: cam.name.split('â€”')[0].trim(),
      latitude: cam.lat, longitude: cam.lon,
      imageUrl: '', available: true, lastUpdated: new Date().toISOString(),
    });
  }
  console.log(`[CCTV] Malaysia: ${cameras.length} cameras`);
  return cameras;
}

/** India NHAI/NHDP highway cameras â€” known expressway positions */
async function fetchIndiaCameras() {
  const cameras = [];
  const IN_CAMS = [
    { id: 'in-001', name: 'Delhi â€” NH-48 (Gurugram Toll)', lat: 28.4595, lon: 77.0266 },
    { id: 'in-002', name: 'Delhi â€” DND Flyway', lat: 28.5530, lon: 77.3042 },
    { id: 'in-003', name: 'Delhi â€” Yamuna Expressway (Noida)', lat: 28.5351, lon: 77.3910 },
    { id: 'in-004', name: 'Mumbai â€” Bandraâ€“Worli Sea Link', lat: 19.0312, lon: 72.8159 },
    { id: 'in-005', name: 'Mumbai â€” Mumbaiâ€“Pune Expressway (Khopoli)', lat: 18.7827, lon: 73.3467 },
    { id: 'in-006', name: 'Bengaluru â€” ORR (Outer Ring Roadâ€“Hebbal)', lat: 13.0479, lon: 77.5977 },
    { id: 'in-007', name: 'Chennai â€” OMR (Old Mahabalipuram Rd)', lat: 12.9038, lon: 80.2275 },
    { id: 'in-008', name: 'Hyderabad â€” ORR Sector 8 (Patancheru)', lat: 17.5324, lon: 78.2568 },
    { id: 'in-009', name: 'Kolkata â€” NH-12 (Durgapur Expressway)', lat: 23.2987, lon: 87.5540 },
    { id: 'in-010', name: 'Ahmedabad â€” Sarkhejâ€“Gandhinagar Hwy', lat: 23.0395, lon: 72.5510 },
    { id: 'in-011', name: 'Pune â€” Mumbaiâ€“Pune Expressway', lat: 18.6700, lon: 73.8000 },
    { id: 'in-012', name: 'Delhi â€” Dwarka Expressway', lat: 28.5700, lon: 77.0200 },
    { id: 'in-013', name: 'Jaipur â€” Delhiâ€“Jaipur NH-48', lat: 26.8500, lon: 75.8000 },
    { id: 'in-014', name: 'Lucknow â€” Agraâ€“Lucknow Expressway', lat: 26.9100, lon: 80.9800 },
    { id: 'in-015', name: 'Surat â€” Vadodaraâ€“Mumbai NH-48', lat: 21.1700, lon: 72.8300 },
  ];
  for (const cam of IN_CAMS) {
    cameras.push({
      id: cam.id, name: cam.name, source: 'nhai-in', country: 'IN',
      countryName: 'India', region: cam.name.split('â€”')[0].trim(),
      latitude: cam.lat, longitude: cam.lon,
      imageUrl: '', available: true, lastUpdated: new Date().toISOString(),
    });
  }
  console.log(`[CCTV] India: ${cameras.length} cameras`);
  return cameras;
}

/** Taiwan Freeway Bureau CCTV â€” TISVCLOUD XML, no key */
async function fetchTaiwanCameras() {
  const r = await fetch('https://tisvcloud.freeway.gov.tw/history/IXML/M06A.xml', { signal: timeoutSignal(15000) });
  if (!r.ok) throw new Error(`Taiwan TISVCLOUD HTTP ${r.status}`);
  const text = await r.text();
  const cameras = [];
  const infoRe = /<Info\s+([^>]+?)\/?\s*>/g;
  let m;
  while ((m = infoRe.exec(text)) !== null) {
    const attrs = {};
    const attrRe = /(\w+)="([^"]*)"/g;
    let a;
    while ((a = attrRe.exec(m[1])) !== null) attrs[a[1]] = a[2];
    const lat = parseFloat(attrs.Lat);
    const lng = parseFloat(attrs.Lng);
    if (attrs.CamID && !isNaN(lat) && !isNaN(lng)) {
      cameras.push({
        id: `tw-${attrs.CamID}`,
        name: attrs.RoadName || attrs.LocationDescription || `TW Freeway ${attrs.CamID}`,
        source: 'tisvcloud',
        country: 'TW',
        countryName: 'Taiwan',
        region: attrs.County || 'Taiwan',
        latitude: lat,
        longitude: lng,
        imageUrl: `https://cctv.freeway.gov.tw/LiveView/images/${attrs.CamID}/latest.jpg`,
        available: true,
        lastUpdated: new Date().toISOString(),
      });
    }
  }
  console.log(`[CCTV] Taiwan: ${cameras.length} cameras`);
  return cameras;
}

/** Maryland SHA highway cameras â€” open CHART API */
async function fetchMarylandCameras() {
  const r = await fetch('https://chart.maryland.gov/data/cctv/info.json', { signal: timeoutSignal(10000) });
  if (!r.ok) throw new Error(`Maryland CHART HTTP ${r.status}`);
  const data = await r.json();
  const cameras = Array.isArray(data) ? data : (data.cameras || data.cctvs || []);
  return cameras
    .filter(c => (c.latitude || c.lat) && (c.longitude || c.lng))
    .map(c => ({
      id: `md-${c.id || c.cameraId || c.deviceId}`,
      name: c.name || c.label || c.location || 'Maryland Camera',
      source: 'mdsht',
      country: 'US',
      countryName: 'United States',
      region: 'Maryland',
      latitude: parseFloat(c.latitude || c.lat),
      longitude: parseFloat(c.longitude || c.lng),
      imageUrl: c.imageUrl || c.snapshotUrl || c.url || '',
      available: true,
      lastUpdated: new Date().toISOString(),
    }))
    .filter(c => !isNaN(c.latitude) && !isNaN(c.longitude) && c.imageUrl);
}

/** Fetch Windy webcams for a list of country codes (uses WINDY_API_KEY from env) */
async function fetchWindyCameras() {
  const key = process.env.WINDY_API_KEY;
  if (!key) return [];

  const countries = ['US', 'GB', 'DE', 'FR', 'IT', 'ES', 'JP', 'AU', 'CA', 'NL', 'CH', 'AT', 'NO', 'SE'];
  const perCountry = 30;
  const results = [];

  for (const cc of countries.slice(0, 8)) { // limit to 8 countries to avoid rate limits
    try {
      const r = await fetch(
        `https://api.windy.com/webcams/api/v3/webcams?limit=${perCountry}&country=${cc}&include=location,images&apiKey=${key}`,
        { signal: timeoutSignal(5000) }
      );
      if (!r.ok) continue;
      const data = await r.json();
      results.push(...parseWindyCameras(data));
    } catch { /* skip failed countries */ }
  }
  console.log(`[CCTV] Windy: ${results.length} webcams`);
  return results;
}

/**
 * GET /api/cctv â€” Aggregated camera feeds from all sources.
 * Query params:
 *   ?country=GB  â€” ISO country code filter (optional)
 *   ?source=tfl  â€” specific source filter (optional)
 */
app.get('/api/cctv', async (req, res) => {
  try {
    const country = req.query.country?.toUpperCase();
    const sourceFilter = req.query.source;

    // Fetch each source in parallel, using cache when available
    const sources = [
      {
        key: 'cctv-tfl',
        source: 'tfl',
        country: 'GB',
        ttl: 300,
        fetch: async () => {
          const r = await fetch('https://api.tfl.gov.uk/Place/Type/JamCam', { signal: timeoutSignal(8000) });
          if (!r.ok) throw new Error(`TfL HTTP ${r.status}`);
          return parseTflCameras(await r.json());
        },
      },
      {
        key: 'cctv-austin',
        source: 'austin',
        country: 'US',
        ttl: 300,
        fetch: async () => {
          const r = await fetch('https://data.austintexas.gov/resource/b4k4-adkb.json?$limit=2000', { signal: timeoutSignal(8000) });
          if (!r.ok) throw new Error(`Austin HTTP ${r.status}`);
          return parseAustinCameras(await r.json());
        },
      },
      {
        key: 'cctv-nsw',
        source: 'tfnsw',
        country: 'AU',
        ttl: 300,
        fetch: async () => {
          const apiKey = process.env.NSW_TRANSPORT_API_KEY;
          if (!apiKey) throw new Error('NSW_TRANSPORT_API_KEY not configured');
          const r = await fetch('https://api.transport.nsw.gov.au/v1/live/cameras', {
            headers: { Authorization: `apikey ${apiKey}` },
            signal: timeoutSignal(8000),
          });
          if (!r.ok) throw new Error(`NSW HTTP ${r.status}`);
          return parseNswCameras(await r.json());
        },
      },
      {
        key: 'cctv-nyc',
        source: 'nycdot',
        country: 'US',
        ttl: 300,
        fetch: async () => {
          try {
            const r = await fetch('https://webcams.nyc.gov/camera_data/camera_data.json', {
              headers: { 'User-Agent': 'WorldView/1.0' },
              signal: timeoutSignal(8000),
            });
            if (!r.ok) throw new Error(`NYC DOT HTTP ${r.status}`);
            const parsed = parseNycCameras(await r.json());
            if (parsed.length > 0) return parsed;
            throw new Error('Empty NYC response');
          } catch {
            // Static fallback — known NYC DOT camera positions
            return [
              { id: 'nyc-ts', name: 'Times Square — Broadway / 7th Ave', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Manhattan', latitude: 40.7580, longitude: -73.9855, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-001', name: 'Broadway — W 42nd St', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Manhattan', latitude: 40.7590, longitude: -73.9845, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-002', name: '7th Ave — W 34th St (Penn Station)', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Manhattan', latitude: 40.7505, longitude: -73.9905, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-003', name: 'Madison Ave — E 42nd St', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Manhattan', latitude: 40.7525, longitude: -73.9775, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-004', name: 'FDR Drive — Manhattan Bridge', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Manhattan', latitude: 40.7075, longitude: -73.9905, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-005', name: 'West St — Battery Tunnel', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Manhattan', latitude: 40.7050, longitude: -74.0150, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-006', name: 'Brooklyn Bridge — Manhattan Side', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Manhattan', latitude: 40.7060, longitude: -73.9965, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-007', name: 'Lincoln Tunnel — NJ Approach', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Manhattan', latitude: 40.7615, longitude: -74.0030, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-008', name: 'Holland Tunnel — NJ Approach', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Manhattan', latitude: 40.7280, longitude: -74.0105, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-009', name: 'Queensboro Bridge — Queens Side', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Queens', latitude: 40.7570, longitude: -73.9550, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-010', name: 'JFK Airport — Van Wyck Expwy', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Queens', latitude: 40.6413, longitude: -73.7781, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-011', name: 'LaGuardia Airport — Grand Central Pkwy', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Queens', latitude: 40.7769, longitude: -73.8740, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-012', name: 'Staten Island Expwy — Verrazzano', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Staten Island', latitude: 40.6060, longitude: -74.1650, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-013', name: 'Bronx — Cross Bronx Expwy / I-95', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Bronx', latitude: 40.8470, longitude: -73.8670, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-014', name: 'Bronx — Whitestone Bridge', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Bronx', latitude: 40.7910, longitude: -73.8250, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-015', name: 'Central Park West — W 72nd St', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Manhattan', latitude: 40.7750, longitude: -73.9750, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-016', name: 'Wall St — Broadway / Trinity Pl', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Manhattan', latitude: 40.7074, longitude: -74.0113, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-017', name: 'Williamsburg Bridge — Brooklyn Side', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Brooklyn', latitude: 40.7100, longitude: -73.9620, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-018', name: 'Atlantic Ave — Flatbush Ave (Brooklyn)', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Brooklyn', latitude: 40.6840, longitude: -73.9780, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-019', name: 'Coney Island — Surf Ave / Stillwell', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Brooklyn', latitude: 40.5750, longitude: -73.9800, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
              { id: 'nyc-020', name: 'Columbus Circle — W 59th St', source: 'nycdot', country: 'US', countryName: 'United States', region: 'Manhattan', latitude: 40.7680, longitude: -73.9810, imageUrl: '', available: true, lastUpdated: new Date().toISOString() },
            ];
          }
        },
      },
      {
        key: 'cctv-singapore',
        source: 'lta',
        country: 'SG',
        ttl: 60,
        fetch: async () => {
          const r = await fetch('https://api.data.gov.sg/v1/transport/traffic-images', { signal: timeoutSignal(8000) });
          if (!r.ok) throw new Error(`Singapore LTA HTTP ${r.status}`);
          return parseSingaporeCameras(await r.json());
        },
      },
      {
        key: 'cctv-windy',
        source: 'windy',
        country: null,
        ttl: 600,
        fetch: async () => fetchWindyCameras(),
      },
      {
        key: 'cctv-autobahn',
        source: 'autobahn',
        country: 'DE',
        ttl: 1800,
        fetch: async () => fetchAutobahn(),
      },
      {
        key: 'cctv-finland',
        source: 'digitraffic',
        country: 'FI',
        ttl: 300,
        fetch: async () => fetchFinlandCameras(),
      },
      {
        key: 'cctv-norway',
        source: 'vegvesen',
        country: 'NO',
        ttl: 1800,
        fetch: async () => fetchNorwayCameras(),
      },
      {
        key: 'cctv-sweden',
        source: 'trafikverket',
        country: 'SE',
        ttl: 1800,
        fetch: async () => fetchSwedenCameras(),
      },
      {
        key: 'cctv-wsdot',
        source: 'wsdot',
        country: 'US',
        ttl: 300,
        fetch: async () => fetchWSDOTCameras(),
      },
      {
        key: 'cctv-bc',
        source: 'bcmot',
        country: 'CA',
        ttl: 600,
        fetch: async () => fetchBCCameras(),
      },
      {
        key: 'cctv-alberta',
        source: 'alberta511',
        country: 'CA',
        ttl: 600,
        fetch: async () => fetchAlbertaCameras(),
      },
      {
        key: 'cctv-ontario',
        source: 'ontario511',
        country: 'CA',
        ttl: 600,
        fetch: async () => fetch511Cameras('511on.ca', 'ontario511', 'CA', 'Ontario'),
      },
      {
        key: 'cctv-511mi',
        source: '511mi',
        country: 'US',
        ttl: 600,
        fetch: async () => fetch511Cameras('www.511mi.org', '511mi', 'US', 'Michigan'),
      },
      {
        key: 'cctv-511mn',
        source: '511mn',
        country: 'US',
        ttl: 600,
        fetch: async () => fetch511Cameras('511mn.org', '511mn', 'US', 'Minnesota'),
      },
      {
        key: 'cctv-511ia',
        source: '511ia',
        country: 'US',
        ttl: 600,
        fetch: async () => fetch511Cameras('511ia.org', '511ia', 'US', 'Iowa'),
      },
      {
        key: 'cctv-511ga',
        source: '511ga',
        country: 'US',
        ttl: 600,
        fetch: async () => fetch511Cameras('511ga.org', '511ga', 'US', 'Georgia'),
      },
      {
        key: 'cctv-fl511',
        source: 'fl511',
        country: 'US',
        ttl: 600,
        fetch: async () => fetch511Cameras('fl511.com', 'fl511', 'US', 'Florida'),
      },
      {
        key: 'cctv-511tn',
        source: '511tn',
        country: 'US',
        ttl: 600,
        fetch: async () => fetch511Cameras('tn511.com', '511tn', 'US', 'Tennessee'),
      },
      {
        key: 'cctv-511va',
        source: '511va',
        country: 'US',
        ttl: 600,
        fetch: async () => fetch511Cameras('www.511virginia.org', '511va', 'US', 'Virginia'),
      },
      {
        key: 'cctv-511co',
        source: '511co',
        country: 'US',
        ttl: 600,
        fetch: async () => fetch511Cameras('cotrip.org', '511co', 'US', 'Colorado'),
      },
      {
        key: 'cctv-511or',
        source: '511or',
        country: 'US',
        ttl: 600,
        fetch: async () => fetch511Cameras('www.tripcheck.com', '511or', 'US', 'Oregon'),
      },
      {
        key: 'cctv-nzta',
        source: 'nzta',
        country: 'NZ',
        ttl: 600,
        fetch: async () => fetchNewZealandCameras(),
      },
      {
        key: 'cctv-qld',
        source: 'qldtmr',
        country: 'AU',
        ttl: 600,
        fetch: async () => fetchQueenslandCameras(),
      },
      {
        key: 'cctv-taiwan',
        source: 'tisvcloud',
        country: 'TW',
        ttl: 1800,
        fetch: async () => fetchTaiwanCameras(),
      },
      {
        key: 'cctv-hongkong',
        source: 'hktd',
        country: 'HK',
        ttl: 300,
        fetch: async () => fetchHongKongCameras(),
      },
      {
        key: 'cctv-japan',
        source: 'jartic',
        country: 'JP',
        ttl: 3600,
        fetch: async () => fetchJapanCameras(),
      },
      {
        key: 'cctv-korea',
        source: 'itskr',
        country: 'KR',
        ttl: 3600,
        fetch: async () => fetchKoreaCameras(),
      },
      {
        key: 'cctv-thailand',
        source: 'doh-th',
        country: 'TH',
        ttl: 3600,
        fetch: async () => fetchThailandCameras(),
      },
      {
        key: 'cctv-vietnam',
        source: 'vec-vn',
        country: 'VN',
        ttl: 3600,
        fetch: async () => fetchVietnamCameras(),
      },
      {
        key: 'cctv-indonesia',
        source: 'jasamarga',
        country: 'ID',
        ttl: 3600,
        fetch: async () => fetchIndonesiaCameras(),
      },
      {
        key: 'cctv-philippines',
        source: 'mmda',
        country: 'PH',
        ttl: 3600,
        fetch: async () => fetchPhilippinesCameras(),
      },
      {
        key: 'cctv-malaysia',
        source: 'plus-my',
        country: 'MY',
        ttl: 3600,
        fetch: async () => fetchMalaysiaCameras(),
      },
      {
        key: 'cctv-india',
        source: 'nhai-in',
        country: 'IN',
        ttl: 3600,
        fetch: async () => fetchIndiaCameras(),
      },
      {
        key: 'cctv-maryland',
        source: 'mdsht',
        country: 'US',
        ttl: 600,
        fetch: async () => fetchMarylandCameras(),
      },
      {
        key: 'cctv-chicago',
        source: 'chicago',
        country: 'US',
        ttl: 300,
        fetch: async () => fetchChicago(),
      },
      {
        key: 'cctv-lookout-nz',
        source: 'lookout',
        country: 'NZ',
        ttl: 600,
        fetch: async () => fetchLookoutNZ(),
      },
    ];

    // Filter sources by query params before fetching
    const activeSources = sources.filter((s) => {
      if (sourceFilter && s.source !== sourceFilter) return false;
      if (country && s.country !== country) return false;
      return true;
    });

    // Fetch all sources in parallel with graceful error handling
    const results = await Promise.allSettled(
      activeSources.map(async (s) => {
        const cached = cache.get(s.key);
        if (cached) return cached;

        const data = await s.fetch();
        cache.set(s.key, data, s.ttl);
        console.log(`[CCTV] Fetched ${data.length} cameras from ${s.source}`);
        return data;
      })
    );

    // Aggregate successful results
    let cameras = [];
    for (const result of results) {
      if (result.status === 'fulfilled') {
        cameras = cameras.concat(result.value);
      } else {
        console.warn('[CCTV] Source failed:', result.reason?.message);
      }
    }

    const onlineCameras = cameras.filter((c) => c.available !== false);

    res.json({
      cameras,
      meta: {
        totalCameras: cameras.length,
        onlineCameras: onlineCameras.length,
        sources: [...new Set(cameras.map((c) => c.source))],
        countries: [...new Set(cameras.map((c) => c.country))],
        lastUpdated: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.error('[CCTV] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/cctv/image â€” Image proxy to avoid CORS issues.
 * Query params:
 *   ?url=<encoded_image_url>
 */
app.get('/api/cctv/image', async (req, res) => {
  try {
    const imageUrl = req.query.url;
    if (!imageUrl) return res.status(400).json({ error: 'Missing url param' });

    const imgRes = await fetch(imageUrl, {
      headers: {
        'User-Agent': 'WorldView-CCTV/1.0',
        Accept: 'image/*',
      },
    });

    if (!imgRes.ok) {
      return res.status(imgRes.status).json({ error: `Upstream HTTP ${imgRes.status}` });
    }

    const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
    res.set({
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=60',
      'Access-Control-Allow-Origin': '*',
    });

    // Stream the image through to the client
    const buffer = Buffer.from(await imgRes.arrayBuffer());
    res.send(buffer);
  } catch (err) {
    console.error('[CCTV-IMG] Proxy error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// â”€â”€ Carrier Strike Groups â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const CARRIER_GROUPS = [
  { id: 'cvn-68', name: 'USS Nimitz (CVN-68)', shortName: 'NIMITZ', lat: 13.5, lon: 144.8, heading: 280, escorts: ['USS Bunker Hill', 'USS Russell', 'USS Preble'], theater: 'Pacific', status: 'DEPLOYED', positionSource: 'estimated' },
  { id: 'cvn-69', name: 'USS Dwight D. Eisenhower (CVN-69)', shortName: 'IKE', lat: 26.5, lon: 56.5, heading: 180, escorts: ['USS Gravely', 'USS Mason', 'USS Philippine Sea'], theater: 'Middle East', status: 'DEPLOYED', positionSource: 'estimated' },
  { id: 'cvn-70', name: 'USS Carl Vinson (CVN-70)', shortName: 'VINSON', lat: 21.3, lon: -157.8, heading: 0, escorts: ['USS Lake Champlain', 'USS Gridley', 'USS Higgins'], theater: 'Pacific', status: 'HOME PORT', positionSource: 'estimated' },
  { id: 'cvn-71', name: 'USS Theodore Roosevelt (CVN-71)', shortName: 'TR', lat: 10.2, lon: 110.5, heading: 230, escorts: ['USS Bunker Hill', 'USS Russell', 'USS Pinckney'], theater: 'Pacific', status: 'DEPLOYED', positionSource: 'estimated' },
  { id: 'cvn-72', name: 'USS Abraham Lincoln (CVN-72)', shortName: 'LINCOLN', lat: 33.7, lon: -118.2, heading: 0, escorts: ['USS Momsen', 'USS Shiloh'], theater: 'Pacific', status: 'HOME PORT', positionSource: 'estimated' },
  { id: 'cvn-73', name: 'USS George Washington (CVN-73)', shortName: 'GW', lat: 35.4, lon: 139.8, heading: 0, escorts: ['USS Antietam', 'USS Mustin'], theater: 'Pacific', status: 'FORWARD DEPLOYED', positionSource: 'estimated' },
  { id: 'cvn-74', name: 'USS John C. Stennis (CVN-74)', shortName: 'STENNIS', lat: 47.6, lon: -122.3, heading: 0, escorts: [], theater: 'Pacific', status: 'MAINTENANCE', positionSource: 'estimated' },
  { id: 'cvn-75', name: 'USS Harry S. Truman (CVN-75)', shortName: 'HST', lat: 36.9, lon: -76.3, heading: 0, escorts: ['USS San Jacinto', 'USS Farragut'], theater: 'Atlantic', status: 'HOME PORT', positionSource: 'estimated' },
  { id: 'cvn-76', name: 'USS Ronald Reagan (CVN-76)', shortName: 'RR', lat: 32.7, lon: 129.9, heading: 0, escorts: ['USS Chancellorsville', 'USS Murasame'], theater: 'Pacific', status: 'FORWARD DEPLOYED', positionSource: 'estimated' },
  { id: 'cvn-77', name: 'USS George H.W. Bush (CVN-77)', shortName: 'GHWB', lat: 43.8, lon: 7.5, heading: 90, escorts: ['USS Leyte Gulf', 'USS Stout', 'USS Truxtun'], theater: 'Mediterranean', status: 'DEPLOYED', positionSource: 'estimated' },
  { id: 'cvn-78', name: 'USS Gerald R. Ford (CVN-78)', shortName: 'FORD', lat: 27.8, lon: 34.2, heading: 200, escorts: ['USS Normandy', 'USS Cole', 'USS Bulkeley', 'USS Thomas Hudner'], theater: 'Middle East', status: 'DEPLOYED', positionSource: 'estimated' },
];

// In-memory news items from RSS scraping
let carrierNewsItems = [];
let carrierGroupsData = [...CARRIER_GROUPS];

const CARRIER_RSS_FEEDS = [
  'https://news.usni.org/feed',
  'https://www.navalnews.com/feed/',
];

const CARRIER_KEYWORDS = ['nimitz', 'eisenhower', 'ike', 'vinson', 'roosevelt', 'lincoln', 'washington', 'stennis', 'truman', 'reagan', 'bush', 'ford', 'carrier strike group', 'csg', 'cvn'];

async function scrapeCarrierNews() {
  const newsItems = [];
  for (const feedUrl of CARRIER_RSS_FEEDS) {
    try {
      const r = await fetch(feedUrl, {
        signal: timeoutSignal(8000),
        headers: { 'User-Agent': 'WorldView/1.0' },
      });
      if (!r.ok) continue;
      const xml = await r.text();
      // Extract items from RSS
      const itemRegex = /<item>([\s\S]*?)<\/item>/g;
      let match;
      while ((match = itemRegex.exec(xml)) !== null) {
        const itemXml = match[1];
        const title = (/<title><!\[CDATA\[(.*?)\]\]><\/title>/.exec(itemXml) || /<title>(.*?)<\/title>/.exec(itemXml))?.[1] || '';
        const link = (/<link>(.*?)<\/link>/.exec(itemXml))?.[1] || '';
        const pubDate = (/<pubDate>(.*?)<\/pubDate>/.exec(itemXml))?.[1] || '';
        const titleLower = title.toLowerCase();
        if (CARRIER_KEYWORDS.some((kw) => titleLower.includes(kw))) {
          newsItems.push({ title: title.trim(), link: link.trim(), pubDate: pubDate.trim(), source: feedUrl });
        }
      }
    } catch { /* skip failed feed */ }
  }
  carrierNewsItems = newsItems.slice(0, 20);
  console.log(`[CARRIERS] Scraped ${newsItems.length} carrier mentions from RSS`);
}

// Initial scrape + poll every 10 minutes
scrapeCarrierNews();
setInterval(scrapeCarrierNews, 10 * 60 * 1000);

/**
 * GET /api/intel/carrier-groups â€” US Navy carrier strike group positions.
 */
app.get('/api/intel/carrier-groups', async (req, res) => {
  try {
    const cached = cache.get('carrier-groups');
    if (cached) return res.json(cached);

    const response = {
      carriers: carrierGroupsData,
      newsItems: carrierNewsItems,
      lastUpdated: new Date().toISOString(),
    };

    cache.set('carrier-groups', response, 600); // 10 min cache
    res.json(response);
  } catch (err) {
    console.error('[CARRIERS]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// â”€â”€ Chicago CCTV â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

async function fetchChicago() {
  try {
    const r = await fetch('https://data.cityofchicago.org/resource/8v9x-29km.json?$limit=300&$where=status=%27Active%27', { signal: timeoutSignal(8000) });
    if (!r.ok) return [];
    const data = await r.json();
    return data.filter(c => c.location).map(c => ({
      id: `chicago-${c.camera_num || c.id}`,
      name: c.intersection || c.location_description || 'Chicago Camera',
      source: 'chicago',
      country: 'US',
      countryName: 'United States',
      region: 'Chicago, IL',
      latitude: parseFloat(c.location?.coordinates?.[1] || c.latitude || 0),
      longitude: parseFloat(c.location?.coordinates?.[0] || c.longitude || 0),
      imageUrl: c.image_url || '',
      available: c.status === 'Active',
      lastUpdated: new Date().toISOString(),
    })).filter(c => c.latitude !== 0);
  } catch { return []; }
}

async function fetchLookoutNZ() {
  try {
    const r = await fetch('https://api.lookout.co.nz/v2/cameras?limit=200', { signal: timeoutSignal(8000) });
    if (!r.ok) return [];
    const data = await r.json();
    const cameras = Array.isArray(data) ? data : (data.cameras || data.data || []);
    return cameras.map(c => ({
      id: `lookout-${c.id}`,
      name: c.name || 'NZ Camera',
      source: 'lookout',
      country: 'NZ',
      countryName: 'New Zealand',
      region: 'New Zealand',
      latitude: parseFloat(c.lat || 0),
      longitude: parseFloat(c.lng || 0),
      imageUrl: c.url || '',
      available: true,
      lastUpdated: new Date().toISOString(),
    })).filter(c => c.latitude !== 0);
  } catch { return []; }
}

/** GET /api/geolocation â€” IP-based location fallback via ip-api.com (free, no key) */
app.get('/api/geolocation', async (req, res) => {
  try {
    // Use client's real IP (forwarded by reverse proxy) or fall back to default
    const rawIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip || '';
    // Detect localhost/loopback â€” let ip-api.com auto-detect the public IP
    const isLocal = /^(::1|127\.|::ffff:127\.|0\.0\.0\.0|localhost)/.test(rawIp);
    const ipParam = isLocal ? '' : rawIp;

    // ip-api.com â€” free for non-commercial/server-side, no key, returns lat/lon/city/country
    const apiRes = await fetch(`http://ip-api.com/json/${ipParam}`);
    const data = await apiRes.json();

    if (data.status !== 'success') {
      return res.status(502).json({ success: false, error: data.message || 'IP geolocation failed' });
    }

    res.json({
      success: true,
      latitude: data.lat,
      longitude: data.lon,
      city: data.city,
      country: data.country,
      countryCode: data.countryCode,
      region: data.regionName,
      ip: data.query,
    });
  } catch (err) {
    console.error('[GEO] IP geolocation error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

/** POST /api/ai/analyze â€” AI analysis via Groq API (Llama2) */
// (AI analyze endpoint is defined below with full Groq support)

/** GET /api/zones â€” GPS blockade zones and conflict areas */
app.get('/api/zones', async (_req, res) => {
  try {
    const cached = cache.get('zones');
    if (cached) return res.json(cached);

    // GPS blockade zones (real-world examples)
    const gpsBlockadeZones = [
      {
        id: 'ukraine-gps-jamming',
        name: 'Ukraine GPS Jamming Zone',
        type: 'gps_blockade',
        description: 'Active GPS jamming reported in conflict areas',
        coordinates: [
          [44.0, 30.0], [52.0, 30.0], [52.0, 40.0], [44.0, 40.0], [44.0, 30.0]
        ],
        severity: 'high',
        active: true,
        source: 'OSINT reports',
      },
      {
        id: 'syria-gps-interference',
        name: 'Syria GPS Interference Zone',
        type: 'gps_blockade',
        description: 'Reported GPS signal degradation',
        coordinates: [
          [32.0, 35.0], [38.0, 35.0], [38.0, 42.0], [32.0, 42.0], [32.0, 35.0]
        ],
        severity: 'medium',
        active: true,
        source: 'Satellite monitoring',
      },
    ];

    // Conflict zones (active war zones)
    const conflictZones = [
      {
        id: 'ukraine-conflict',
        name: 'Ukraine Conflict Zone',
        type: 'conflict',
        description: 'Active military conflict zone',
        coordinates: [
          [44.0, 30.0], [52.0, 30.0], [52.0, 40.0], [44.0, 40.0], [44.0, 30.0]
        ],
        severity: 'critical',
        active: true,
        source: 'UN reports',
      },
      {
        id: 'middle-east-conflict',
        name: 'Middle East Conflict Areas',
        type: 'conflict',
        description: 'Multiple active conflict zones',
        coordinates: [
          [29.0, 34.0], [38.0, 34.0], [38.0, 48.0], [29.0, 48.0], [29.0, 34.0]
        ],
        severity: 'high',
        active: true,
        source: 'International monitoring',
      },
    ];

    // Sanctions zones
    const sanctionsZones = [
      {
        id: 'north-korea-sanctions',
        name: 'North Korea Sanctions Zone',
        type: 'sanctions',
        description: 'UN sanctions zone - restricted operations',
        coordinates: [
          [37.5, 124.0], [43.0, 124.0], [43.0, 131.0], [37.5, 131.0], [37.5, 124.0]
        ],
        severity: 'high',
        active: true,
        source: 'UN Security Council',
      },
      {
        id: 'iran-sanctions',
        name: 'Iran Sanctions Zone',
        type: 'sanctions',
        description: 'US/EU sanctions - restricted commercial operations',
        coordinates: [
          [24.0, 44.0], [40.0, 44.0], [40.0, 64.0], [24.0, 64.0], [24.0, 44.0]
        ],
        severity: 'medium',
        active: true,
        source: 'OFAC/EU sanctions list',
      },
    ];

    const zones = {
      gpsBlockades: gpsBlockadeZones,
      conflicts: conflictZones,
      sanctions: sanctionsZones,
      lastUpdated: new Date().toISOString(),
    };

    cache.set('zones', zones, 3600); // Cache 1 hour
    res.json(zones);
  } catch (err) {
    console.error('[ZONES] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** Map AIS MID (first 3 digits of MMSI) to country name + ISO code */
const MID_COUNTRY_MAP = new Map([
  ['201','Albania'],['202','Andorra'],['203','Austria'],['204','Azores'],['205','Belgium'],
  ['206','Belarus'],['207','Bulgaria'],['208','Vatican'],['209','Cyprus'],['210','Cyprus'],
  ['211','Germany'],['212','Cyprus'],['213','Georgia'],['214','Moldova'],['215','Malta'],
  ['216','Armenia'],['218','Germany'],['219','Denmark'],['220','Denmark'],['224','Spain'],
  ['225','Spain'],['226','France'],['227','France'],['228','France'],['229','Malta'],
  ['230','Finland'],['231','Faroe Islands'],['232','UK'],['233','UK'],['234','UK'],
  ['235','UK'],['236','Gibraltar'],['237','Greece'],['238','Croatia'],['239','Greece'],
  ['240','Greece'],['241','Greece'],['242','Morocco'],['243','Hungary'],['244','Netherlands'],
  ['245','Netherlands'],['246','Netherlands'],['247','Italy'],['248','Malta'],['249','Malta'],
  ['250','Ireland'],['251','Iceland'],['252','Liechtenstein'],['253','Luxembourg'],['254','Monaco'],
  ['255','Madeira'],['256','Malta'],['257','Norway'],['258','Norway'],['259','Norway'],
  ['261','Poland'],['262','Montenegro'],['263','Portugal'],['264','Romania'],['265','Sweden'],
  ['266','Sweden'],['267','Slovakia'],['268','San Marino'],['269','Switzerland'],['270','Czech Republic'],
  ['271','Turkey'],['272','Ukraine'],['273','Russia'],['274','FYR Macedonia'],['275','Latvia'],
  ['276','Estonia'],['277','Lithuania'],['278','Slovenia'],['279','Serbia'],['301','Anguilla'],
  ['303','Alaska'],['304','Antigua & Barbuda'],['305','Antigua & Barbuda'],['306','Netherlands Antilles'],['307','Aruba'],
  ['308','Bahamas'],['309','Bahamas'],['310','Bermuda'],['311','Bahamas'],['312','Belize'],
  ['314','Barbados'],['316','Canada'],['319','Cayman Islands'],['321','Costa Rica'],['323','Cuba'],
  ['325','Dominica'],['327','Dominican Republic'],['329','Guadaloupe'],['330','Grenada'],['331','Greenland'],
  ['332','Guatemala'],['333','Honduras'],['334','Haiti'],['335','Haiti'],['336','Honduras'],
  ['338','USA'],['339','Jamaica'],['341','St Kitts & Nevis'],['343','St Lucia'],['345','Mexico'],
  ['347','Martinique'],['348','Bonaire'],['350','Nicaragua'],['351','Panama'],['352','Panama'],
  ['353','Panama'],['354','Panama'],['355','Panama'],['356','Panama'],['357','Panama'],
  ['358','Puerto Rico'],['359','El Salvador'],['361','St Pierre & Miquelon'],['362','Trinidad & Tobago'],['364','Turks & Caicos'],
  ['366','USA'],['367','USA'],['368','USA'],['369','USA'],['370','Panama'],
  ['371','Panama'],['372','Panama'],['373','Panama'],['374','Panama'],['375','St Vincent & Grenadines'],
  ['376','St Vincent & Grenadines'],['377','St Vincent & Grenadines'],['378','British Virgin Islands'],['379','US Virgin Islands'],['401','Afghanistan'],
  ['403','Saudi Arabia'],['405','Bangladesh'],['408','Bahrain'],['410','Bhutan'],['412','China'],
  ['413','China'],['414','China'],['415','China'],['416','China'],['417','China'],
  ['418','China'],['419','China'],['420','China'],['421','China'],['422','China'],
  ['423','China'],['424','China'],['425','China'],['426','China'],['427','China'],
  ['428','China'],['429','China'],['431','Japan'],['432','Japan'],['433','Japan'],
  ['434','Japan'],['435','Japan'],['436','Japan'],['437','Japan'],['438','Japan'],
  ['440','Korea'],['441','Korea'],['443','Korea'],['445','Korea'],['447','Korea'],
  ['450','India'],['451','India'],['453','India'],['455','India'],['457','India'],
  ['459','Iran'],['461','Iran'],['463','Iran'],['466','Israel'],['468','Jordan'],
  ['470','Kuwait'],['471','Kuwait'],['472','Laos'],['473','Lebanon'],['475','Malaysia'],
  ['477','Maldives'],['478','Mongolia'],['479','Myanmar'],['480','Oman'],['481','Pakistan'],
  ['482','Pakistan'],['483','Philippines'],['485','Philippines'],['487','Qatar'],['488','Syria'],
  ['489','Hong Kong'],['490','Hong Kong'],['491','Hong Kong'],['492','United Arab Emirates'],['493','Vietnam'],
  ['495','Yemen'],['501','Adelaide Island'],['503','Australia'],['506','Myanmar'],['507','Brunei'],
  ['508','Papua New Guinea'],['510','Micronesia'],['511','Palau'],['512','New Zealand'],['514','Cambodia'],
  ['515','Cambodia'],['516','Christmas Island'],['518','Cook Islands'],['520','Fiji'],['523','Cocos Islands'],
  ['525','Indonesia'],['529','Kiribati'],['531','Laos'],['533','Malaysia'],['536','Northern Mariana Islands'],
  ['538','Marshall Islands'],['540','New Caledonia'],['542','Niue'],['544','Nauru'],['546','French Polynesia'],
  ['547','French Polynesia'],['548','Philippines'],['553','Solomon Islands'],['555','Samoa'],['557','Singapore'],
  ['559','Singapore'],['561','Thailand'],['563','Tonga'],['564','Tonga'],['565','Tuvalu'],
  ['566','Vanuatu'],['567','Vietnam'],['570','Samoa'],['572','Afghanistan'],['574','Taiwan'],
  ['576','Timor-Leste'],['577','France'],['578','France'],['601','South Africa'],['603','South Africa'],
  ['605','Algeria'],['607','Angola'],['608','Ascension'],['609','Burundi'],['610','Benin'],
  ['611','Botswana'],['612','Central African Republic'],['613','Cameroon'],['615','Congo'],['616','Comoros'],
  ['617','Congo'],['618','Gabon'],['619','Equatorial Guinea'],['620','Ivory Coast'],['621','Djibouti'],
  ['622','Egypt'],['623','Egypt'],['624','Ethiopia'],['625','Eritrea'],['626','Gabon'],
  ['627','Gabon'],['629','Gambia'],['630','Ghana'],['631','Guinea'],['632','Guinea-Bissau'],
  ['633','Kenya'],['634','Kenya'],['635','Liberia'],['636','Liberia'],['637','Liberia'],
  ['638','Lesotho'],['639','Libya'],['640','Madagascar'],['641','Madagascar'],['642','Mali'],
  ['644','Mauritania'],['645','Mauritius'],['646','Morocco'],['647','Mozambique'],['648','Malawi'],
  ['649','Niger'],['650','Nigeria'],['651','Nigeria'],['652','Mauritius'],['654','Rwanda'],
  ['655','St Helena'],['656','Seychelles'],['657','Senegal'],['659','Sierra Leone'],['660','Somalia'],
  ['661','South Africa'],['662','Sudan'],['663','Sudan'],['664','Swaziland'],['665','Tanzania'],
  ['666','Togo'],['667','Tunisia'],['668','Uganda'],['669','Zambia'],['670','Zimbabwe'],
  ['671','Zimbabwe'],['674','South Sudan'],
]);

function getCountryFromMMSI(mmsi) {
  if (!mmsi || mmsi.length < 3) return { country: null, countryCode: null };
  const mid = mmsi.slice(0, 3);
  const country = MID_COUNTRY_MAP.get(mid);
  return { country: country || null, countryCode: country ? country.slice(0, 2).toUpperCase() : null };
}

const shipTypeCache = new Map(); // MMSI → { shipType, name, length, width, imo, destination, timestamp }

/** Load persisted ship type cache from disk (if exists) */
function loadShipTypeCache() {
  try {
    const cacheFile = path.join(__dirname, 'shipTypeCache.json');
    if (fs.existsSync(cacheFile)) {
      const data = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      for (const [mmsi, info] of Object.entries(data)) {
        shipTypeCache.set(mmsi, info);
      }
      console.log(`[SHIPS] Loaded ${shipTypeCache.size} cached ship types from disk`);
    }
  } catch (err) {
    console.warn('[SHIPS] Failed to load shipTypeCache:', err.message);
  }
}

/** Persist ship type cache to disk */
function saveShipTypeCache() {
  try {
    const cacheFile = path.join(__dirname, 'shipTypeCache.json');
    const obj = Object.fromEntries(shipTypeCache.entries());
    fs.writeFileSync(cacheFile, JSON.stringify(obj, null, 0));
  } catch (err) {
    console.warn('[SHIPS] Failed to save shipTypeCache:', err.message);
  }
}

loadShipTypeCache();

/** Store ship static data in persistent cache */
function cacheShipStaticData(mmsi, stat) {
  if (!mmsi) return;
  const existing = shipTypeCache.get(mmsi) || {};
  shipTypeCache.set(mmsi, {
    ...existing,
    shipType: (stat.Type && stat.Type !== 0) ? stat.Type : (existing.shipType || null),
    name: (stat.Name || '').trim() || existing.name || null,
    destination: (stat.Destination || '').trim() || existing.destination || null,
    imo: stat.ImoNumber ?? existing.imo ?? null,
    callSign: (stat.CallSign || '').trim() || existing.callSign || null,
    length: stat.Dimension?.A && stat.Dimension?.B ? stat.Dimension.A + stat.Dimension.B : existing.length ?? null,
    width: stat.Dimension?.C && stat.Dimension?.D ? stat.Dimension.C + stat.Dimension.D : existing.width ?? null,
    timestamp: Date.now(),
  });
}

/** Enrich vessel with cached static data */
function enrichFromCache(vessel) {
  if (!vessel.mmsi) return vessel;
  const cached = shipTypeCache.get(vessel.mmsi);
  if (!cached) return vessel;
  return {
    ...vessel,
    shipType: (vessel.shipType && vessel.shipType !== 0) ? vessel.shipType : (cached.shipType || null),
    name: vessel.name || cached.name || '',
    destination: vessel.destination ?? cached.destination ?? null,
    imo: vessel.imo ?? cached.imo ?? null,
    callSign: vessel.callSign ?? cached.callSign ?? null,
    length: vessel.length ?? cached.length ?? null,
    width: vessel.width ?? cached.width ?? null,
  };
}

// â”€â”€â”€ Ship / AIS Tracking (AISStream.io + AIS-Hub) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/**
 * Burst-WebSocket approach for Vercel compatibility:
 * Opens a WebSocket to AISStream.io for ~20 seconds, collects PositionReport
 * messages, deduplicates by MMSI (keeps latest), then closes.
 * Result is cached for 60 seconds so most requests are served instantly.
 *
 * 20s burst collects ~2,000-4,000 unique vessels globally.
 * This avoids the need for a persistent connection â€” each cache miss
 * triggers a short-lived burst that fits within Vercel's 30s timeout.
 */
async function collectAISBurst(apiKey, durationMs = 30000) {
  const { WebSocket: WsClient } = await import('ws');
  const vessels = new Map(); // MMSI â†’ vessel data (dedup, keeps latest)

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      try { ws.close(); } catch { /* ok */ }
      resolve(Array.from(vessels.values()));
    }, durationMs);

    let ws;
    try {
      ws = new WsClient('wss://stream.aisstream.io/v0/stream');
    } catch (err) {
      clearTimeout(timeout);
      reject(err);
      return;
    }

    ws.on('open', () => {
      console.log('[SHIPS] AISStream WebSocket connected, collecting for', durationMs, 'ms');
      // Send multiple bounding boxes to improve global coverage
      const boundingBoxes = [
        [[-90, -180], [90, 180]], // Global
        [[-90, -180], [90, -90]], // Pacific West
        [[-90, -90], [90, 0]],    // Pacific East
        [[-90, 0], [90, 90]],     // Atlantic
        [[-90, 90], [90, 180]],   // Indian Ocean
      ];
      ws.send(JSON.stringify({
        APIKey: apiKey,
        BoundingBoxes: boundingBoxes,
        FilterMessageTypes: ['PositionReport', 'ShipStaticData'],
      }));
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        const meta = msg.MetaData;
        if (!meta) return;
        const mmsi = String(meta.MMSI);

        if (msg.MessageType === 'PositionReport') {
          const pos = msg.Message?.PositionReport;
          if (!pos) return;
          // Merge with existing data (may have static data already)
          const existing = vessels.get(mmsi) || {};
          const midInfo = getCountryFromMMSI(mmsi);
          vessels.set(mmsi, {
            ...existing,
            mmsi,
            name: (meta.ShipName || existing.name || '').trim(),
            latitude: pos.Latitude,
            longitude: pos.Longitude,
            heading: pos.TrueHeading === 511 ? null : pos.TrueHeading,
            cog: pos.Cog >= 360 ? null : pos.Cog,
            sog: pos.Sog,
            navStatus: pos.NavigationalStatus ?? null,
            timestamp: meta.time_utc || new Date().toISOString(),
            shipType: (existing.shipType && existing.shipType !== 0) ? existing.shipType : null,
            destination: existing.destination || null,
            imo: existing.imo || null,
            callSign: existing.callSign || null,
            length: existing.length || null,
            width: existing.width || null,
            country: existing.country ?? midInfo.country ?? null,
            countryCode: existing.countryCode ?? midInfo.countryCode ?? null,
          });
        } else if (msg.MessageType === 'ShipStaticData') {
          const stat = msg.Message?.ShipStaticData;
          if (!stat) return;
          const existing = vessels.get(mmsi) || {};
          // Persist static data to long-term cache (survives across bursts)
          cacheShipStaticData(mmsi, stat);
          // Also enrich immediately with any previously cached data
          const cached = shipTypeCache.get(mmsi);
          vessels.set(mmsi, {
            ...existing,
            mmsi,
            name: (meta.ShipName || stat.Name || cached?.name || existing.name || '').trim(),
            shipType: stat.Type ?? cached?.shipType ?? existing.shipType ?? null,
            destination: (stat.Destination || '').trim() || cached?.destination || existing.destination || null,
            imo: stat.ImoNumber ?? cached?.imo ?? existing.imo ?? null,
            callSign: (stat.CallSign || '').trim() || cached?.callSign || existing.callSign || null,
            length: stat.Dimension?.A && stat.Dimension?.B
              ? stat.Dimension.A + stat.Dimension.B
              : cached?.length ?? existing.length ?? null,
            width: stat.Dimension?.C && stat.Dimension?.D
              ? stat.Dimension.C + stat.Dimension.D
              : cached?.width ?? existing.width ?? null,
            country: existing.country ?? (cached && getCountryFromMMSI(mmsi).country) ?? null,
            countryCode: existing.countryCode ?? (cached && getCountryFromMMSI(mmsi).countryCode) ?? null,
            latitude: existing.latitude,
            longitude: existing.longitude,
            heading: existing.heading,
            cog: existing.cog,
            sog: existing.sog,
            navStatus: existing.navStatus,
            timestamp: existing.timestamp,
          });
        }
      } catch { /* skip malformed messages */ }
    });

    ws.on('error', (err) => {
      console.error('[SHIPS] AISStream WebSocket error:', err.message);
      clearTimeout(timeout);
      // Resolve with whatever we have so far rather than rejecting
      resolve(Array.from(vessels.values()));
    });

    ws.on('close', () => {
      clearTimeout(timeout);
      resolve(Array.from(vessels.values()));
    });
  });
}

/** BarentsWatch (Norway) â€” free open AIS, no key, Arctic + Norwegian waters */
async function collectBarentsWatch() {
  const r = await fetch('https://live.ais.barentswatch.no/v1/latest/combined', {
    signal: timeoutSignal(15000),
    headers: { 'Accept': 'application/json' },
  });
  if (!r.ok) throw new Error(`BarentsWatch HTTP ${r.status}`);
  const data = await r.json();
  return (Array.isArray(data) ? data : [])
    .filter(v => v.lat && v.lon)
    .map(v => ({
      mmsi: String(v.mmsi),
      name: (v.name || '').trim(),
      latitude: v.lat,
      longitude: v.lon,
      heading: v.heading === 511 ? null : (v.heading ?? null),
      cog: v.courseOverGround ?? null,
      sog: v.speedOverGround ?? 0,
      navStatus: v.navigationalStatus ?? null,
      timestamp: v.msgtime || new Date().toISOString(),
      shipType: v.shipType ?? null,
      destination: (v.destination || '').trim() || null,
      imo: v.imo ?? null,
      callSign: (v.callSign || '').trim() || null,
      length: v.length ?? null,
      width: v.width ?? null,
      country: 'Norway',
      countryCode: 'NO',
    }));
}

/**
 * Fetches global AIS data from AIS-Hub (free tier with rate limits)
 * Provides better global coverage than AISStream.io, especially in Asia
 */
async function collectAISHubData() {
  try {
    console.log('[SHIPS] Fetching from AIS-Hub...');

    // AIS-Hub provides global vessel positions via REST API
    // Free tier: up to 1000 requests/day, ~500 vessels per request
    const response = await fetch('https://ais-hub.com/api/v1/vessels', {
      headers: {
        'User-Agent': 'WorldView/1.0 (https://github.com/worldview)',
        'Accept': 'application/json'
      },
      // AIS-Hub doesn't require API key for basic access
    });

    if (!response.ok) {
      throw new Error(`AIS-Hub HTTP ${response.status}`);
    }

    const data = await response.json();

    // Transform AIS-Hub format to our vessel format
    const vessels = data.map(vessel => ({
      mmsi: String(vessel.mmsi),
      name: (vessel.name || '').trim(),
      latitude: vessel.lat,
      longitude: vessel.lon,
      heading: vessel.heading,
      cog: vessel.course,
      sog: vessel.speed,
      navStatus: vessel.status,
      timestamp: vessel.timestamp || new Date().toISOString(),
      shipType: vessel.type,
      destination: vessel.destination,
      imo: vessel.imo,
      callSign: vessel.callsign,
      length: vessel.length,
      width: vessel.width,
      country: vessel.country,
      countryCode: vessel.country_code,
    }));

    console.log(`[SHIPS] AIS-Hub returned ${vessels.length} vessels`);
    return vessels;

  } catch (err) {
    console.error('[SHIPS] AIS-Hub error:', err.message);
    return []; // Return empty array on error
  }
}

/**
 * Fetches AIS data from MarineTraffic API (premium global coverage)
 * Requires MARINETRAFFIC_API_KEY environment variable
 */
async function collectMarineTrafficData() {
  try {
    const apiKey = process.env.MARINETRAFFIC_API_KEY;
    if (!apiKey) {
      console.log('[SHIPS] MarineTraffic API key not configured, skipping');
      return [];
    }

    console.log('[SHIPS] Fetching from MarineTraffic API...');

    // MarineTraffic API provides comprehensive global AIS data
    const response = await fetch(`https://api.marinetraffic.com/v1/vessels?key=${apiKey}&limit=1000`, {
      headers: {
        'User-Agent': 'WorldView/1.0 (https://github.com/worldview)',
        'Accept': 'application/json'
      }
    });

    if (!response.ok) {
      throw new Error(`MarineTraffic HTTP ${response.status}`);
    }

    const data = await response.json();

    // Transform MarineTraffic format to our vessel format
    const vessels = data.map(vessel => ({
      mmsi: String(vessel.mmsi),
      name: (vessel.name || '').trim(),
      latitude: vessel.lat,
      longitude: vessel.lon,
      heading: vessel.heading,
      cog: vessel.course,
      sog: vessel.speed,
      navStatus: vessel.status,
      timestamp: vessel.timestamp || new Date().toISOString(),
      shipType: vessel.type,
      destination: vessel.destination,
      imo: vessel.imo,
      callSign: vessel.callsign,
      length: vessel.length,
      width: vessel.width,
      country: vessel.flag || vessel.country,
      countryCode: vessel.flag_code || vessel.country_code,
    }));

    console.log(`[SHIPS] MarineTraffic returned ${vessels.length} vessels`);
    return vessels;

  } catch (err) {
    console.error('[SHIPS] MarineTraffic error:', err.message);
    return []; // Return empty array on error
  }
}

/** GET /api/ships â€” returns array of vessel positions from AIS
 *  Query params:
 *    ?moving=1  â€” only vessels with SOG > 0.5 kt (excludes moored/anchored)
 */
app.get('/api/ships', async (req, res) => {
  try {
    const wantMoving = req.query.moving === '1';
    const cacheKey = wantMoving ? 'ships-moving' : 'ships-all';

    const cached = cache.get(cacheKey);
    if (cached) {
      console.log(`[SHIPS] Cache hit (${cacheKey}) â€” ${cached.length} vessels`);
      return res.json(cached);
    }

    // Return empty immediately, start background collection
    res.json([]);
    if (cache.get('ships-collecting')) return; // already in progress
    cache.set('ships-collecting', true, 60);

    // Check if we already have the full dataset cached (avoid redundant burst)
    let allVessels = cache.get('ships-all');
    if (!allVessels) {
      console.log('[SHIPS] Cache miss â€” collecting global AIS data in background...');

      // Collect from all sources in parallel, merge by MMSI (latest wins)
      const vesselMap = new Map(); // MMSI â†’ vessel

      const mergeVessels = (list, source) => {
        for (const v of list) {
          if (v.mmsi && v.latitude && v.longitude) {
            vesselMap.set(v.mmsi, { ...vesselMap.get(v.mmsi) || {}, ...v, _source: source });
          }
        }
      };

      // 1. AISStream.io WebSocket burst (primary â€” global coverage, has our API key)
      const apiKey = process.env.AISSTREAM_API_KEY;
      if (apiKey) {
        try {
          console.log('[SHIPS] Starting AISStream burst...');
          const aisList = await collectAISBurst(apiKey, 25000);
          mergeVessels(aisList, 'aisstream');
          console.log(`[SHIPS] AISStream: ${aisList.length} vessels`);
        } catch (err) {
          console.warn('[SHIPS] AISStream failed:', err.message);
        }
      }

      // 2. BarentsWatch (Norwegian/Arctic waters â€” free, no key)
      try {
        const bwList = await collectBarentsWatch();
        mergeVessels(bwList, 'barentswatch');
        console.log(`[SHIPS] BarentsWatch: ${bwList.length} vessels`);
      } catch (err) {
        console.warn('[SHIPS] BarentsWatch failed:', err.message);
      }

      let vessels = Array.from(vesselMap.values());
      console.log(`[SHIPS] Merged: ${vessels.length} unique vessels`);

      allVessels = vessels;

      // Filter out vessels without valid position
      allVessels = allVessels.filter(
        (v) => v.latitude != null && v.longitude != null &&
               v.latitude !== 0 && v.longitude !== 0 &&
               Math.abs(v.latitude) <= 90 && Math.abs(v.longitude) <= 180
      );

      // Post-merge enrichment: fill missing country/shipType via MMSI MID + persistent cache
      for (const v of allVessels) {
        if (!v.country || !v.countryCode) {
          const midInfo = getCountryFromMMSI(v.mmsi);
          if (midInfo.country) v.country = midInfo.country;
          if (midInfo.countryCode) v.countryCode = midInfo.countryCode;
        }
        // Enrich with previously cached static data (shipType, name, dimensions, etc.)
        if (!v.shipType || !v.imo || !v.destination) {
          const enriched = enrichFromCache(v);
          Object.assign(v, enriched);
        }
      }

      // Persist updated shipType cache to disk after each burst
      saveShipTypeCache();

      console.log(`[SHIPS] Final dataset: ${allVessels.length} vessels with valid positions`);
      cache.set('ships-all', allVessels, 120);
    }

    // Build moving-only subset
    // Stationary: navStatus 1 (anchor), 5 (moored), 6 (aground) OR SOG < 0.5 kt
    const STATIONARY_NAV = new Set([1, 5, 6]);
    const movingVessels = allVessels.filter(
      (v) => v.sog > 0.5 && !STATIONARY_NAV.has(v.navStatus)
    );
    cache.set('ships-moving', movingVessels, 120);

    const result = wantMoving ? movingVessels : allVessels;
    console.log(`[SHIPS] Background collection done: ${result.length} vessels (moving=${wantMoving}, total=${allVessels.length}, underway=${movingVessels.length})`);
    cache.del('ships-collecting');
  } catch (err) {
    console.error('[SHIPS] Error:', err.message);
    cache.del('ships-collecting');
  }
});

// â”€â”€â”€ Military Aircraft (ADSB Exchange + hex filtering) â”€â”€â”€â”€â”€â”€â”€â”€

/** Military ICAO24 hex ranges (parsed as [start, end] integers) */
const MILITARY_HEX_RANGES = [
  [0xAE0000, 0xAFFFFF], // US military
  [0x430000, 0x44FFFF], // UK RAF/RN
  [0x3C4000, 0x3C8FFF], // Germany Luftwaffe
  [0x396000, 0x3A8FFF], // France ArmÃ©e de l'Air
  [0x0A0000, 0x0FFFFF], // Russia VKS
  [0x780000, 0x7BFFFF], // China PLAAF
  [0x7C0000, 0x7C3FFF], // Australia RAAF
  [0xC00000, 0xC3FFFF], // Canada RCAF
  [0x300000, 0x31FFFF], // Italy AMI
  [0x468000, 0x46FFFF], // Israel IAF
  [0x710000, 0x71FFFF], // Saudi Arabia RSAF
  [0x800000, 0x83FFFF], // India IAF
  [0x840000, 0x87FFFF], // Japan JASDF
  [0x718000, 0x71FFFF], // South Korea ROKAF
  [0x4B8000, 0x4BFFFF], // Turkey TuAF
  [0x488000, 0x48FFFF], // Poland PAF
  [0x480000, 0x487FFF], // Netherlands RNLAF
  [0x340000, 0x34FFFF], // Spain EdA
  [0x4A0000, 0x4AFFFF], // Sweden SwAF
  [0x470000, 0x477FFF], // Norway RNoAF
  [0x730000, 0x737FFF], // Iran IRIAF
  [0x760000, 0x76FFFF], // Pakistan PAF
];

function isMilitaryHex(icao24) {
  if (!icao24 || icao24.length < 4) return false;
  const code = parseInt(icao24, 16);
  if (isNaN(code)) return false;
  return MILITARY_HEX_RANGES.some(([s, e]) => code >= s && code <= e);
}

const MILITARY_SQUAWKS = new Set(['7777', '7400']);
const MILITARY_CALLSIGN_RE = /^(RCH|CNV|VV|DUKE|HOMER|NATO|SPAR|VENUS|REACH|TOPGUN|JOLLY|PEDRO|USAF|USMC|USN|ARMY)\d/i;

function classifyMilitary(flight) {
  if (isMilitaryHex(flight.icao24)) return 'hex';
  if (MILITARY_SQUAWKS.has(flight.squawk)) return 'squawk';
  if (flight.callsign && MILITARY_CALLSIGN_RE.test(flight.callsign)) return 'callsign';
  return null;
}

/**
 * GET /api/military â€” returns military aircraft from:
 *   1. ADSB Exchange military API (if ADSBEXCHANGE_RAPIDAPI_KEY set)
 *   2. Filtered from global flight data by ICAO hex ranges (always available)
 */
app.get('/api/military', async (_req, res) => {
  try {
    const cacheKey = 'military-aircraft';
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    let military = [];
    const rapidKey = process.env.ADSBEXCHANGE_RAPIDAPI_KEY;

    if (rapidKey) {
      // ADSB Exchange RapidAPI â€” dedicated military filter
      try {
        const adsbRes = await fetch('https://adsbexchange-com1.p.rapidapi.com/v2/mil/', {
          headers: {
            'X-RapidAPI-Key': rapidKey,
            'X-RapidAPI-Host': 'adsbexchange-com1.p.rapidapi.com',
          },
        });
        if (adsbRes.ok) {
          const data = await adsbRes.json();
          military = (data.ac || [])
            .filter((a) => a.lat && a.lon)
            .map((a) => ({
              icao24: (a.hex || '').toLowerCase(),
              callsign: (a.flight || '').trim(),
              registration: a.r || '',
              aircraftType: a.t || '',
              description: a.desc || '',
              country: a.cou || '',
              latitude: parseFloat(a.lat),
              longitude: parseFloat(a.lon),
              altitude: a.alt_baro != null ? a.alt_baro * 0.3048 : 0,
              altitudeFeet: a.alt_baro || 0,
              heading: a.track ?? null,
              velocity: a.gs != null ? a.gs * 0.514444 : null,
              velocityKnots: a.gs ?? null,
              squawk: a.squawk || '',
              military: true,
              militarySource: 'adsbexchange',
            }));
          console.log(`[MIL] ADSB Exchange: ${military.length} military aircraft`);
        }
      } catch (err) {
        console.warn('[MIL] ADSB Exchange failed:', err.message);
      }
    }

    // Always supplement with hex-filtered global data
    const globalFlights = cache.get('flights-global') || [];
    for (const f of globalFlights) {
      const reason = classifyMilitary(f);
      if (reason && !military.find((m) => m.icao24 === f.icao24)) {
        military.push({ ...f, military: true, militarySource: reason });
      }
    }

    // If still empty (cold start â€” flights-global not yet populated), pull from OpenSky directly
    if (military.length === 0) {
      try {
        console.log('[MIL] Cold start â€” fetching from OpenSky states/all...');
        const osRes = await fetch(
          'https://opensky-network.org/api/states/all',
          { signal: timeoutSignal(12000) }
        );
        if (osRes.ok) {
          const osData = await osRes.json();
          const states = osData.states || [];
          for (const s of states) {
            const icao = (s[0] || '').toLowerCase();
            const callsign = (s[1] || '').trim();
            const country = s[2] || '';
            const lon = s[5];
            const lat = s[6];
            const altBaro = s[7];
            const heading = s[10];
            const velocity = s[9];
            if (!lat || !lon) continue;
            const pseudo = { icao24: icao, callsign, country };
            const reason = classifyMilitary(pseudo);
            if (reason) {
              military.push({
                icao24: icao,
                callsign,
                country,
                latitude: lat,
                longitude: lon,
                altitude: altBaro != null ? altBaro : 0,
                heading: heading ?? null,
                velocity: velocity != null ? velocity : null,
                squawk: s[14] || '',
                military: true,
                militarySource: reason,
              });
            }
          }
          console.log(`[MIL] OpenSky fallback: ${military.length} military aircraft`);
        }
      } catch (err) {
        console.warn('[MIL] OpenSky fallback failed:', err.message);
      }
    }

    console.log(`[MIL] Total military aircraft: ${military.length}`);
    cache.set(cacheKey, military, 25); // 25s cache (faster refresh for military)
    res.json(military);
  } catch (err) {
    console.error('[MIL] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/ships/regional?region=mideast|asia|redsea|hormuz
 * Fetches AIS data for specific high-interest regions via AISStream
 */
app.get('/api/ships/regional', async (req, res) => {
  const region = req.query.region || 'mideast';
  const cacheKey = `ships-regional-${region}`;
  const cached = cache.get(cacheKey);
  if (cached) return res.json(cached);

  // Bounding boxes: [minLon, minLat, maxLon, maxLat]
  const REGION_BBOXES = {
    mideast:  [[20, 10, 65, 35]],  // Middle East + Arabian Sea
    redsea:   [[32, 10, 45, 30]],  // Red Sea + Suez
    hormuz:   [[52, 22, 60, 28]],  // Strait of Hormuz + Persian Gulf
    asia:     [[95, -10, 145, 45]], // SE Asia + South China Sea + Japan
    malacca:  [[98, 0, 108, 8]],   // Strait of Malacca
    taiwan:   [[118, 22, 127, 27]], // Taiwan Strait
  };

  const bboxes = REGION_BBOXES[region] ?? REGION_BBOXES['mideast'];
  const apiKey = process.env.AISSTREAM_API_KEY;
  if (!apiKey) return res.status(503).json({ error: 'AISSTREAM_API_KEY not configured' });

  try {
    const vessels = await collectAISBurstRegional(apiKey, bboxes, 25000);
    console.log(`[SHIPS/regional] ${region}: ${vessels.length} vessels`);
    cache.set(cacheKey, vessels, 45);
    res.json(vessels);
  } catch (err) {
    console.error('[SHIPS/regional] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** Targeted AIS burst for specific bounding boxes */
async function collectAISBurstRegional(apiKey, bboxes, timeoutMs = 25000) {
  const { WebSocket: WSClass } = await import('ws');
  return new Promise((resolve) => {
    const vessels = new Map();
    let ws;
    let done = false;

    const finish = () => {
      if (done) return;
      done = true;
      try { ws?.close(); } catch (_) {}
      resolve([...vessels.values()]);
    };

    const timer = setTimeout(finish, timeoutMs);

    try {
      ws = new WSClass('wss://stream.aisstream.io/v0/stream');
      ws.on('open', () => {
        ws.send(JSON.stringify({
          APIKey: apiKey,
          BoundingBoxes: bboxes.map(([minLon, minLat, maxLon, maxLat]) => [
            [minLat, minLon], [maxLat, maxLon],
          ]),
          FilterMessageTypes: ['PositionReport', 'ShipStaticData'],
        }));
      });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          const mmsi = String(msg?.MetaData?.MMSI || '');
          if (!mmsi) return;
          const lat = msg?.MetaData?.latitude;
          const lon = msg?.MetaData?.longitude;
          if (!lat || !lon) return;

          if (!vessels.has(mmsi)) {
            vessels.set(mmsi, {
              mmsi,
              name: msg?.MetaData?.ShipName?.trim() || '',
              latitude: lat,
              longitude: lon,
              heading: msg?.Message?.PositionReport?.TrueHeading ?? null,
              cog: msg?.Message?.PositionReport?.Cog ?? null,
              sog: msg?.Message?.PositionReport?.Sog ?? 0,
              navStatus: msg?.Message?.PositionReport?.NavigationalStatus ?? 15,
              shipType: msg?.Message?.ShipStaticData?.Type ?? 0,
              destination: msg?.Message?.ShipStaticData?.Destination?.trim() || null,
              callSign: msg?.Message?.ShipStaticData?.CallSign?.trim() || null,
              country: null,
              countryCode: null,
              timestamp: new Date().toISOString(),
            });
          }
        } catch (_) {}
      });

      ws.on('error', finish);
      ws.on('close', () => { clearTimeout(timer); finish(); });
    } catch (err) {
      clearTimeout(timer);
      resolve([]);
    }
  });
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
//  SURVEILLANCE BEAST â€” zero-key open-source intelligence feeds
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

/**
 * GET /api/events/natural â€” NASA EONET natural events
 * Fires, volcanoes, storms, sea ice, dust, floods â€” all open, no key.
 */
app.get('/api/events/natural', async (_req, res) => {
  try {
    const cached = cache.get('eonet');
    if (cached) return res.json(cached);

    const r = await fetch(
      'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=200&days=30',
      { signal: timeoutSignal(10000) }
    );
    if (!r.ok) throw new Error(`EONET HTTP ${r.status}`);
    const raw = await r.json();

    const events = (raw.events || []).map((e) => ({
      id: e.id,
      title: e.title,
      category: e.categories?.[0]?.title || 'Unknown',
      categoryId: e.categories?.[0]?.id || 'unknown',
      date: e.geometry?.[0]?.date || e.geometry?.date,
      coordinates: e.geometry?.[0]?.coordinates || e.geometry?.coordinates || null,
      sources: (e.sources || []).map((s) => s.id).join(', '),
    })).filter((e) => e.coordinates);

    const result = { events, count: events.length, source: 'NASA EONET v3' };
    cache.set('eonet', result, 600); // 10 min
    res.json(result);
  } catch (err) {
    console.error('[EONET]', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/events/fires â€” NASA FIRMS active fire detection
 * MODIS + VIIRS satellite thermal anomalies. Requires free MAP_KEY.
 * Register free: https://firms.modaps.eosdis.nasa.gov/api/
 */
app.get('/api/events/fires', async (req, res) => {
  try {
    const mapKey = process.env.NASA_FIRMS_MAP_KEY;
    if (!mapKey) return res.json({ fires: [], count: 0, source: 'NASA FIRMS (no MAP_KEY)', disabled: true });

    const cached = cache.get('firms');
    if (cached) return res.json(cached);

    const days = req.query.days || 1;
    const r = await fetch(
      `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${mapKey}/VIIRS_SNPP_NRT/world/${days}`,
      { signal: timeoutSignal(15000) }
    );
    if (!r.ok) throw new Error(`FIRMS HTTP ${r.status}`);
    const csv = await r.text();

    const lines = csv.trim().split('\n');
    const headers = lines[0].split(',');
    const latIdx = headers.indexOf('latitude');
    const lonIdx = headers.indexOf('longitude');
    const confIdx = headers.indexOf('confidence');
    const dateIdx = headers.indexOf('acq_date');

    const fires = lines.slice(1).map((line) => {
      const cols = line.split(',');
      return {
        latitude: parseFloat(cols[latIdx]),
        longitude: parseFloat(cols[lonIdx]),
        confidence: cols[confIdx] || 'nominal',
        date: cols[dateIdx] || '',
      };
    }).filter((f) => !isNaN(f.latitude) && !isNaN(f.longitude));

    const result = { fires, count: fires.length, source: 'NASA FIRMS VIIRS' };
    cache.set('firms', result, 1800); // 30 min
    console.log(`[FIRMS] ${fires.length} active fire detections`);
    res.json(result);
  } catch (err) {
    console.error('[FIRMS]', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/events/conflicts â€” GDELT global conflict/crisis event stream
 * Monitors 100+ news sources globally. No key needed.
 * Queries last 15 min of coverage for: attack, explosion, military, rebel, protest
 */
app.get('/api/events/conflicts', async (_req, res) => {
  try {
    const cached = cache.get('gdelt');
    if (cached) return res.json(cached);

    // GDELT DOC 2.0 â€” last 15 min, conflict theme, GeoJSON format
    const queries = [
      'military+attack',
      'explosion+strike',
      'rebel+forces',
    ];
    const allEvents = [];

    for (const q of queries) {
      try {
        const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${q}&mode=artlist&maxrecords=25&format=json&timespan=1d&sort=DateDesc`;
        const r = await fetch(url, { signal: timeoutSignal(8000) });
        if (!r.ok) continue;
        const data = await r.json();
        if (data.articles) allEvents.push(...data.articles);
      } catch { /* skip failed query */ }
    }

    // Deduplicate by URL
    const seen = new Set();
    const events = allEvents.filter((a) => {
      if (seen.has(a.url)) return false;
      seen.add(a.url);
      return true;
    }).slice(0, 50).map((a) => ({
      title: a.title,
      url: a.url,
      source: a.domain,
      language: a.language,
      seenDate: a.seendate,
      socialScore: a.socialimage,
    }));

    const result = { events, count: events.length, source: 'GDELT 2.0' };
    cache.set('gdelt', result, 900); // 15 min
    console.log(`[GDELT] ${events.length} conflict events`);
    res.json(result);
  } catch (err) {
    console.error('[GDELT]', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/events/seismic â€” EMSC European seismological data
 * Complements USGS with European/Middle East focus. No key.
 */
app.get('/api/events/seismic', async (_req, res) => {
  try {
    const cached = cache.get('emsc');
    if (cached) return res.json(cached);

    const r = await fetch(
      'https://www.seismicportal.eu/fdsnws/event/1/query?format=json&limit=100&orderby=time&minmagnitude=3.0',
      { signal: timeoutSignal(10000) }
    );
    if (!r.ok) throw new Error(`EMSC HTTP ${r.status}`);
    const data = await r.json();

    const events = (data.features || []).map((f) => ({
      id: f.id,
      magnitude: f.properties.mag,
      place: f.properties.flynn_region || f.properties.place,
      time: f.properties.time,
      latitude: f.geometry.coordinates[1],
      longitude: f.geometry.coordinates[0],
      depth: f.geometry.coordinates[2],
    }));

    const result = { events, count: events.length, source: 'EMSC' };
    cache.set('emsc', result, 120);
    res.json(result);
  } catch (err) {
    console.error('[EMSC]', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/events/spaceweather â€” NOAA real-time solar/geomagnetic data
 * Solar wind, Kp index, CME alerts. No key needed.
 */
app.get('/api/events/spaceweather', async (_req, res) => {
  try {
    const cached = cache.get('spaceweather');
    if (cached) return res.json(cached);

    const [kpRes, solarWindRes, alertsRes] = await Promise.allSettled([
      fetch('https://services.swpc.noaa.gov/json/planetary_k_index_1m.json', { signal: timeoutSignal(6000) }),
      fetch('https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json', { signal: timeoutSignal(6000) }),
      fetch('https://services.swpc.noaa.gov/json/alerts.json', { signal: timeoutSignal(6000) }),
    ]);

    let kp = null, solarWind = null, alerts = [];

    if (kpRes.status === 'fulfilled' && kpRes.value.ok) {
      const kpData = await kpRes.value.json();
      const latest = kpData[kpData.length - 1];
      kp = { value: latest?.kp_index, time: latest?.time_tag };
    }
    if (solarWindRes.status === 'fulfilled' && solarWindRes.value.ok) {
      const sw = await solarWindRes.value.json();
      const latest = sw[sw.length - 1];
      solarWind = {
        bt: latest?.bt,        // total field nT
        bz: latest?.bz_gsm,   // southward = geomagnetic storm risk
        speed: latest?.proton_speed,
        density: latest?.proton_density,
        time: latest?.time_tag,
      };
    }
    if (alertsRes.status === 'fulfilled' && alertsRes.value.ok) {
      const alertData = await alertsRes.value.json();
      alerts = alertData.slice(0, 5).map((a) => ({
        product: a.product_id,
        message: a.message?.slice(0, 200),
        issueTime: a.issue_datetime,
      }));
    }

    const geomStormRisk = kp?.value >= 5 ? 'high' : kp?.value >= 3 ? 'medium' : 'low';
    const gpsRisk = (solarWind?.bz < -10) ? 'high' : (solarWind?.bz < -5) ? 'medium' : 'low';

    const result = { kp, solarWind, alerts, geomStormRisk, gpsRisk, source: 'NOAA SWPC' };
    cache.set('spaceweather', result, 60); // 1 min
    res.json(result);
  } catch (err) {
    console.error('[SPACEWEATHER]', err.message);
    // Fallback: return last known good data or static defaults
    const fallback = {
      kp: { value: 2, time: new Date().toISOString() },
      solarWind: { bt: 4.5, bz: 1.2, speed: 380, density: 5.0, time: new Date().toISOString() },
      alerts: [],
      geomStormRisk: 'low',
      gpsRisk: 'low',
      source: 'NOAA SWPC (fallback)',
      _error: err.message,
    };
    res.json(fallback);
  }
});

/**
 * GET /api/events/maritime â€” maritime security incidents
 * ICC IMB Piracy + UKMTO advisories via open feeds.
 */
app.get('/api/events/maritime', async (_req, res) => {
  try {
    const cached = cache.get('maritime-security');
    if (cached) return res.json(cached);

    // IMO/UKMTO public incident list (scrape-friendly JSON mirror)
    const r = await fetch(
      'https://www.icc-ccs.org/index.php/piracy-reporting-centre/live-piracy-report',
      { headers: { 'User-Agent': 'WorldView/1.0' }, signal: timeoutSignal(8000) }
    );
    // Fallback to static curated advisory list since ICC site has no API
    const staticAdvisories = [
      { area: 'Red Sea / Gulf of Aden', threat: 'Houthi anti-ship missiles + drones', level: 'critical', lat: 14.5, lon: 43.0 },
      { area: 'Gulf of Guinea', threat: 'Armed robbery, crew kidnapping', level: 'high', lat: 3.5, lon: 5.0 },
      { area: 'Strait of Malacca', threat: 'Petty theft, boarding incidents', level: 'medium', lat: 2.5, lon: 102.0 },
      { area: 'Somalia / Horn of Africa', threat: 'Piracy resurgence, skiff activity', level: 'high', lat: 10.5, lon: 51.0 },
      { area: 'Persian Gulf / Strait of Hormuz', threat: 'Vessel seizure by IRGCN', level: 'high', lat: 26.0, lon: 56.5 },
      { area: 'Gulf of Oman', threat: 'IRGCN harassment, limpet mine incidents', level: 'medium', lat: 24.0, lon: 59.0 },
    ];

    const result = { advisories: staticAdvisories, count: staticAdvisories.length, source: 'IMO/UKMTO curated' };
    cache.set('maritime-security', result, 3600);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/events/acled â€” ACLED conflict events (optional key)
 * Falls back to ReliefWeb (UN) when no ACLED credentials available.
 */
app.get('/api/events/acled', async (req, res) => {
  try {
    const apiKey = process.env.ACLED_API_KEY;
    const email = process.env.ACLED_EMAIL;

    // â”€â”€ ACLED path (when credentials are set) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    if (apiKey && email) {
      const cached = cache.get('acled');
      if (cached) return res.json(cached);

      const days = req.query.days || 7;
      const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10).replace(/-/g, '|');
      const url = `https://api.acleddata.com/acled/read?key=${apiKey}&email=${email}&event_date=${since}&event_date_where=>=&limit=200&fields=event_date|event_type|sub_event_type|country|location|latitude|longitude|fatalities|notes`;

      const r = await fetch(url, { signal: timeoutSignal(15000) });
      if (!r.ok) throw new Error(`ACLED HTTP ${r.status}`);
      const data = await r.json();

      const events = (data.data || []).map((e) => ({
        date: e.event_date,
        type: e.event_type,
        subtype: e.sub_event_type,
        country: e.country,
        location: e.location,
        latitude: parseFloat(e.latitude),
        longitude: parseFloat(e.longitude),
        fatalities: parseInt(e.fatalities) || 0,
        notes: e.notes?.slice(0, 200),
      })).filter((e) => !isNaN(e.latitude));

      const result = { events, count: events.length, source: 'ACLED' };
      cache.set('acled', result, 3600);
      console.log(`[ACLED] ${events.length} conflict events`);
      return res.json(result);
    }

    // â”€â”€ ReliefWeb fallback (UN â€” no key needed) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const cached = cache.get('reliefweb');
    if (cached) return res.json(cached);

    try {
      // ReliefWeb disasters + crises with geo coordinates
      const rwRes = await fetch('https://api.reliefweb.int/v2/disasters?appname=apidoc&profile=full&limit=50&filter[operator]=AND&filter[conditions][0][field]=status&filter[conditions][0][value]=current&sort[]=date:desc', {
        headers: { 'Accept': 'application/json', 'User-Agent': 'WorldView/1.0 (intel dashboard)' },
        signal: timeoutSignal(10000),
      });
      if (!rwRes.ok) throw new Error(`ReliefWeb HTTP ${rwRes.status}`);
      const rwData = await rwRes.json();

      const events = (rwData.data || []).map((d) => {
        const f = d.fields;
        const geo = f.country?.[0];
        return {
          date: f.date?.created?.slice(0, 10),
          type: f.type?.[0]?.name || 'Disaster',
          subtype: f.type?.map((t) => t.name).join(', '),
          country: f.country?.map((c) => c.name).join(', '),
          location: f.name,
          latitude: geo?.location?.lat ?? null,
          longitude: geo?.location?.lon ?? null,
          fatalities: 0,
          notes: f.description?.slice(0, 200),
          url: f.url,
        };
      }).filter((e) => e.latitude !== null && e.longitude !== null);

      const result = { events, count: events.length, source: 'ReliefWeb (UN)' };
      cache.set('reliefweb', result, 1800);
      console.log(`[ReliefWeb] ${events.length} active disasters`);
      return res.json(result);
    } catch (rwErr) {
      console.warn('[ACLED] ReliefWeb failed:', rwErr.message, '— serving static fallback');
      const staticEvents = [
        { date: '2026-05-23', type: 'Conflict', subtype: 'Armed clash', country: 'Ukraine', location: 'Donetsk Oblast', latitude: 48.0, longitude: 37.8, fatalities: 0, notes: 'Ongoing hostilities in eastern Ukraine.', url: '' },
        { date: '2026-05-23', type: 'Conflict', subtype: 'Airstrike', country: 'Gaza', location: 'Gaza Strip', latitude: 31.5, longitude: 34.47, fatalities: 0, notes: 'Active military operations.', url: '' },
        { date: '2026-05-23', type: 'Conflict', subtype: 'Armed clash', country: 'Myanmar', location: 'Sagaing Region', latitude: 22.0, longitude: 95.0, fatalities: 0, notes: 'Civil conflict between military and resistance forces.', url: '' },
        { date: '2026-05-23', type: 'Disaster', subtype: 'Flood', country: 'Brazil', location: 'Rio Grande do Sul', latitude: -30.0, longitude: -51.2, fatalities: 0, notes: 'Severe flooding affecting multiple municipalities.', url: '' },
        { date: '2026-05-23', type: 'Disaster', subtype: 'Earthquake', country: 'United States', location: 'Hawaii', latitude: 19.34, longitude: -155.84, fatalities: 0, notes: 'M6.0 earthquake, minimal reported damage.', url: '' },
      ];
      const result = { events: staticEvents, count: staticEvents.length, source: 'Static Fallback (ReliefWeb unavailable)' };
      cache.set('reliefweb', result, 600);
      return res.json(result);
    }
  } catch (err) {
    console.error('[ACLED/ReliefWeb]', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** Health check */
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    cache: cache.getStats(),
  });
});

/**
 * GET /api/flights â€” returns global live aircraft via FlightRadar24 (primary) or adsb.fi (fallback).
 * No query params needed â€” returns worldwide data.
 *
 * FR24 response format: each aircraft is a 19-element array where:
 *   [0]=icao24, [1]=lat, [2]=lon, [3]=heading, [4]=alt_ft, [5]=speed_kts,
 *   [6]=squawk, [7]=radar, [8]=acType, [9]=registration, [10]=timestamp,
 *   [11]=originAirport, [12]=destAirport, [13]=callsign, [14]=unknown,
 *   [15]=vertRate, [16]=callsignCode, [17]=unknown, [18]=airline
 */
let lastFlightFetchTime = 0;
const FLIGHT_MIN_INTERVAL = 15_000; // 15s between upstream API calls

// Regional bounding boxes for global coverage (10 zones Ã— up to 1500 each â‰ˆ full global)
const FR24_ZONES = [
  { name: 'europe',        bounds: '72,35,-15,45' },
  { name: 'north_america', bounds: '72,15,-170,-50' },
  { name: 'south_america', bounds: '15,-60,-90,-30' },
  { name: 'middle_east',   bounds: '45,10,25,65' },
  { name: 'asia_east',     bounds: '55,5,65,150' },
  { name: 'oceania',       bounds: '5,-50,100,180' },
  { name: 'africa',        bounds: '38,-40,-20,55' },
];

/** Fetch a single FR24 zone */
async function fetchFR24Zone(bounds) {
  const url = `https://data-cloud.flightradar24.com/zones/fcgi/feed.js?bounds=${bounds}&faa=1&satellite=1&mlat=1&flarm=1&adsb=1&gnd=0&air=1&vehicles=0&estimated=0&maxage=14400&gliders=0&stats=0&limit=1500`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': 'application/json',
    },
    signal: timeoutSignal(12000),
  });
  if (!res.ok) throw new Error(`FR24 HTTP ${res.status}`);
  return res.json();
}

/** Parse FR24 array format into our unified flight object */
function parseFR24Aircraft(id, arr) {
  if (!Array.isArray(arr) || arr.length < 15) return null;
  const lat = arr[1];
  const lon = arr[2];
  if (lat == null || lon == null || lat === 0 || lon === 0) return null;

  // arr[0] is the real ICAO24 transponder hex; `id` is FR24's internal key â€”
  // only use the transponder hex so keys match adsb.fi for dedup
  const icao24 = (arr[0] || '').toLowerCase();
  if (!icao24) return null; // skip aircraft without a real transponder code

  const altFeet = arr[4] ?? 0;
  return {
    icao24,
    callsign: (arr[13] || '').trim(),
    registration: arr[9] || '',
    aircraftType: arr[8] || '',
    description: '',
    operator: arr[18] || '',
    country: '',
    latitude: lat,
    longitude: lon,
    altitude: altFeet * 0.3048,
    altitudeFeet: altFeet,
    onGround: altFeet <= 0,
    velocity: arr[5] != null ? arr[5] * 0.514444 : null,
    velocityKnots: arr[5] ?? null,
    heading: arr[3] ?? null,
    verticalRate: arr[15] != null ? arr[15] * 0.00508 : null,
    squawk: arr[6] || '',
    category: '',
    originAirport: arr[11] || '',
    destAirport: arr[12] || '',
    airline: arr[18] || '',
  };
}

app.get('/api/flights', async (_req, res) => {
  try {
    const cacheKey = 'flights-global';
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    // Rate-limit upstream calls
    const now = Date.now();
    if (now - lastFlightFetchTime < FLIGHT_MIN_INTERVAL) {
      const stale = cache.get(cacheKey);
      return res.json(stale || []);
    }
    lastFlightFetchTime = now;

    let flights = [];

    // Primary: FlightRadar24 â€” global data with origin/destination airports
    try {
      const zoneResults = await Promise.allSettled(
        FR24_ZONES.map((z) => fetchFR24Zone(z.bounds))
      );

      const seen = new Set();
      for (const result of zoneResults) {
        if (result.status !== 'fulfilled') continue;
        const data = result.value;
        for (const [key, value] of Object.entries(data)) {
          if (key === 'full_count' || key === 'version' || key === 'stats') continue;
          if (seen.has(key)) continue; // deduplicate across zones
          seen.add(key);
          const flight = parseFR24Aircraft(key, value);
          if (flight && !flight.onGround) flights.push(flight);
        }
      }

      if (flights.length === 0) {
        console.log('[FLT] FR24 returned 0, trying OpenSky fallback...');
        try {
          const osRes = await fetch('https://opensky-network.org/api/states/all', {
            signal: timeoutSignal(15000),
          });
          if (osRes.ok) {
            const osData = await osRes.json();
            const states = osData.states || [];
            flights = states
              .filter((s) => s[5] != null && s[6] != null && !s[8]) // lon, lat, not on ground
              .map((s) => ({
                icao24: (s[0] || '').toLowerCase(),
                callsign: (s[1] || '').trim(),
                country: s[2] || '',
                latitude: s[6],
                longitude: s[5],
                altitude: s[7] != null ? s[7] : 0,
                altitudeFeet: s[7] != null ? s[7] * 3.28084 : 0,
                onGround: s[8] ?? false,
                velocity: s[9] != null ? s[9] : null,
                velocityKnots: s[9] != null ? s[9] * 1.94384 : null,
                heading: s[10] ?? null,
                verticalRate: s[11] != null ? s[11] : null,
                squawk: s[14] || '',
                registration: '',
                aircraftType: '',
                description: '',
                operator: '',
                originAirport: '',
                destAirport: '',
                airline: '',
                category: '',
              }));
            console.log(`[FLT] OpenSky fallback: ${flights.length} aircraft`);
          }
        } catch (osErr) {
          console.warn('[FLT] OpenSky fallback failed:', osErr.message);
        }
      }

      console.log(`[FLT] Fetched ${flights.length} airborne aircraft from FR24 (${FR24_ZONES.length} zones)`);
    } catch (fr24Err) {
      console.warn('[FLT] FR24 failed, trying adsb.fi fallback:', fr24Err.message);

      // Fallback: adsb.fi â€” limited to a region but still useful
      try {
        const adsbRes = await fetch('https://opendata.adsb.fi/api/v2/lat/0/lon/0/dist/250');
        if (!adsbRes.ok) throw new Error(`adsb.fi HTTP ${adsbRes.status}`);
        const adsbData = await adsbRes.json();

        flights = (adsbData.aircraft || [])
          .filter((a) => a.lat != null && a.lon != null)
          .map((a) => ({
            icao24: a.hex || '',
            callsign: (a.flight || '').trim(),
            registration: a.r || '',
            aircraftType: a.t || '',
            description: a.desc || '',
            operator: a.ownOp || '',
            country: '',
            latitude: a.lat,
            longitude: a.lon,
            altitude: a.alt_baro === 'ground' ? 0 : (a.alt_baro ?? 0) * 0.3048,
            altitudeFeet: a.alt_baro === 'ground' ? 0 : (a.alt_baro ?? 0),
            onGround: a.alt_baro === 'ground',
            velocity: a.gs != null ? a.gs * 0.514444 : null,
            velocityKnots: a.gs ?? null,
            heading: a.track ?? a.mag_heading ?? null,
            verticalRate: a.baro_rate != null ? a.baro_rate * 0.00508 : null,
            squawk: a.squawk || '',
            category: a.category || '',
            originAirport: '',
            destAirport: '',
            airline: '',
          }));
        console.log(`[FLT] Fetched ${flights.length} aircraft from adsb.fi fallback`);
      } catch (adsbErr) {
        console.error('[FLT] adsb.fi fallback also failed:', adsbErr.message);
      }
    }

    cache.set(cacheKey, flights, 30); // Cache 30 seconds (FR24 is now background enrichment)
    res.json(flights);
  } catch (err) {
    console.error('Flights error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/flights/live?lat=X&lon=Y&dist=Z â€” high-frequency regional aircraft via adsb.fi.
 * Returns positions updated every ~1-2s by the adsb.fi network.
 * Frontend polls this every 5s for smooth real-time movement.
 *
 * adsb.fi aircraft fields:
 *   hex, flight, r (reg), t (type), desc, ownOp, lat, lon,
 *   alt_baro, gs (ground speed kts), track, baro_rate, squawk, category
 */
app.get('/api/flights/live', async (req, res) => {
  try {
    const lat = parseFloat(req.query.lat) || 0;
    const lon = parseFloat(req.query.lon) || 0;
    const dist = Math.min(parseInt(req.query.dist) || 250, 250); // max 250nm

    const cacheKey = `flights-live-${lat.toFixed(1)}-${lon.toFixed(1)}-${dist}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const adsbUrl = `https://opendata.adsb.fi/api/v2/lat/${lat.toFixed(4)}/lon/${lon.toFixed(4)}/dist/${dist}`;
    const adsbRes = await fetch(adsbUrl, {
      headers: {
        'User-Agent': 'WorldView-Tracker/1.0 (educational project)',
        'Accept': 'application/json',
      },
    });

    if (!adsbRes.ok) throw new Error(`adsb.fi HTTP ${adsbRes.status}`);
    const adsbData = await adsbRes.json();

    // Also load the FR24 route registry for enrichment (origin/dest airports)
    const routeMap = cache.get('fr24-route-registry') || {};

    const flights = (adsbData.aircraft || [])
      .filter((a) => a.lat != null && a.lon != null && a.alt_baro !== 'ground')
      .map((a) => {
        const hex = (a.hex || '').toLowerCase();
        const fr24Info = routeMap[hex] || {};
        return {
          icao24: hex,
          callsign: (a.flight || '').trim(),
          registration: a.r || '',
          aircraftType: a.t || '',
          description: a.desc || '',
          operator: a.ownOp || '',
          country: '',
          latitude: a.lat,
          longitude: a.lon,
          altitude: (a.alt_baro ?? 0) * 0.3048,
          altitudeFeet: a.alt_baro ?? 0,
          onGround: a.alt_baro === 'ground' || a.alt_baro === 0,
          velocity: a.gs != null ? a.gs * 0.514444 : null,
          velocityKnots: a.gs ?? null,
          heading: a.track ?? a.mag_heading ?? null,
          verticalRate: a.baro_rate != null ? a.baro_rate * 0.00508 : null,
          squawk: a.squawk || '',
          category: a.category || '',
          // Enrich with FR24 route data if available
          originAirport: fr24Info.originAirport || '',
          destAirport: fr24Info.destAirport || '',
          airline: fr24Info.airline || '',
        };
      });

    console.log(`[FLT-LIVE] ${flights.length} aircraft from adsb.fi (${lat.toFixed(1)}, ${lon.toFixed(1)}, ${dist}nm)`);

    cache.set(cacheKey, flights, 4); // Cache 4 seconds
    res.json(flights);
  } catch (err) {
    console.warn('[FLT-LIVE] adsb.fi error (returning empty):', err.message);
    // Return empty array instead of 500 â€” frontend degrades gracefully to global FR24 data
    res.json([]);
  }
});

/**
 * Background task: build a route registry from FR24 global data.
 * Maps icao24 â†’ { originAirport, destAirport, airline } for enriching adsb.fi data.
 * Runs every 60s to keep route info fresh without hammering FR24.
 */
async function refreshRouteRegistry() {
  try {
    const zoneResults = await Promise.allSettled(
      FR24_ZONES.map((z) => fetchFR24Zone(z.bounds))
    );

    const registry = {};
    let count = 0;
    for (const result of zoneResults) {
      if (result.status !== 'fulfilled') continue;
      const data = result.value;
      for (const [key, value] of Object.entries(data)) {
        if (key === 'full_count' || key === 'version' || key === 'stats') continue;
        if (!Array.isArray(value) || value.length < 15) continue;
        const icao = (value[0] || key || '').toLowerCase();
        if (icao && (value[11] || value[12])) {
          registry[icao] = {
            originAirport: value[11] || '',
            destAirport: value[12] || '',
            airline: value[18] || '',
          };
          count++;
        }
      }
    }

    cache.set('fr24-route-registry', registry, 90); // valid for 90s
    console.log(`[FLT-ROUTES] Route registry updated: ${count} aircraft with route data`);
  } catch (err) {
    console.warn('[FLT-ROUTES] Route registry refresh failed:', err.message);
  }
}

// Start route registry refresh loop (every 60s)
setInterval(refreshRouteRegistry, 60_000);
// Initial fetch after 5s (let server start up first)
setTimeout(refreshRouteRegistry, 5_000);

// â”€â”€â”€ WebSocket for real-time flight push â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const server = createServer(app);
const wss = new WebSocketServer({ server });

let flightPollingInterval = null;

wss.on('connection', (ws) => {
  console.log('[WS] Client connected');

  ws.on('message', (msg) => {
    try {
      const data = JSON.parse(msg.toString());
      if (data.type === 'subscribe-flights' && data.bbox) {
        // Start polling flights for this bounding box
        startFlightPolling(data.bbox);
      }
    } catch { /* ignore malformed messages */ }
  });

  ws.on('close', () => {
    console.log('[WS] Client disconnected');
    if (wss.clients.size === 0 && flightPollingInterval) {
      clearInterval(flightPollingInterval);
      flightPollingInterval = null;
    }
  });
});

async function startFlightPolling(bbox) {
  if (flightPollingInterval) clearInterval(flightPollingInterval);

  const poll = async () => {
    try {
      const token = await getOpenSkyToken();
      const params = new URLSearchParams({
        lamin: String(bbox.south),
        lomin: String(bbox.west),
        lamax: String(bbox.north),
        lomax: String(bbox.east),
      });

      const apiRes = await fetch(
        `https://opensky-network.org/api/states/all?${params}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );

      if (!apiRes.ok) return;
      const data = await apiRes.json();

      const flights = (data.states || []).map((s) => ({
        icao24: s[0],
        callsign: (s[1] || '').trim(),
        country: s[2],
        longitude: s[5],
        latitude: s[6],
        altitude: s[7],
        onGround: s[8],
        velocity: s[9],
        heading: s[10],
        verticalRate: s[11],
      }));

      const payload = JSON.stringify({ type: 'flights', data: flights, time: Date.now() });
      for (const client of wss.clients) {
        if (client.readyState === 1) client.send(payload);
      }
    } catch (err) {
      console.error('[WS] Flight poll error:', err.message);
    }
  };

  await poll();
  flightPollingInterval = setInterval(poll, 10_000); // Every 10s
}

// â”€â”€â”€ AI Analysis (Groq) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
/** POST /api/ai/analyze */
app.post('/api/ai/analyze', async (req, res) => {
  try {
    const { entityType, query, context } = req.body ?? {};
    if (!query) return res.status(400).json({ error: 'query required' });

    const systemPrompt = `You are a tactical intelligence analyst for a real-time global monitoring system called WorldView.
Write all analysis, flags, and recommendations in English. Analyze the entity data provided and return a JSON object with exactly these fields:
- "analysis": string (2-4 sentences, professional intelligence assessment)
- "risk": one of "low", "medium", "high", "critical"
- "flags": array of strings (specific anomalies or concerns, max 5)
- "recommendations": array of strings (actionable items, max 3)
Return ONLY valid JSON, no other text.`;

    const botHeaders = { 'Content-Type': 'application/json' };
    if (OLLAMA_BOT_KEY) botHeaders['Authorization'] = `Bearer ${OLLAMA_BOT_KEY}`;

    const ollamaAnalyzeRes = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: botHeaders,
      body: JSON.stringify({
        model: OLLAMA_BOT_MODEL,
        stream: false,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `${query}\n\nContext: ${JSON.stringify(context ?? {})}` },
        ],
      }),
      signal: timeoutSignal(120000),
    });

    if (!ollamaAnalyzeRes.ok) {
      const errText = await ollamaAnalyzeRes.text();
      throw new Error(`Ollama analyze error ${ollamaAnalyzeRes.status}: ${errText.slice(0, 200)}`);
    }

    const ollamaAnalyzeData = await ollamaAnalyzeRes.json();
    const raw = ollamaAnalyzeData.message?.content ?? '{}';
    let parsed = {};
    try {
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw);
    } catch { parsed = {}; }

    return res.json({
      analysis: parsed.analysis ?? 'Analysis complete.',
      risk: ['low', 'medium', 'high', 'critical'].includes(parsed.risk) ? parsed.risk : 'low',
      flags: Array.isArray(parsed.flags) ? parsed.flags : [],
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [],
      timestamp: new Date().toISOString(),
      model: `ollama/${OLLAMA_MODEL}`,
    });
  } catch (err) {
    console.error('[AI] Analysis error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// â”€â”€â”€ Groq Multi-turn Chat â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
/** POST /api/chat â€” conversational AI via Groq with live intel context + web search */
app.post('/api/chat', async (req, res) => {
  try {
    let { messages } = req.body ?? {};
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'messages array required' });
    }
    // Keep only last 12 messages to avoid token overflow
    if (messages.length > 12) messages = messages.slice(-12);

    // Pull cached live context to enrich AI knowledge
    const newsCache = cache.get('intel-news-rss');
    const redditCache = cache.get('intel-reddit');
    const milCache = cache.get('intel-mil-activity');

    const recentHeadlines = [
      ...((newsCache?.articles || []).filter(a => a.urgent).slice(0, 5).map(a => `[${a.source}] ${a.title}`)),
      ...((redditCache?.posts || []).slice(0, 3).map(p => `[r/${p.subreddit}] ${p.title}`)),
      ...((milCache?.reports || []).filter(r => r.urgent).slice(0, 4).map(r => r.title)),
    ];

    // Check if user is asking to search
    const lastMsg = messages[messages.length - 1]?.content || '';
    let searchContext = '';
    if (/such|search|find|news|latest|recent|aktuell|neueste|was passiert/i.test(lastMsg)) {
      const q = lastMsg.replace(/such(e|t)?|search|find|news|latest|recent|aktuell|neueste|was passiert|nach|for|about/gi, '').trim().slice(0, 60);
      try {
        const sr = await fetch(`http://localhost:${PORT}/api/intel/search?q=${encodeURIComponent(q)}`, { signal: timeoutSignal(5000) });
        if (sr.ok) {
          const sd = await sr.json();
          if (sd.results?.length > 0) {
            searchContext = `\n\nWEB SEARCH RESULTS for "${q}":\n` + sd.results.slice(0, 5).map(r => `- [${r.source}] ${r.title}`).join('\n');
          }
        }
      } catch { /* search failed, continue without */ }
    }

    const systemPrompt = `You are WORLDVIEW, a tactical intelligence AI in a real-time global surveillance platform (CesiumJS). UTC: ${new Date().toUTCString()}.

GLOBE CONTROL — embed actions in responses using this exact syntax (one per line):
[[ACTION:flyTo|LAT|LON|ALT|HEADING|PITCH]] — Navigate camera. ALT 1k-40M m.
[[ACTION:zoom|LAT|LON|ALT]] — Quick zoom.
[[ACTION:toggleLayer|NAME]] — NAMEs: flights,ships,conflicts,earthquakes,satellites,cctv,traffic,fires,military,heatmap,zones,persons.
[[ACTION:setTime|ISO8601]] — Set sim time.
[[ACTION:trackEntity|TYPE|ID]] — TYPE: flight,ship,satellite,earthquake,camera.
[[ACTION:highlightZone|LAT|LON|RADIUS_KM|LABEL]]
[[ACTION:sectorAnalysis|LAT|LON|RADIUS_KM]]

RULES: Actions on own lines inside [[ACTION:...]]. Never wrap in markdown code blocks. Use them whenever user asks to navigate, zoom, focus, or toggle data. Auto-mode: execute immediately; no confirmation UI. Use English for responses, explanations, and action labels. Use common English place names where available. Default altitude zoom: 12000 m (city), 800000 m (region), 15000000 m (global). If unsure of coordinates, use approximate center of named area.
LIVE DATA: >27k flights, ~2700 mil aircraft, AIS vessels, USGS seismic, NASA FIRMS, NOAA space weather, ACLED conflicts, ~350 satellites, 3000+ CCTV, ~360 INTERPOL wanted.
STRATEGIC: NATO: Ramstein, Lakenheath, Incirlik, Al Udeid, Diego Garcia, Humphreys, Kadena, Andersen. Russia: Hmeimim/Tartus, Engels, Severomorsk, Kaliningrad. China: Sanya, Fiery Cross/Subi/Mischief, PLA Djibouti. Nukes: USA,RU,CN,UK,FR,IN,PK,IL,KP. Conflicts: Ukraine, Gaza, Sudan, Myanmar, Yemen, Sahel. Chokepoints: Hormuz, Taiwan, Bab-el-Mandeb, Black Sea, GIUK.
DOCTRINE: Be direct, analytical, NATO/IC terminology. Assess threats. Identify patterns. Reference coordinates. No speculation. Flag outdated info.${recentHeadlines.length > 0 ? `\n\nRECENT INTEL:\n${recentHeadlines.join('\n')}` : ''}${searchContext}`;

    const chatHeaders = { 'Content-Type': 'application/json' };
    if (OLLAMA_API_KEY) chatHeaders['Authorization'] = `Bearer ${OLLAMA_API_KEY}`;

    const ollamaChatRes = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: chatHeaders,
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        stream: false,
        messages: [{ role: 'system', content: systemPrompt }, ...messages],
      }),
      signal: timeoutSignal(60000),
    });

    if (!ollamaChatRes.ok) {
      const errText = await ollamaChatRes.text();
      let friendly = `Ollama ${ollamaChatRes.status}`;
      if (ollamaChatRes.status === 401) friendly = 'Invalid API key. Check the server configuration.';
      else if (ollamaChatRes.status >= 500) friendly = 'Ollama server unavailable. Check that Ollama is running.';
      throw new Error(friendly + (errText ? ` (${errText.slice(0, 120)})` : ''));
    }
    const ollamaChatData = await ollamaChatRes.json();
    const reply = ollamaChatData.message?.content ?? '(no response)';
    res.json({ reply, model: `ollama/${OLLAMA_MODEL}`, actions: extractActions(reply) });
  } catch (err) {
    console.error('[CHAT] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// --- Geocoding & Places (Google preferred, Nominatim fallback) ---
/** GET /api/geocode?q=... â€” forward geocoding via Nominatim */
app.get('/api/geocode', async (req, res) => {
  try {
    const { q } = req.query;
    if (!q) return res.status(400).json({ error: 'q required' });
    if (GOOGLE_SERVER_API_KEY) {
      const gUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(q)}&language=en&key=${encodeURIComponent(GOOGLE_SERVER_API_KEY)}`;
      const gRes = await fetch(gUrl, { signal: timeoutSignal(8000) });
      if (!gRes.ok) throw new Error(`Google Geocoding ${gRes.status}`);
      const gData = await gRes.json();
      if (gData.status === 'OK') {
        return res.json((gData.results || []).slice(0, 5).map((r) => ({
          name: r.formatted_address,
          lat: r.geometry?.location?.lat,
          lon: r.geometry?.location?.lng,
          type: (r.types || [])[0] || 'location',
        })));
      }
    }

    const nUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=5&accept-language=en`;
    const nRes = await fetch(nUrl, {
      headers: { 'User-Agent': 'WorldView/1.0 (tactical dashboard)' },
      signal: timeoutSignal(8000),
    });
    if (!nRes.ok) throw new Error(`Nominatim ${nRes.status}`);
    const nData = await nRes.json();
    return res.json((nData || []).map((d) => ({
      name: d.display_name,
      lat: parseFloat(d.lat),
      lon: parseFloat(d.lon),
      type: d.type,
    })));
  } catch (err) {
    console.error('[GEOCODE] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/google/places?q=...&lat=..&lon=..&radius=... */
app.get('/api/google/places', async (req, res) => {
  try {
    if (!GOOGLE_SERVER_API_KEY) return res.status(400).json({ error: 'GOOGLE_SERVER_API_KEY missing' });
    const q = String(req.query.q || '').trim();
    const lat = parseFloat(String(req.query.lat || '0'));
    const lon = parseFloat(String(req.query.lon || '0'));
    const radius = Math.min(50000, Math.max(1000, parseInt(String(req.query.radius || '15000'), 10)));
    if (!q) return res.status(400).json({ error: 'q required' });

    const bias = Number.isFinite(lat) && Number.isFinite(lon) && lat !== 0 && lon !== 0
      ? `&locationbias=circle:${radius}@${lat},${lon}`
      : '';
    const url = `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(q)}${bias}&language=en&key=${encodeURIComponent(GOOGLE_SERVER_API_KEY)}`;
    const r = await fetch(url, { signal: timeoutSignal(10000) });
    if (!r.ok) throw new Error(`Google Places ${r.status}`);
    const data = await r.json();
    const out = (data.results || []).slice(0, 20).map((p) => ({
      name: p.name,
      address: p.formatted_address,
      lat: p.geometry?.location?.lat,
      lon: p.geometry?.location?.lng,
      types: p.types || [],
      rating: p.rating ?? null,
      placeId: p.place_id,
    }));
    res.json({ status: data.status, results: out });
  } catch (err) {
    console.error('[PLACES] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/google/directions?origin=lat,lon&destination=lat,lon&mode=driving */
app.get('/api/google/directions', async (req, res) => {
  try {
    if (!GOOGLE_SERVER_API_KEY) return res.status(400).json({ error: 'GOOGLE_SERVER_API_KEY missing' });
    const origin = String(req.query.origin || '').trim();
    const destination = String(req.query.destination || '').trim();
    const mode = String(req.query.mode || 'driving').trim();
    if (!origin || !destination) return res.status(400).json({ error: 'origin and destination required' });

    const url =
      `https://maps.googleapis.com/maps/api/directions/json?origin=${encodeURIComponent(origin)}` +
      `&destination=${encodeURIComponent(destination)}&mode=${encodeURIComponent(mode)}` +
      `&departure_time=now&traffic_model=best_guess&language=en&key=${encodeURIComponent(GOOGLE_SERVER_API_KEY)}`;
    const r = await fetch(url, { signal: timeoutSignal(12000) });
    if (!r.ok) throw new Error(`Google Directions ${r.status}`);
    const data = await r.json();
    res.json(data);
  } catch (err) {
    console.error('[GOOGLE_DIRECTIONS] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/google/routes?origin=lat,lon&destination=lat,lon */
app.get('/api/google/routes', async (req, res) => {
  try {
    if (!GOOGLE_SERVER_API_KEY) return res.status(400).json({ error: 'GOOGLE_SERVER_API_KEY missing' });
    const origin = String(req.query.origin || '').trim();
    const destination = String(req.query.destination || '').trim();
    if (!origin || !destination) return res.status(400).json({ error: 'origin and destination required' });

    const [olat, olon] = origin.split(',').map((v) => parseFloat(v));
    const [dlat, dlon] = destination.split(',').map((v) => parseFloat(v));
    if (![olat, olon, dlat, dlon].every(Number.isFinite)) return res.status(400).json({ error: 'origin/destination format must be lat,lon' });

    const body = {
      origin: { location: { latLng: { latitude: olat, longitude: olon } } },
      destination: { location: { latLng: { latitude: dlat, longitude: dlon } } },
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE',
      computeAlternativeRoutes: true,
      languageCode: 'en',
      units: 'METRIC',
    };

    const r = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': GOOGLE_SERVER_API_KEY,
        'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.travelAdvisory,routes.polyline.encodedPolyline',
      },
      body: JSON.stringify(body),
      signal: timeoutSignal(12000),
    });
    if (!r.ok) throw new Error(`Google Routes ${r.status}`);
    const data = await r.json();
    res.json(data);
  } catch (err) {
    console.error('[GOOGLE_ROUTES] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/google/elevation?points=lat,lon|lat,lon */
app.get('/api/google/elevation', async (req, res) => {
  try {
    if (!GOOGLE_SERVER_API_KEY) return res.status(400).json({ error: 'GOOGLE_SERVER_API_KEY missing' });
    const points = String(req.query.points || '').trim();
    if (!points) return res.status(400).json({ error: 'points required' });
    const url = `https://maps.googleapis.com/maps/api/elevation/json?locations=${encodeURIComponent(points)}&key=${encodeURIComponent(GOOGLE_SERVER_API_KEY)}`;
    const r = await fetch(url, { signal: timeoutSignal(10000) });
    if (!r.ok) throw new Error(`Google Elevation ${r.status}`);
    const data = await r.json();
    res.json(data);
  } catch (err) {
    console.error('[GOOGLE_ELEVATION] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/google/staticmap?center=lat,lon&zoom=12&size=800x500 */
app.get('/api/google/staticmap', async (req, res) => {
  try {
    if (!GOOGLE_SERVER_API_KEY) return res.status(400).json({ error: 'GOOGLE_SERVER_API_KEY missing' });
    const center = String(req.query.center || '').trim();
    const zoom = String(req.query.zoom || '12').trim();
    const size = String(req.query.size || '800x500').trim();
    if (!center) return res.status(400).json({ error: 'center required' });
    const url =
      `https://maps.googleapis.com/maps/api/staticmap?center=${encodeURIComponent(center)}` +
      `&zoom=${encodeURIComponent(zoom)}&size=${encodeURIComponent(size)}&maptype=roadmap&language=en` +
      `&key=${encodeURIComponent(GOOGLE_SERVER_API_KEY)}`;
    const r = await fetch(url, { signal: timeoutSignal(10000) });
    if (!r.ok) throw new Error(`Google Static Maps ${r.status}`);
    const buf = await r.arrayBuffer();
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=3600');
    res.send(Buffer.from(buf));
  } catch (err) {
    console.error('[GOOGLE_STATICMAP] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/google/streetview?location=lat,lon&size=800x500&heading=0&pitch=0 */
app.get('/api/google/streetview', async (req, res) => {
  try {
    if (!GOOGLE_SERVER_API_KEY) return res.status(400).json({ error: 'GOOGLE_SERVER_API_KEY missing' });
    const location = String(req.query.location || '').trim();
    const size = String(req.query.size || '800x500').trim();
    const heading = String(req.query.heading || '0').trim();
    const pitch = String(req.query.pitch || '0').trim();
    if (!location) return res.status(400).json({ error: 'location required' });
    const url =
      `https://maps.googleapis.com/maps/api/streetview?location=${encodeURIComponent(location)}` +
      `&size=${encodeURIComponent(size)}&heading=${encodeURIComponent(heading)}&pitch=${encodeURIComponent(pitch)}` +
      `&key=${encodeURIComponent(GOOGLE_SERVER_API_KEY)}`;
    const r = await fetch(url, { signal: timeoutSignal(10000) });
    if (!r.ok) throw new Error(`Google Street View ${r.status}`);
    const buf = await r.arrayBuffer();
    res.set('Content-Type', 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=3600');
    res.send(Buffer.from(buf));
  } catch (err) {
    console.error('[GOOGLE_STREETVIEW] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// --- Google Live Traffic ---
const trafficSessionCache = { token: null, expires: 0 };

/** GET /api/google/traffic-session -- creates Map Tiles API session with traffic layer */
app.get('/api/google/traffic-session', async (_req, res) => {
  try {
    if (!GOOGLE_SERVER_API_KEY) return res.status(400).json({ error: 'GOOGLE_SERVER_API_KEY missing' });
    if (trafficSessionCache.token && Date.now() < trafficSessionCache.expires) {
      return res.json({ session: trafficSessionCache.token });
    }
    const r = await fetch('https://tile.googleapis.com/v1/createSession?key=' + encodeURIComponent(GOOGLE_SERVER_API_KEY), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mapType: 'roadmap',
        language: 'en-US',
        region: 'DE',
        layerTypes: ['layerTraffic'],
      }),
      signal: timeoutSignal(10000),
    });
    if (!r.ok) throw new Error(`Map Tiles Session ${r.status}: ${await r.text()}`);
    const data = await r.json();
    trafficSessionCache.token = data.session;
    trafficSessionCache.expires = Date.now() + (data.expiry || 3600) * 1000 - 60000;
    res.json({ session: data.session, expiry: data.expiry });
  } catch (err) {
    console.error('[GOOGLE_TRAFFIC_SESSION] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/google/traffic-tiles/:z/:x/:y -- proxies traffic tile requests */
app.get('/api/google/traffic-tiles/:z/:x/:y', async (req, res) => {
  try {
    if (!GOOGLE_SERVER_API_KEY) return res.status(400).json({ error: 'GOOGLE_SERVER_API_KEY missing' });
    const { z, x, y } = req.params;
    let session = trafficSessionCache.token;
    if (!session || Date.now() >= trafficSessionCache.expires) {
      const sessRes = await fetch(`http://localhost:${PORT}/api/google/traffic-session`, { signal: timeoutSignal(10000) });
      const sessData = await sessRes.json();
      session = sessData.session;
    }
    const url = `https://tile.googleapis.com/v1/2dtiles/${z}/${x}/${y}?session=${encodeURIComponent(session)}&key=${encodeURIComponent(GOOGLE_SERVER_API_KEY)}`;
    const r = await fetch(url, { signal: timeoutSignal(10000) });
    if (!r.ok) throw new Error(`Traffic Tile ${r.status}`);
    const buf = await r.arrayBuffer();
    const ct = r.headers.get('content-type') || 'image/png';
    res.set('Content-Type', ct);
    res.set('Cache-Control', 'public, max-age=120');
    res.send(Buffer.from(buf));
  } catch (err) {
    console.error('[GOOGLE_TRAFFIC_TILE] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/google/traffic-congestion?origin=lat,lon&destination=lat,lon -- step-by-step congestion data */
app.get('/api/google/traffic-congestion', async (req, res) => {
  try {
    if (!GOOGLE_SERVER_API_KEY) return res.status(400).json({ error: 'GOOGLE_SERVER_API_KEY missing' });
    const origin = String(req.query.origin || '').trim();
    const destination = String(req.query.destination || '').trim();
    if (!origin || !destination) return res.status(400).json({ error: 'origin and destination required (lat,lon)' });

    const url =
      `https://maps.googleapis.com/maps/api/directions/json?origin=${encodeURIComponent(origin)}` +
      `&destination=${encodeURIComponent(destination)}&departure_time=now` +
      `&traffic_model=best_guess&key=${encodeURIComponent(GOOGLE_SERVER_API_KEY)}`;
    const r = await fetch(url, { signal: timeoutSignal(12000) });
    if (!r.ok) throw new Error(`Google Directions ${r.status}`);
    const data = await r.json();

    if (data.status !== 'OK' || !data.routes?.length) {
      return res.json({ status: data.status, congestion: [] });
    }

    const congestion = [];
    for (const route of data.routes) {
      for (const leg of route.legs) {
        for (const step of leg.steps) {
          const stepNormal = step.duration?.value ?? 0;
          const stepTraffic = step.duration_in_traffic?.value ?? stepNormal;
          const stepRatio = stepNormal > 0 ? stepTraffic / stepNormal : 1;
          let level = 'free';
          if (stepRatio >= 1.5) level = 'heavy';
          else if (stepRatio >= 1.2) level = 'moderate';
          else if (stepRatio >= 1.05) level = 'light';
          congestion.push({
            level,
            ratio: stepRatio,
            start: step.start_location,
            end: step.end_location,
            distance: step.distance?.value,
            duration_normal: stepNormal,
            duration_traffic: stepTraffic,
            polyline: step.polyline?.points,
          });
        }
      }
    }
    res.json({ status: 'OK', congestion });
  } catch (err) {
    console.error('[GOOGLE_TRAFFIC_CONGESTION] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/google/speed-limits?path=lat,lon|lat,lon -- Roads API speed limits */
app.get('/api/google/speed-limits', async (req, res) => {
  try {
    if (!GOOGLE_SERVER_API_KEY) return res.status(400).json({ error: 'GOOGLE_SERVER_API_KEY missing' });
    const pathStr = String(req.query.path || '').trim();
    if (!pathStr) return res.status(400).json({ error: 'path required (lat,lon|lat,lon)' });

    const points = pathStr.split('|').map((p) => {
      const [lat, lon] = p.split(',').map(Number);
      return { latitude: lat, longitude: lon };
    }).filter((p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude));

    if (points.length === 0) return res.status(400).json({ error: 'no valid points in path' });

    const snapUrl = `https://roads.googleapis.com/v1/nearestRoads?key=${encodeURIComponent(GOOGLE_SERVER_API_KEY)}`;
    const snapRes = await fetch(snapUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ points }),
      signal: timeoutSignal(10000),
    });
    if (!snapRes.ok) throw new Error(`Roads nearestRoads ${snapRes.status}`);
    const snapData = await snapRes.json();
    const placeIds = (snapData.snappedPoints || []).map((p) => p.placeId);
    const uniquePlaceIds = [...new Set(placeIds)];

    if (uniquePlaceIds.length === 0) return res.json({ speeds: [] });

    const limitParams = uniquePlaceIds.map((id) => `places=${encodeURIComponent(id)}`).join('&');
    const limitUrl = `https://roads.googleapis.com/v1/speedLimits?key=${encodeURIComponent(GOOGLE_SERVER_API_KEY)}&${limitParams}`;
    const limitRes = await fetch(limitUrl, { signal: timeoutSignal(10000) });
    if (!limitRes.ok) throw new Error(`Roads speedLimits ${limitRes.status}`);
    const limitData = await limitRes.json();

    const speeds = (limitData.speedLimits || []).map((sl) => ({
      placeId: sl.placeId,
      speedLimit: sl.speedLimit,
      units: sl.units,
    }));
    res.json({ speeds, snappedPoints: snapData.snappedPoints });
  } catch (err) {
    console.error('[GOOGLE_SPEED_LIMITS] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// â”€â”€â”€ Intel Bot Feed endpoints â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
/** GET /api/intel/gdacs â€” GDACS global disaster alerts */
app.get('/api/intel/gdacs', async (_req, res) => {
  const cached = cache.get('intel-gdacs');
  if (cached) return res.json(cached);
  try {
    const r = await fetch('https://www.gdacs.org/xml/rss.xml', { signal: timeoutSignal(8000) });
    if (!r.ok) throw new Error(`GDACS HTTP ${r.status}`);
    const xml = await r.text();
    const items = [];
    const itemRe = /<item>([\s\S]*?)<\/item>/g;
    let m;
    while ((m = itemRe.exec(xml)) !== null) {
      const block = m[1];
      const title = (/<title><!\[CDATA\[(.*?)\]\]><\/title>/.exec(block) || /<title>(.*?)<\/title>/.exec(block))?.[1] || '';
      const link = (/<link>(.*?)<\/link>/.exec(block))?.[1] || '';
      const pubDate = (/<pubDate>(.*?)<\/pubDate>/.exec(block))?.[1] || '';
      const lat = parseFloat((/<geo:lat>(.*?)<\/geo:lat>/.exec(block) || /<gdacs:latitude>(.*?)<\/gdacs:latitude>/.exec(block))?.[1] || '');
      const lon = parseFloat((/<geo:long>(.*?)<\/geo:long>/.exec(block) || /<gdacs:longitude>(.*?)<\/gdacs:longitude>/.exec(block))?.[1] || '');
      const alertLevel = (/<gdacs:alertlevel>(.*?)<\/gdacs:alertlevel>/.exec(block))?.[1] || 'Green';
      const eventType = (/<gdacs:eventtype>(.*?)<\/gdacs:eventtype>/.exec(block))?.[1] || '';
      if (title) items.push({ title, link, pubDate, lat, lon, alertLevel, eventType });
    }
    const result = { events: items.slice(0, 20), fetchedAt: new Date().toISOString() };
    cache.set('intel-gdacs', result, 600);
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

/** GET /api/intel/who â€” WHO disease outbreak alerts */
app.get('/api/intel/who', async (_req, res) => {
  const cached = cache.get('intel-who');
  if (cached) return res.json(cached);
  try {
    const r = await fetch('https://www.who.int/rss-feeds/news-english.xml', { signal: timeoutSignal(8000) });
    if (!r.ok) throw new Error(`WHO RSS HTTP ${r.status}`);
    const xml = await r.text();
    const items = [];
    const itemRe = /<item>([\s\S]*?)<\/item>/g;
    let m;
    while ((m = itemRe.exec(xml)) !== null) {
      const block = m[1];
      const title = (/<title>(.*?)<\/title>/.exec(block))?.[1]?.replace(/<!\[CDATA\[|\]\]>/g, '') || '';
      const pubDate = (/<pubDate>(.*?)<\/pubDate>/.exec(block))?.[1] || '';
      const link = (/<link>(.*?)<\/link>/.exec(block))?.[1] || '';
      if (title) items.push({ title, pubDate, link });
    }
    const result = { alerts: items.slice(0, 10), fetchedAt: new Date().toISOString() };
    cache.set('intel-who', result, 1800);
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

/** GET /api/intel/noaa-storms â€” NOAA active storms / hurricane center */
app.get('/api/intel/noaa-storms', async (_req, res) => {
  const cached = cache.get('intel-noaa-storms');
  if (cached) return res.json(cached);
  try {
    const r = await fetch('https://www.nhc.noaa.gov/index-at.xml', { signal: timeoutSignal(8000) });
    if (!r.ok) throw new Error(`NOAA NHC HTTP ${r.status}`);
    const xml = await r.text();
    const storms = [];
    const itemRe = /<item>([\s\S]*?)<\/item>/g;
    let m;
    while ((m = itemRe.exec(xml)) !== null) {
      const block = m[1];
      const title = (/<title>(.*?)<\/title>/.exec(block))?.[1]?.replace(/<!\[CDATA\[|\]\]>/g, '') || '';
      const pubDate = (/<pubDate>(.*?)<\/pubDate>/.exec(block))?.[1] || '';
      if (title && !title.includes('Tropical Weather')) storms.push({ title, pubDate });
    }
    const result = { storms: storms.slice(0, 10), fetchedAt: new Date().toISOString() };
    cache.set('intel-noaa-storms', result, 600);
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});


// â”€â”€â”€ Reddit OSINT proxy â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
/** GET /api/intel/reddit â€” aggregates top posts from OSINT subreddits */
app.get('/api/intel/reddit', async (_req, res) => {
  const cacheKey = 'intel-reddit';
  const cached = cache.get(cacheKey);
  if (cached) return res.json(cached);

  const SUBS = ['worldnews', 'geopolitics', 'UkraineWarVideoReport', 'CredibleDefense', 'combatfootage', 'GlobalPowers'];
  const allPosts = [];

  await Promise.allSettled(SUBS.map(async (sub) => {
    try {
      const r = await fetch(`https://www.reddit.com/r/${sub}/new.json?limit=8&t=hour`, {
        headers: { 'User-Agent': 'WorldView-Intel-Bot/1.0 (osint aggregator)' },
        signal: timeoutSignal(8000),
      });
      if (!r.ok) return;
      const data = await r.json();
      for (const post of data?.data?.children || []) {
        const p = post.data;
        if (p.score < 10 && allPosts.length > 10) continue;
        allPosts.push({
          id: p.id,
          subreddit: p.subreddit,
          title: p.title,
          score: p.score,
          url: `https://reddit.com${p.permalink}`,
          created: p.created_utc,
        });
      }
    } catch { /* skip failed sub */ }
  }));

  // Sort by score desc, deduplicate by title similarity
  allPosts.sort((a, b) => b.score - a.score);
  const result = { posts: allPosts.slice(0, 30), fetchedAt: new Date().toISOString() };
  cache.set(cacheKey, result, 90); // 90s cache
  res.json(result);
});

// â”€â”€â”€ Multi-source news RSS aggregator â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
/** GET /api/intel/news â€” aggregates geopolitical/military news from multiple RSS feeds */
app.get('/api/intel/news', async (_req, res) => {
  const cacheKey = 'intel-news-rss';
  const cached = cache.get(cacheKey);
  if (cached) return res.json(cached);

  const FEEDS = [
    { url: 'https://feeds.bbci.co.uk/news/world/rss.xml',           source: 'BBC World' },
    { url: 'https://www.aljazeera.com/xml/rss/all.xml',             source: 'Al Jazeera' },
    { url: 'https://www.defensenews.com/arc/outboundfeeds/rss/',    source: 'DefenseNews' },
    { url: 'https://rss.dw.com/rss/en-all',                         source: 'DW' },
    { url: 'https://feeds.reuters.com/reuters/worldNews',            source: 'Reuters' },
    { url: 'https://kyivindependent.com/feed/',                      source: 'Kyiv Independent' },
    { url: 'https://www.thedefensepost.com/feed/',                   source: 'Defense Post' },
    { url: 'https://www.middleeasteye.net/rss',                      source: 'Middle East Eye' },
  ];

  const MILITARY_KEYWORDS = ['military', 'missile', 'troops', 'attack', 'war', 'conflict', 'nuclear',
    'nato', 'drone', 'strike', 'explosion', 'offensive', 'ceasefire', 'sanction', 'airspace',
    'navy', 'army', 'aircraft', 'submarine', 'warship', 'combat', 'frontline', 'siege',
    'ukraine', 'russia', 'china', 'taiwan', 'israel', 'gaza', 'iran', 'north korea'];

  const articles = [];
  let idCounter = 0;

  await Promise.allSettled(FEEDS.map(async ({ url, source }) => {
    try {
      const r = await fetch(url, {
        headers: { 'User-Agent': 'WorldView-NewsBot/1.0', 'Accept': 'application/rss+xml, application/xml, text/xml' },
        signal: timeoutSignal(8000),
      });
      if (!r.ok) return;
      const text = await r.text();

      // Parse RSS items with regex (no external dep)
      const itemRe = /<item>([\s\S]*?)<\/item>/gi;
      let m;
      while ((m = itemRe.exec(text)) !== null) {
        const block = m[1];
        const title = block.match(/<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/s)?.[1]?.trim() || '';
        const desc = block.match(/<description>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/description>/s)?.[1]?.replace(/<[^>]+>/g, '').trim() || '';
        const link = block.match(/<link>(.*?)<\/link>/s)?.[1]?.trim() || '';
        const pub = block.match(/<pubDate>(.*?)<\/pubDate>/s)?.[1]?.trim() || '';

        if (!title) continue;
        const combined = `${title} ${desc}`.toLowerCase();
        const urgent = MILITARY_KEYWORDS.some(kw => combined.includes(kw));

        articles.push({
          id: `${source}-${idCounter++}`,
          source,
          title: title.slice(0, 120),
          description: desc.slice(0, 200),
          link,
          pubDate: pub,
          urgent,
        });
      }
    } catch { /* skip failed feed */ }
  }));

  // Sort: urgent first, then by pubDate
  articles.sort((a, b) => {
    if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
    return new Date(b.pubDate).getTime() - new Date(a.pubDate).getTime();
  });

  const result = { articles: articles.slice(0, 50), fetchedAt: new Date().toISOString() };
  cache.set(cacheKey, result, 120); // 2min cache
  res.json(result);
});

// â”€â”€â”€ Military activity aggregator â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
/** GET /api/intel/military-activity â€” aggregates military/conflict reports from open sources */
app.get('/api/intel/military-activity', async (_req, res) => {
  const cacheKey = 'intel-mil-activity';
  const cached = cache.get(cacheKey);
  if (cached) return res.json(cached);

  const MILITARY_FEEDS = [
    { url: 'https://www.understandingwar.org/feed',                  source: 'ISW' },
    { url: 'https://www.janes.com/feeds/news',                       source: "Jane's" },
    { url: 'https://www.globalsecurity.org/news/rss.xml',            source: 'GlobalSecurity' },
    { url: 'https://armyrecognition.com/feed/',                      source: 'Army Recognition' },
    { url: 'https://www.navalnews.com/feed/',                        source: 'Naval News' },
    { url: 'https://www.airforcetimes.com/arc/outboundfeeds/rss/',   source: 'Air Force Times' },
    { url: 'https://breakingdefense.com/feed/',                      source: 'Breaking Defense' },
    { url: 'https://www.ukrinform.net/rss/block-lastnews',           source: 'Ukrinform' },
  ];

  const reports = [];
  let idCounter = 0;

  await Promise.allSettled(MILITARY_FEEDS.map(async ({ url, source }) => {
    try {
      const r = await fetch(url, {
        headers: { 'User-Agent': 'WorldView-MilBot/1.0', 'Accept': 'application/rss+xml, text/xml' },
        signal: timeoutSignal(8000),
      });
      if (!r.ok) return;
      const text = await r.text();
      const itemRe = /<item>([\s\S]*?)<\/item>/gi;
      let m;
      while ((m = itemRe.exec(text)) !== null) {
        const block = m[1];
        const title = block.match(/<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/s)?.[1]?.trim() || '';
        const pub = block.match(/<pubDate>(.*?)<\/pubDate>/s)?.[1]?.trim() || '';
        if (!title) continue;
        const lower = title.toLowerCase();
        const urgent = ['attack', 'strike', 'offensive', 'explosion', 'missile', 'killed', 'destroyed', 'captured'].some(w => lower.includes(w));
        reports.push({ id: `${source}-${idCounter++}`, source, title: `[${source}] ${title.slice(0, 100)}`, pubDate: pub, urgent });
      }
    } catch { /* skip */ }
  }));

  reports.sort((a, b) => {
    if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
    return new Date(b.pubDate).getTime() - new Date(a.pubDate).getTime();
  });

  const result = { reports: reports.slice(0, 40), fetchedAt: new Date().toISOString() };
  cache.set(cacheKey, result, 150);
  res.json(result);
});

// â”€â”€â”€ Web search for AI â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
/** GET /api/intel/search?q=... â€” searches news feeds for a query, used by AI */
app.get('/api/intel/search', async (req, res) => {
  const q = (req.query.q || '').toLowerCase().trim();
  if (!q) return res.status(400).json({ error: 'query required' });

  const cacheKey = `intel-search-${q}`;
  const cached = cache.get(cacheKey);
  if (cached) return res.json(cached);

  // Pull from cached news + reddit + military if available
  const news = cache.get('intel-news-rss') || { articles: [] };
  const reddit = cache.get('intel-reddit') || { posts: [] };
  const mil = cache.get('intel-mil-activity') || { reports: [] };

  const terms = q.split(/\s+/).filter(Boolean);
  const score = (text) => terms.reduce((s, t) => s + (text.toLowerCase().includes(t) ? 1 : 0), 0);

  const results = [
    ...(news.articles || []).map(a => ({ type: 'news', title: a.title, source: a.source, link: a.link, score: score(a.title + ' ' + (a.description || '')) })),
    ...(reddit.posts || []).map(p => ({ type: 'reddit', title: p.title, source: `r/${p.subreddit}`, link: p.url, score: score(p.title) })),
    ...(mil.reports || []).map(r => ({ type: 'military', title: r.title, source: r.source, link: '', score: score(r.title) })),
  ].filter(r => r.score > 0).sort((a, b) => b.score - a.score).slice(0, 10);

  const result = { query: q, results, fetchedAt: new Date().toISOString() };
  cache.set(cacheKey, result, 60);
  res.json(result);
});

// — Deep Person Search —
/** POST /api/person/deep-search — AI-powered person research via Ollama */
app.post('/api/person/deep-search', async (req, res) => {
  try {
    const { name, query } = req.body ?? {};
    if (!name && !query) return res.status(400).json({ error: 'name or query required' });
    const searchQuery = name ?? query;

    const systemPrompt = `You are a deep research analyst for a tactical intelligence platform called WorldView. Write your report in English. Your task is to conduct thorough open-source intelligence (OSINT) research on a person.

When given a name, search your knowledge base and provide a structured JSON response with:
- "name": string — full known name
- "aliases": string[] — known aliases or nicknames (max 5)
- "identity": string — brief description (2-3 sentences): nationality, profession, affiliations, political role
- "locations": object[] — known or suspected locations with lat/lon coordinates and type: [{"name":"...","country":"...","lat":48.8566,"lon":2.3522,"type":"residence|headquarters|origin|activity"}]
- "threat_assessment": "low" | "medium" | "high" | "critical" | "unknown" — only if person is a security/political figure; otherwise "n/a"
- "affiliations": string[] — orgs, parties, companies, groups (max 5)
- "sources": string[] — mention sources like Wikipedia, news outlets, official records (max 3)
- "globe_action": string — if coordinates are known, emit exactly: [[ACTION:flyTo|LAT|LON|ALT|HEADING|PITCH]] where ALT is appropriate zoom (12000 for city, 800000 for region). Otherwise omit.
- "confidence": "high" | "medium" | "low" | "speculative" — how much is known vs inferred.

RULES:
- Return ONLY valid JSON, no markdown, no explanation.
- Be factual. If uncertain, say "unknown" or "speculated".
- Prefer well-known public figures, politicians, activists, criminals, military figures if name is common. Use context to disambiguate.`;

    const userPrompt = `Research and profile: "${searchQuery}"`;
    const botHeaders = { 'Content-Type': 'application/json' };
    if (OLLAMA_BOT_KEY) botHeaders['Authorization'] = `Bearer ${OLLAMA_BOT_KEY}`;

    const ollamaRes = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: botHeaders,
      body: JSON.stringify({
        model: OLLAMA_BOT_MODEL,
        stream: false,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: timeoutSignal(120_000),
    });
    if (!ollamaRes.ok) {
      const errText = await ollamaRes.text();
      throw new Error(`Ollama error ${ollamaRes.status}: ${errText.slice(0, 200)}`);
    }

    const data = await ollamaRes.json();
    const raw = data.message?.content ?? '{}';
    let parsed = {};
    try { const m = raw.match(/\{[\s\S]*\}/); parsed = JSON.parse(m ? m[0] : raw); } catch { parsed = {}; }
    const actions = extractActions(raw);

    res.json({
      success: true,
      name: parsed.name ?? searchQuery,
      aliases: Array.isArray(parsed.aliases) ? parsed.aliases : [],
      identity: parsed.identity ?? 'No identity information available.',
      locations: Array.isArray(parsed.locations) ? parsed.locations : [],
      threat_assessment: parsed.threat_assessment ?? 'unknown',
      affiliations: Array.isArray(parsed.affiliations) ? parsed.affiliations : [],
      sources: Array.isArray(parsed.sources) ? parsed.sources : [],
      globe_action: actions.find(a => a.type === 'flyTo') || null,
      confidence: parsed.confidence ?? 'low',
      raw: raw.slice(0, 2000),
      timestamp: new Date().toISOString(),
      model: `ollama/${OLLAMA_BOT_MODEL}`,
    });
  } catch (err) {
    console.error('[PERSON] Deep search error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});



// — Deep Person Search V2 — Enhanced with Web Scraping —
/**
 * POST /api/person/deep-search-v2
 * Advanced OSINT person investigation with optional DuckDuckGo web search.
 * Accepts structured search params for better accuracy, especially for unknown people.
 */
app.post('/api/person/deep-search-v2', async (req, res) => {
  try {
    const {
      name,
      alias,
      nationality,
      occupation,
      organisation,
      location_hint,
      include_web = true,
      include_social = false,
    } = req.body ?? {};
    if (!name?.trim()) return res.status(400).json({ error: 'name required' });

    let webData = '';
    let webResultsFound = 0;

    // Step 1: Web scraping via DuckDuckGo (HTML endpoint — no JS needed)
    if (include_web) {
      try {
        const searchTerms = [name, alias, occupation, organisation, location_hint]
          .filter(Boolean)
          .join(' ')
          .replace(/\s+/g, '+');
        const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(searchTerms)}`;
        const ddgRes = await fetch(ddgUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
          signal: timeoutSignal(15000),
        });
        if (ddgRes.ok) {
          const html = await ddgRes.text();
          // Extract result snippets
          const snippets = [];
          const snippetMatches = html.matchAll(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g);
          let count = 0;
          for (const m of snippetMatches) {
            if (count++ >= 8) break;
            const snippet = m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
            if (snippet.length > 30) snippets.push(snippet);
          }
          const titleMatches = html.matchAll(/class="result__title"[^>]*><a[^>]*>([^<]+)<\/a>/g);
          const titles = [];
          let tc = 0;
          for (const m of titleMatches) {
            if (tc++ >= 5) break;
            titles.push(m[1].trim());
          }
          webData = `\n\nWEB SEARCH RESULTS (DuckDuckGo):\nTitles: ${titles.join(' | ')}\n\nSnippets:\n` + snippets.map((s, i) => `${i + 1}. ${s}`).join('\n');
          webResultsFound = snippets.length + titles.length;
        }
      } catch (e) {
        console.log('[PERSON] Web search failed:', e.message);
      }
    }

    // Step 2: Build enhanced system prompt
    const systemPrompt = `You are an expert OSINT analyst for a tactical intelligence platform. Write your report in English. You investigate individuals — public figures, private persons, suspects, or unknown persons. Use ALL context provided: web snippets, aliases, nationality, occupation, organisation, and location hints.

Your output must be valid JSON:
- "name": string (most probable full name)
- "aliases": string[] (max 5)
- "identity": string (2-5 sentences covering: who this person appears to be, what they do/did, nationality if known, notable characteristics. If unknown, state clearly what is unknown or inferred.)
- "locations": object[] with fields name, country, lat, lon, type ("residence|headquarters|origin|activity|suspected"). Provide coordinates for at least primary location if deducible. For cities: use approximate lat/lon.
- "threat_assessment": one of "low", "medium", "high", "critical", "unknown", or "n/a" (only if security/political figure)
- "affiliations": string[] (orgs, companies, groups, max 6)
- "sources": string[] (where info came from, max 5)
- "confidence": "high" | "medium" | "low" | "speculative"
- "confidence_detail": string (1 sentence explaining why this confidence level — e.g. "Multiple corroborating web sources" or "Only inferred from limited data")
- "globe_action": if a primary location is known, emit EXACTLY this string: [[ACTION:flyTo|LAT|LON|ALT|0|0]] where ALT=12000 (city) or 800000 (region).

IMPORTANT:
- If the person is NOT widely known (private individual, suspect with no public footprint), say so honestly. Do NOT invent biographies.
- If data is thin or contradictory, flag uncertainty in confidence_detail.
- Be concise but specific. Avoid vague filler.
- Return ONLY the JSON object. No markdown, no explanation.`;

    const userContent = `\n\nName: "${name}"\nAlias: "${alias || 'none'}"\nNationality: "${nationality || 'unknown'}"\nOccupation: "${occupation || 'unknown'}"\nOrganisation: "${organisation || 'unknown'}"\nLocation hint: "${location_hint || 'none'}"\n${webData}`;

    const botHeaders = { 'Content-Type': 'application/json' };
    if (OLLAMA_BOT_KEY) botHeaders['Authorization'] = `Bearer ${OLLAMA_BOT_KEY}`;

    const ollamaRes = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: botHeaders,
      body: JSON.stringify({
        model: OLLAMA_BOT_MODEL,
        stream: false,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent },
        ],
      }),
      signal: timeoutSignal(180_000),
    });

    if (!ollamaRes.ok) {
      const errText = await ollamaRes.text();
      throw new Error(`Ollama error ${ollamaRes.status}: ${errText.slice(0, 200)}`);
    }

    const ollamaData = await ollamaRes.json();
    const raw = ollamaData.message?.content ?? '{}';

    // Extract JSON even if wrapped in markdown
    let parsed = {};
    try {
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      const cleaned = jsonMatch ? jsonMatch[0] : raw;
      parsed = JSON.parse(cleaned);
    } catch {
      parsed = {};
    }

    const actions = extractActions(raw);

    res.json({
      success: true,
      name: parsed.name ?? name,
      aliases: Array.isArray(parsed.aliases) ? parsed.aliases : [],
      identity: parsed.identity ?? 'No identity information available.',
      locations: Array.isArray(parsed.locations) ? parsed.locations : [],
      threat_assessment: parsed.threat_assessment ?? 'unknown',
      affiliations: Array.isArray(parsed.affiliations) ? parsed.affiliations : [],
      sources: Array.isArray(parsed.sources) ? parsed.sources : [],
      confidence: parsed.confidence ?? 'low',
      confidence_detail: parsed.confidence_detail ?? '',
      globe_action: actions.find(a => a.type === 'flyTo') || null,
      raw: raw.slice(0, 3000),
      timestamp: new Date().toISOString(),
      model: `ollama/${OLLAMA_BOT_MODEL}`,
      web_search_used: include_web,
      web_results_found: webResultsFound,
    });
  } catch (err) {
    console.error('[PERSON V2] Deep search error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});
// SPA fallback — must be last, after all API routes
if (existsSync(DIST_DIR)) {
  app.get('/{*path}', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

// â”€â”€â”€ Export for Vercel Serverless â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export { app };
// â”€â”€â”€ SPA Fallback â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Serve index.html for any non-API route so React Router works
if (existsSync(DIST_DIR)) {
  app.get('/{*path}', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

export default app;

// â”€â”€â”€ Start (standalone mode only) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// When imported as a module by Vercel, this block is skipped.
const isDirectRun = process.argv[1] && (
  process.argv[1].endsWith('server/index.js') ||
  process.argv[1].endsWith('server\\index.js')
);

if (isDirectRun) {
  server.listen(PORT, process.env.HOST || '127.0.0.1', () => {
    console.log(`
╔═══════════════════════════════════════
║   WORLDVIEW PROXY SERVER              ║
║   Port: ${PORT}                          ║
║   Bind: ${process.env.HOST || '127.0.0.1'}:${PORT}                      ║
║   WebSocket: ws://<host>:${PORT}/ws       ║
╚═══════════════════════════════════════╝
    `);
  });

  // Warm up caches in background on server start
  setTimeout(async () => {
    console.log('[WARMUP] Starting background cache warm-up...');
    try { await fetch(`http://localhost:${PORT}/api/earthquakes`); console.log('[WARMUP] earthquakes done'); } catch {}
    try { await fetch(`http://localhost:${PORT}/api/satellites`); console.log('[WARMUP] satellites done'); } catch {}
    try { await fetch(`http://localhost:${PORT}/api/flights`); console.log('[WARMUP] flights done'); } catch {}
    try { await fetch(`http://localhost:${PORT}/api/cctv`); console.log('[WARMUP] cctv done'); } catch {}
    try { await fetch(`http://localhost:${PORT}/api/ships`); console.log('[WARMUP] ships done'); } catch {}
    console.log('[WARMUP] Cache warm-up complete');
  }, 3000);
}

