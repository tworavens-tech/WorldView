import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Color, GeoJsonDataSource, Rectangle,
  SingleTileImageryProvider, TextureMagnificationFilter, TextureMinificationFilter,
} from 'cesium';
import { useCesium } from 'resium';

type Bounds = { west: number; south: number; east: number; north: number };
type FeatureCollection = { type: 'FeatureCollection'; features: Array<{ properties?: Record<string, unknown> }> };
type RFLink = Record<string, unknown>;
type RFLayer = {
  id: string; title: string; kind: string; units: string; visible?: boolean; opacity?: number;
  legend?: Array<{ color: string; label: string }>; metadata?: Record<string, unknown>;
  geojson?: FeatureCollection; image_data_url?: string; bounds?: Bounds;
};
type Snapshot = {
  schema_version: string; snapshot_id: string; revision: number; generated_at: string;
  scenario_name: string; model: string; provenance: string; bounds: Bounds; terrain?: Record<string, unknown>;
  notes?: string[]; links?: RFLink[]; layers: RFLayer[];
};

const POLL_MS = 15_000;
const validBounds = (value: unknown): value is Bounds => {
  if (!value || typeof value !== 'object') return false;
  const b = value as Bounds;
  return [b.west, b.south, b.east, b.north].every(Number.isFinite) && b.west < b.east && b.south < b.north;
};
const readable = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value.toFixed(1) : '—';
export function mergeLayerSettings<T>(previous: Record<string, T>, layers: RFLayer[], value: (layer: RFLayer) => T) {
  let changed = false;
  const next = { ...previous };
  for (const layer of layers) {
    if (!(layer.id in next)) { next[layer.id] = value(layer); changed = true; }
  }
  return changed ? next : previous;
}

function RenderedRF({ snapshot, enabled, opacity, onError }: { snapshot: Snapshot | null; enabled: Record<string, boolean>; opacity: Record<string, number>; onError: (message: string) => void }) {
  const { viewer } = useCesium();
  const sourceRef = useRef<GeoJsonDataSource[]>([]);
  const imageryRef = useRef<any[]>([]);

  useEffect(() => {
    if (!viewer || viewer.isDestroyed()) return;
    const remove = () => {
      if (!viewer.isDestroyed()) sourceRef.current.forEach(source => viewer.dataSources.remove(source, true));
      sourceRef.current = [];
      if (!viewer.isDestroyed()) imageryRef.current.forEach(layer => viewer.imageryLayers.remove(layer as any, true));
      imageryRef.current = [];
    };
    remove();
    if (!snapshot) return remove;
    let cancelled = false;
    onError('');
    (async () => {
      for (const layer of snapshot.layers) {
        if (cancelled || !enabled[layer.id]) continue;
        const alpha = Math.max(0, Math.min(1, opacity[layer.id] ?? layer.opacity ?? .25));
        if (layer.geojson?.type === 'FeatureCollection') {
          const dataSource = await GeoJsonDataSource.load(layer.geojson as any, {
            clampToGround: true,
            stroke: Color.fromCssColorString('#34d399').withAlpha(alpha),
            fill: Color.fromCssColorString('#f59e0b').withAlpha(alpha * .35),
            strokeWidth: 2,
            markerColor: Color.WHITE,
          });
          if (cancelled) break;
          for (const entity of dataSource.entities.values) {
            const props = entity.properties;
            const color = props?.color?.getValue?.() as string | undefined;
            if (color) {
              const parsed = Color.fromCssColorString(color).withAlpha(alpha);
              const drawable = entity as any;
              if (drawable.polyline) { drawable.polyline.material = parsed; drawable.polyline.width = 3; drawable.polyline.clampToGround = true; }
              if (drawable.polygon) { drawable.polygon.material = parsed.withAlpha(alpha * .30); drawable.polygon.outlineColor = parsed; drawable.polygon.height = 0; }
              if (drawable.point) drawable.point.color = parsed;
              if (drawable.billboard) { drawable.billboard.color = parsed; drawable.billboard.scale = .72; }
            }
          }
          await viewer.dataSources.add(dataSource);
          if (cancelled || viewer.isDestroyed()) {
            if (!viewer.isDestroyed()) viewer.dataSources.remove(dataSource, true);
            break;
          }
          sourceRef.current.push(dataSource);
        }
        if (layer.image_data_url && validBounds(layer.bounds)) {
          const b = layer.bounds;
          const provider = await SingleTileImageryProvider.fromUrl(layer.image_data_url, {
            rectangle: Rectangle.fromDegrees(b.west, b.south, b.east, b.north),
          });
          if (cancelled) break;
          const imageLayer = viewer.imageryLayers.addImageryProvider(provider);
          imageLayer.alpha = alpha;
          imageLayer.minificationFilter = TextureMinificationFilter.NEAREST;
          imageLayer.magnificationFilter = TextureMagnificationFilter.NEAREST;
          imageryRef.current.push(imageLayer);
        }
      }
    })().catch(error => { if (!cancelled) { console.warn('[RF simulation] render failed', error); onError(error instanceof Error ? error.message : 'Cesium could not render this RF layer'); } });
    return () => { cancelled = true; remove(); };
  }, [viewer, snapshot, enabled, opacity]);
  return null;
}

