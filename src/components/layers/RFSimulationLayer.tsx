import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Color, GeoJsonDataSource, Rectangle,
  PolylineDashMaterialProperty, SingleTileImageryProvider, TextureMagnificationFilter, TextureMinificationFilter,
} from 'cesium';
import { useCesium } from 'resium';

type Bounds = { west: number; south: number; east: number; north: number };
type FeatureCollection = { type: 'FeatureCollection'; features: Array<{ properties?: Record<string, unknown> }> };
type RFLink = Record<string, unknown>;
type RFLayer = {
  id: string; title: string; kind: string; units: string; visible?: boolean; opacity?: number;
  legend?: Array<{ color: string; label: string }>; metadata?: Record<string, unknown>;
  geojson?: FeatureCollection; image_data_url?: string; bounds?: Bounds; group?: string; description?: string; scale_note?: string;
};
type ViewPreset = { id: string; label: string; description: string; layer_ids: string[] };
type StatusLegend = { id: string; label: string; color: string; description: string };
type LinkAssessment = { id: string; label: string; color: string; reason: string };
type Snapshot = {
  schema_version: string; snapshot_id: string; revision: number; generated_at: string;
  scenario_name: string; model: string; provenance: string; bounds: Bounds; terrain?: Record<string, unknown>;
  notes?: string[]; links?: RFLink[]; layers: RFLayer[]; view_presets?: ViewPreset[]; default_view?: string;
  status_legend?: StatusLegend[]; asset_legend?: Array<{ id: string; label: string; color: string }>;
  model_summary?: { source?: string; description?: string };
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
export function presetLayers(preset: ViewPreset | undefined, link: RFLink | undefined): string[] {
  if (!preset) return [];
  const overrides = link?.view_layer_ids as Record<string, string[]> | undefined;
  return overrides?.[preset.id] ?? preset.layer_ids;
}
const asNum = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null;
const statusClass = (id: unknown) => `rf-status-${String(id ?? 'unknown').replace(/[^a-z0-9_-]/gi, '').toLowerCase()}`;
type CurvePoint = { distance_km?: unknown; margin_db?: unknown };
export function curveSegments(points: CurvePoint[] | undefined, reserve: unknown) {
  const runs: Array<Array<{ x: number; y: number }>> = []; let run: Array<{ x: number; y: number }> = [];
  for (const point of points ?? []) {
    const x = asNum(point.distance_km), y = asNum(point.margin_db);
    if (x === null || y === null) { if (run.length) runs.push(run); run = []; }
    else run.push({ x, y });
  }
  if (run.length) runs.push(run);
  const valid = runs.flat();
  const values = valid.map(point => point.y).concat([0, asNum(reserve) ?? 0]);
  if (valid.length < 2) return { paths: [] as string[], minX: 0, maxX: 1, minY: -1, maxY: 1 };
  const minX = Math.min(...valid.map(point => point.x)); const maxX = Math.max(...valid.map(point => point.x));
  const minY = Math.min(...values); const maxY = Math.max(...values); const pad = Math.max(1, (maxY - minY) * .12);
  const dx = Math.max(.001, maxX - minX); const dy = Math.max(.001, maxY - minY + pad * 2);
  const paths = runs.filter(points => points.length >= 2).map(points => points.map(point => `${((point.x - minX) / dx * 190 + 5).toFixed(1)},${(47 - (point.y - minY + pad) / dy * 42).toFixed(1)}`).join(' '));
  return { paths, minX, maxX, minY: minY - pad, maxY: maxY + pad };
}

function RFOverlayKey({ snapshot, enabled, opacity }: { snapshot: Snapshot; enabled: Record<string, boolean>; opacity: Record<string, number> }) {
  const heatmaps = snapshot.layers.filter(layer =>
    (enabled[layer.id] ?? layer.visible ?? true) && layer.image_data_url);
  return <details className="rf-overlay-key" open>
    <summary>RF Overlay Key</summary>
    <div className="rf-overlay-key-content">
      <h4>Link health · line colors</h4>
      {(snapshot.status_legend ?? []).map(item => <div className="rf-key-row" key={item.id}>
        <i className={`rf-key-line${['unknown', 'unavailable'].includes(item.id) ? ' dashed' : ''}`} style={{ color: item.color }} />
        <span><strong>{item.label}</strong> — {item.description}</span>
      </div>)}
      <h4>Assets and range colors</h4>
      <div className="rf-key-assets">{(snapshot.asset_legend ?? []).map(item => <span key={item.id}>
        <i className={`rf-key-dot${item.id === 'receiver' ? ' ring' : ''}`} style={{ color: item.color }} />{item.label}
      </span>)}</div>
      <div className="rf-key-row"><span className="rf-key-symbol" aria-hidden="true">◎</span><span>Rings show range or planning extent. Directional cones follow antenna heading; circular rings are omnidirectional.</span></div>
      <p>Planning rings are not guaranteed coverage. Sensor range outlines mark the farthest eligible sample; gaps may exist.</p>
      <h4>Visible heatmaps · numeric scales</h4>
      {!heatmaps.length && <p>No heatmaps enabled. Choose Coverage, Interference, Detection, or another RF view to see its scale here.</p>}
      {heatmaps.map(layer => <section className="rf-key-surface" key={layer.id}>
        <strong>{layer.title}</strong>
        <div className="rf-key-units">{layer.units || 'Unitless'} · {Math.round((opacity[layer.id] ?? layer.opacity ?? .25) * 100)}% opacity</div>
        {(layer.legend ?? []).map(item => <div className="rf-key-row" key={item.label}>
          <i className="rf-key-swatch" style={{ background: item.color }} /><span>{item.label}</span>
        </div>)}
        {layer.scale_note && <p>{layer.scale_note}</p>}
      </section>)}
      <p>Colors apply to the labeled metric: purple detection is not link health; J/S is jammer-to-signal power, not proof of link loss. Transparent cells can mean masked or missing data.</p>
    </div>
  </details>;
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
          const filtered = { ...layer.geojson, features: layer.geojson.features.filter((feature: any) => {
            const sourceLayer = feature?.properties?.source_layer;
            return !sourceLayer || enabled[String(sourceLayer)];
          }) };
          if (!filtered.features.length) continue;
          const dataSource = await GeoJsonDataSource.load(filtered as any, {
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
              if (drawable.polyline) { drawable.polyline.material = props?.dashed?.getValue?.() ? new PolylineDashMaterialProperty({ color: parsed }) : parsed; drawable.polyline.width = 3; drawable.polyline.clampToGround = true; }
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
  const [selectedView, setSelectedView] = useState('');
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
        const firstSnapshot = !snapshotRef.current;
        snapshotRef.current = incoming;
        setSnapshot(incoming);
        const initialPreset = incoming.view_presets?.find(view => view.id === incoming.default_view) ?? incoming.view_presets?.[0];
        if (firstSnapshot && initialPreset) {
          const ids = new Set(presetLayers(initialPreset, incoming.links?.[0]));
          setEnabled(Object.fromEntries(incoming.layers.map(layer => [layer.id, ids.has(layer.id)])));
          setSelectedView(initialPreset.id);
        } else setEnabled(previous => mergeLayerSettings(previous, incoming.layers, layer => layer.visible ?? true));
        setOpacity(previous => mergeLayerSettings(previous, incoming.layers, layer => layer.opacity ?? .25));
      }
      setLastContact(new Date().toLocaleTimeString('en-US'));
      setMessage(`Simulated · revision ${incoming.revision} · generated ${new Date(incoming.generated_at).toLocaleTimeString('en-US')}`);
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
  const activePreset = snapshot?.view_presets?.find(view => view.id === selectedView);
  const applyPreset = (presetId: string, linkIndex = selected) => {
    if (!snapshot) return;
    const preset = snapshot.view_presets?.find(view => view.id === presetId);
    const link = snapshot.links?.[linkIndex];
    const ids = new Set(presetLayers(preset, link));
    setSelectedView(presetId);
    setEnabled(Object.fromEntries(snapshot.layers.map(layer => [layer.id, ids.has(layer.id)])));
  };
  const assessment = activeLink?.assessment as LinkAssessment | undefined;
  const budget = activeLink?.budget as Record<string, any> | undefined;
  const cleanMargin = asNum(budget?.clean_margin_db ?? activeLink?.clean_margin_db);
  const jammedMargin = asNum(budget?.jammed_margin_db ?? activeLink?.margin_db);
  const reserve = asNum(budget?.reserve_db);
  const marginValues = [cleanMargin, jammedMargin, reserve, 0].filter((value): value is number => value !== null);
  const marginLow = Math.min(...marginValues, -1), marginHigh = Math.max(...marginValues, 1), marginSpan = Math.max(1, marginHigh - marginLow);
  const zeroMark = `${(0 - marginLow) / marginSpan * 100}%`, reserveMark = reserve === null ? null : `${(reserve - marginLow) / marginSpan * 100}%`;
  const marginBar = (value: number | null, color: string) => {
    if (value === null) return undefined;
    const zero = (0 - marginLow) / marginSpan * 100, point = (value - marginLow) / marginSpan * 100;
    return { marginLeft: `${Math.min(zero, point)}%`, width: `${Math.abs(point - zero)}%`, background: color };
  };
  const assessmentColor = assessment?.color ?? '#64748b';
  const cleanColor = cleanMargin !== null && cleanMargin < 0 ? '#6b7280' : '#22c55e';
  const ems = budget?.ems_reference as Record<string, any> | undefined;
  const curve = curveSegments(ems?.range_curve, reserve);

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
        {snapshot.view_presets?.length ? <div className="wv-rf-views" aria-label="RF task views">{snapshot.view_presets.map(view => <button key={view.id} className={view.id === selectedView ? 'active' : ''} onClick={() => applyPreset(view.id)}>{view.label}</button>)}</div> : null}
        {activePreset && <div className="wv-rf-view-description">{activePreset.description}</div>}
        <RFOverlayKey snapshot={snapshot} enabled={enabled} opacity={opacity} />
        {!!snapshot.links?.length && <div className="wv-rf-link"><label>End-to-end link <select value={selected} onChange={e => { const next = Number(e.target.value); setSelected(next); if (selectedView) applyPreset(selectedView, next); }}>{snapshot.links.map((link, index) => <option key={String(link.id ?? index)} value={index}>{String(link.tx_label ?? link.id ?? `Link ${index + 1}`)} → {String(link.rx_label ?? '')}</option>)}</select></label>
          {activeLink && <div className="wv-rf-metrics"><strong>{String(activeLink.tx_label ?? activeLink.tx_entity ?? 'TX')} → {String(activeLink.rx_label ?? activeLink.rx_entity ?? 'RX')}</strong><div className={`wv-rf-assessment ${statusClass(assessment?.id ?? activeLink.status)}`}><i style={{ background: assessmentColor }} />{assessment?.label ?? String(activeLink.status ?? 'unknown')}<span>{assessment?.reason ?? 'No assessment reason supplied.'}</span></div><div className="wv-rf-margin"><div className="wv-rf-axis"><span>{readable(marginLow)}</span><span style={{ left: zeroMark }}>0 closure</span>{reserveMark && <span className="reserve" style={{ left: reserveMark }}>reserve</span>}<span>{readable(marginHigh)} dB</span></div>{cleanMargin !== null ? <><span>Clean {readable(cleanMargin)} dB</span><b style={marginBar(cleanMargin, cleanColor)} /></> : <span>Clean margin unavailable</span>}{jammedMargin !== null ? <><span>Jammed {readable(jammedMargin)} dB</span><b className="jammed" style={marginBar(jammedMargin, assessmentColor)} /></> : <span>Jammed margin unavailable</span>}</div><div>Reserve {readable(reserve)} dB · loss {readable(budget?.margin_loss_db ?? activeLink.degradation_db)} dB · J/S {readable(activeLink.j_to_s_db)} dB</div></div>}
          {budget?.available ? <details className="wv-rf-budget"><summary>Receiver power & threshold (dBm)</summary><table><tbody>{(budget.terms ?? []).map((term: any) => <tr key={term.label}><th>{term.label}</th><td>{readable(term.value_dbm)}</td></tr>)}<tr><th>Noise floor</th><td>{readable(budget.noise_floor_dbm)}</td></tr><tr><th>Required signal (clean)</th><td>{readable(budget.required_signal_dbm)}</td></tr><tr><th>Required signal (jammed)</th><td>{readable(budget.jammed_required_signal_dbm)}</td></tr><tr><th>Received power</th><td>{readable(budget.received_power_dbm)}</td></tr></tbody></table><div>Receiver processing gain: {readable(budget.processing_gain_db)} dB. Terrain coverage: {budget.terrain_covered ? 'available' : 'not available'}.</div></details> : <div className="wv-rf-note">Budget unavailable: {String(budget?.reason ?? 'no receiver budget was supplied')}</div>}
          {ems?.available ? <details className="wv-rf-budget"><summary>Native EMS free-space reference</summary><div>{ems.label} · native margin {readable(ems.native_margin_db)} dB · EMS + receiver PG {readable(ems.margin_db)} dB · current terrain margin {readable(budget?.clean_margin_db)} dB</div>{curve.paths.length ? <><svg className="wv-rf-curve" viewBox="0 0 200 50" role="img" aria-label="Native EMS free-space margin curve with distance in kilometres and margin in dB"><line x1="5" x2="195" y1={47 - (0 - curve.minY) / (curve.maxY - curve.minY) * 42} y2={47 - (0 - curve.minY) / (curve.maxY - curve.minY) * 42} stroke="#aab8be" strokeDasharray="2 2" />{reserve !== null && <line x1="5" x2="195" y1={47 - (reserve - curve.minY) / (curve.maxY - curve.minY) * 42} y2={47 - (reserve - curve.minY) / (curve.maxY - curve.minY) * 42} stroke="#f3bf4f" strokeDasharray="2 2" />}{curve.paths.map((path, index) => <polyline key={index} fill="none" stroke="#5eead4" strokeWidth="2" points={path} />)}</svg><div>{readable(curve.minX)}–{readable(curve.maxX)} km · {readable(curve.minY)}–{readable(curve.maxY)} dB · dashed gray 0 dB, amber reserve</div></> : <div>Reference curve unavailable: fewer than two contiguous numeric distance/margin points.</div>}{Array.isArray(ems.notes) && ems.notes.map((note: unknown, index: number) => <div className="wv-rf-note" key={index}>{String(note)}</div>)}<div>Free-space reference excludes terrain and jamming. Primary budget applies receiver processing gain.</div></details> : <div className="wv-rf-note">Native EMS reference unavailable: {String(ems?.reason ?? 'not supplied')}</div>}
        </div>}
        <a className="wv-rf-ems-link" href="http://127.0.0.1:8000/tools/ems-resilience.html">Open EMS analyses</a>
        <button className="wv-rf-fit" onClick={() => setLayersOpen(value => !value)} aria-expanded={layersOpen}>{layersOpen ? 'Hide' : 'Show'} advanced layers ({snapshot.layers.length})</button>
        {layersOpen && <div className="wv-rf-layers">{Object.entries(snapshot.layers.reduce<Record<string, RFLayer[]>>((groups, layer) => { (groups[layer.group ?? 'Other'] ??= []).push(layer); return groups; }, {})).map(([group, layers]) => <details className="wv-rf-group" key={group}><summary>{group} ({layers.length})</summary>{layers.map(layer => <div className="wv-rf-layer" key={layer.id}>
          <label><input type="checkbox" checked={!!enabled[layer.id]} onChange={e => setEnabled(prev => ({ ...prev, [layer.id]: e.target.checked }))} /> {layer.title}</label>
          {layer.description && <small>{layer.description}</small>}
          <input aria-label={`${layer.title} opacity`} type="range" min="0" max="100" value={Math.round((opacity[layer.id] ?? .25) * 100)} onChange={e => setOpacity(prev => ({ ...prev, [layer.id]: Number(e.target.value) / 100 }))} />
          <span>{Math.round((opacity[layer.id] ?? .25) * 100)}%</span>
          {layer.legend && <div className="wv-rf-legend">{layer.legend.map(item => <span key={item.label}><i style={{ background: item.color }} />{item.label}</span>)}</div>}
          {layer.scale_note && <small className="wv-rf-scale">{layer.units} · {layer.scale_note}</small>}
        </div>)}</details>)}</div>}
        <details className="wv-rf-details"><summary>Scenario, terrain and notes</summary><div className="wv-rf-meta">{snapshot.scenario_name}<br />{snapshot.model.toUpperCase()} · {String(snapshot.terrain?.source ?? 'terrain source declared')}<br />{String(snapshot.terrain?.attribution ?? 'Terrain attribution supplied by RF service')}</div>
        {snapshot.model_summary?.description ? <div className="wv-rf-note">{snapshot.model_summary.description}</div> : null}
        <div className="wv-rf-note">End-to-end link rows are terminal assessments. Colored route segments are sampled virtual-receiver susceptibility, not separate end-to-end results.</div>
        {snapshot.notes?.length ? <div className="wv-rf-note">{snapshot.notes[0]}</div> : null}</details>
      </>}
      </>}
    </aside>
  </>;
}