export default function RFSimulationLayer() {
  const { viewer } = useCesium();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [enabled, setEnabled] = useState<Record<string, boolean>>({});
  const [opacity, setOpacity] = useState<Record<string, number>>({});
  const [selected, setSelected] = useState(0);
  const [message, setMessage] = useState('Loading RF simulation…');
  const [renderError, setRenderError] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [lastContact, setLastContact] = useState('');
  const requestRef = useRef<AbortController | null>(null);
  const fittedRef = useRef(false);
  const snapshotRef = useRef<Snapshot | null>(null);

  const load = useCallback(async () => {
    if (requestRef.current) return;
    const controller = new AbortController(); requestRef.current = controller;
    try {
      const response = await fetch('/api/rfsim/snapshot', { signal: controller.signal, headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`RF gateway returned ${response.status}`);
      const incoming = await response.json() as Snapshot;
      if (incoming.schema_version !== '1' || !Array.isArray(incoming.layers) || !validBounds(incoming.bounds) || incoming.provenance !== 'simulated') throw new Error('RF gateway returned an invalid simulation snapshot');
      if (snapshotRef.current?.snapshot_id !== incoming.snapshot_id) {
        snapshotRef.current = incoming;
        setSnapshot(incoming);
        setEnabled(previous => mergeLayerSettings(previous, incoming.layers, layer => layer.visible ?? true));
        setOpacity(previous => mergeLayerSettings(previous, incoming.layers, layer => layer.opacity ?? .25));
      }
      setLastContact(new Date().toLocaleTimeString());
      setMessage(`Simulated · revision ${incoming.revision} · generated ${new Date(incoming.generated_at).toLocaleTimeString()}`);
    } catch (error) {
      if (!controller.signal.aborted) setMessage(snapshotRef.current ? `Stale simulation · ${(error as Error).message}` : `RF simulation unavailable · ${(error as Error).message}`);
    } finally { if (requestRef.current === controller) requestRef.current = null; }
  }, []);

  const fit = useCallback(() => {
    if (!viewer || viewer.isDestroyed() || !snapshot || !validBounds(snapshot.bounds)) return;
    const b = snapshot.bounds;
    viewer.camera.flyTo({ destination: Rectangle.fromDegrees(b.west, b.south, b.east, b.north), duration: 1.2 });
  }, [viewer, snapshot]);

  useEffect(() => { load(); const timer = window.setInterval(load, POLL_MS); return () => { window.clearInterval(timer); requestRef.current?.abort(); requestRef.current = null; }; }, [load]);
  useEffect(() => { if (snapshot && viewer && !viewer.isDestroyed() && !fittedRef.current) { fit(); fittedRef.current = true; } }, [snapshot, viewer, fit]);
  const activeLink = snapshot?.links?.[Math.min(selected, Math.max(0, (snapshot.links?.length ?? 1) - 1))];

  return <>
    <RenderedRF snapshot={snapshot} enabled={enabled} opacity={opacity} onError={setRenderError} />
    <aside className={`wv-rf-panel${collapsed ? ' collapsed' : ''}`} aria-label="Simulated RF layers">
      <div className="wv-rf-title"><span>RF SIMULATION</span><span><button onClick={load} aria-label="Refresh RF simulation">↻</button><button onClick={() => setCollapsed(value => !value)} aria-expanded={!collapsed} aria-label="Collapse RF simulation panel">{collapsed ? '▸' : '▾'}</button></span></div>
      {collapsed ? null : <>
      <div className={message.startsWith('Stale') || message.includes('unavailable') ? 'wv-rf-status warn' : 'wv-rf-status'}>{message}</div>
      {lastContact && <div className="wv-rf-contact">Last contact {lastContact}</div>}
      {renderError && <div className="wv-rf-status warn">Render error · {renderError}</div>}
      {snapshot && <>
        <button className="wv-rf-fit" onClick={fit}>Fit simulated scenario</button>
        {!!snapshot.links?.length && <div className="wv-rf-link"><label>End-to-end link <select value={selected} onChange={e => setSelected(Number(e.target.value))}>{snapshot.links.map((link, index) => <option key={String(link.id ?? index)} value={index}>{String(link.id ?? `Link ${index + 1}`)}</option>)}</select></label>
          {activeLink && <div className="wv-rf-metrics">Status: {String(activeLink.status ?? 'unknown')}<br />Margin: {readable(activeLink.margin_db)} dB<br />J/S: {readable(activeLink.j_to_s_db)} dB<br />Range: {readable(typeof activeLink.distance_m === 'number' ? activeLink.distance_m / 1000 : null)} km</div>}</div>}
        <button className="wv-rf-fit" onClick={() => setLayersOpen(value => !value)} aria-expanded={layersOpen}>{layersOpen ? 'Hide' : 'Show'} {snapshot.layers.length} RF layers</button>
        {layersOpen && <div className="wv-rf-layers">{snapshot.layers.map(layer => <div className="wv-rf-layer" key={layer.id}>
          <label><input type="checkbox" checked={!!enabled[layer.id]} onChange={e => setEnabled(prev => ({ ...prev, [layer.id]: e.target.checked }))} /> {layer.title}</label>
          <input aria-label={`${layer.title} opacity`} type="range" min="0" max="100" value={Math.round((opacity[layer.id] ?? .25) * 100)} onChange={e => setOpacity(prev => ({ ...prev, [layer.id]: Number(e.target.value) / 100 }))} />
          <span>{Math.round((opacity[layer.id] ?? .25) * 100)}%</span>
          {layer.legend && <div className="wv-rf-legend">{layer.legend.map(item => <span key={item.label}><i style={{ background: item.color }} />{item.label}</span>)}</div>}
        </div>)}</div>}
        <details className="wv-rf-details"><summary>Scenario, terrain and notes</summary><div className="wv-rf-meta">{snapshot.scenario_name}<br />{snapshot.model.toUpperCase()} · {String(snapshot.terrain?.source ?? 'terrain source declared')}<br />{String(snapshot.terrain?.attribution ?? 'Terrain attribution supplied by RF service')}</div>
        <div className="wv-rf-note">End-to-end link rows are terminal assessments. Colored route segments are sampled virtual-receiver susceptibility, not separate end-to-end results.</div>
        {snapshot.notes?.length ? <div className="wv-rf-note">{snapshot.notes[0]}</div> : null}</details>
      </>}
      </>}
    </aside>
  </>;
}
