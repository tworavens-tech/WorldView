import { useState } from 'react';
import type { ShaderMode } from '../../shaders/postprocess';
import type { AltitudeBand } from '../layers/FlightLayer';
import type { SatelliteCategory } from '../layers/SatelliteLayer';
import type { GeoStatus } from '../../hooks/useGeolocation';
import MobileModal from './MobileModal';

interface OperationsPanelProps {
  shaderMode: ShaderMode;
  onShaderChange: (mode: ShaderMode) => void;
  layers: {
    flights: boolean;
    satellites: boolean;
    earthquakes: boolean;
    traffic: boolean;
    cctv: boolean;
    ships: boolean;
    zones: boolean;
    heatmap: boolean;
    military: boolean;
    fires: boolean;
    naturalEvents: boolean;
    conflicts: boolean;
    carriers: boolean;
    persons: boolean;
    militaryBases: boolean;
    strategicPoints: boolean;
  };
  onLayerToggle: (layer: 'flights' | 'satellites' | 'earthquakes' | 'traffic' | 'cctv' | 'ships' | 'zones' | 'heatmap' | 'military' | 'fires' | 'naturalEvents' | 'conflicts' | 'carriers' | 'persons' | 'militaryBases' | 'strategicPoints') => void;
  /** Optional per-layer loading state */
  layerLoading?: Partial<Record<'flights' | 'satellites' | 'earthquakes' | 'traffic' | 'cctv' | 'ships' | 'zones' | 'heatmap' | 'military' | 'fires' | 'naturalEvents' | 'conflicts' | 'carriers' | 'persons' | 'militaryBases' | 'strategicPoints', boolean>>;
  showPaths: boolean;
  onShowPathsToggle: () => void;
  altitudeFilter: Record<AltitudeBand, boolean>;
  onAltitudeToggle: (band: AltitudeBand) => void;
  showSatPaths: boolean;
  onShowSatPathsToggle: () => void;
  satCategoryFilter: Record<SatelliteCategory, boolean>;
  onSatCategoryToggle: (category: SatelliteCategory) => void;
  onResetView: () => void;
  onLocateMe: () => void;
  geoStatus: GeoStatus;
  isMobile: boolean;
  // Zone filters
  zoneFilters: { gpsBlockade: boolean; warZones: boolean; sanctions: boolean };
  onZoneFilterToggle: (key: 'gpsBlockade' | 'warZones' | 'sanctions') => void;
  // Heatmap mode
  heatmapMode: 'flights' | 'ships' | 'combined';
  onHeatmapModeChange: (mode: 'flights' | 'ships' | 'combined') => void;
}

const SHADER_OPTIONS: { value: ShaderMode; label: string; colour: string }[] = [
  { value: 'none', label: 'STANDARD', colour: 'text-wv-text' },
  { value: 'crt', label: 'CRT', colour: 'text-wv-cyan' },
  { value: 'nvg', label: 'NVG', colour: 'text-wv-green' },
  { value: 'flir', label: 'FLIR', colour: 'text-wv-amber' },
];

const LAYER_OPTIONS: { key: 'flights' | 'satellites' | 'earthquakes' | 'traffic' | 'cctv' | 'ships' | 'zones' | 'heatmap' | 'military' | 'fires' | 'naturalEvents' | 'conflicts' | 'carriers' | 'persons' | 'militaryBases' | 'strategicPoints'; label: string; icon: string }[] = [
  { key: 'flights',       label: 'LIVE FLIGHTS',    icon: '✈' },
  { key: 'military',      label: 'MILITARY ACFT',   icon: '⚔' },
  { key: 'militaryBases', label: 'MIL. BASES',      icon: '◈' },
  { key: 'strategicPoints',label:'STRATEGIC NODES', icon: '⬢' },
  { key: 'carriers',      label: 'CARRIER GROUPS',  icon: '⚓' },
  { key: 'satellites',    label: 'SATELLITES',      icon: '🛰' },
  { key: 'ships',         label: 'NAVAL / AIS',     icon: '🚢' },
  { key: 'conflicts',     label: 'CONFLICTS',       icon: '💥' },
  { key: 'fires',         label: 'FIRES (FIRMS)',   icon: '🔥' },
  { key: 'naturalEvents', label: 'NAT. EVENTS',     icon: '🌪' },
  { key: 'earthquakes',   label: 'SEISMIC',         icon: '🌍' },
  { key: 'zones',         label: 'GEO ZONES',       icon: '⚠' },
  { key: 'heatmap',       label: 'TRAFFIC DENSITY',     icon: '◼' },
  { key: 'cctv',          label: 'CCTV FEEDS',      icon: '📹' },
  { key: 'persons',       label: 'INTERPOL NOTICES',icon: '⚠' },
  { key: 'traffic',       label: 'ROAD TRAFFIC',    icon: '🚗' },
];

const ALTITUDE_BANDS: { band: AltitudeBand; label: string; colour: string; dotColour: string }[] = [
  { band: 'cruise', label: 'CRUISE ≥FL350', colour: 'text-[#00D4FF]', dotColour: 'bg-[#00D4FF]' },
  { band: 'high', label: 'HIGH FL200–349', colour: 'text-[#00BFFF]', dotColour: 'bg-[#00BFFF]' },
  { band: 'mid', label: 'MID FL100–199', colour: 'text-[#FFD700]', dotColour: 'bg-[#FFD700]' },
  { band: 'low', label: 'LOW FL030–099', colour: 'text-[#FF8C00]', dotColour: 'bg-[#FF8C00]' },
  { band: 'ground', label: 'NEAR GND <3K', colour: 'text-[#FF4444]', dotColour: 'bg-[#FF4444]' },
];

const SATELLITE_CATEGORIES: { category: SatelliteCategory; label: string; colour: string; dotColour: string; icon: string }[] = [
  { category: 'iss', label: 'ISS', colour: 'text-[#00D4FF]', dotColour: 'bg-[#00D4FF]', icon: '🚀' },
  { category: 'other', label: 'OTHER', colour: 'text-[#39FF14]', dotColour: 'bg-[#39FF14]', icon: '🛰' },
];

export default function OperationsPanel({
  shaderMode,
  onShaderChange,
  layers,
  layerLoading = {},
  onLayerToggle,
  showPaths,
  onShowPathsToggle,
  altitudeFilter,
  onAltitudeToggle,
  showSatPaths,
  onShowSatPathsToggle,
  satCategoryFilter,
  onSatCategoryToggle,
  onResetView,
  onLocateMe,
  geoStatus,
  isMobile,
  zoneFilters,
  onZoneFilterToggle,
  heatmapMode,
  onHeatmapModeChange,
}: OperationsPanelProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  // Count active layers for the FAB badge
  const activeLayerCount = Object.values(layers).filter(Boolean).length;

  /* ── Shared panel inner content (used by both desktop & mobile) ── */
  const panelContent = (
    <>
      {/* Optics Section */}
      <div className="p-3 border-b border-wv-border">
        <div className="text-[9px] text-wv-muted tracking-widest uppercase mb-2">Optics Mode</div>
        <div className="grid grid-cols-2 gap-1">
          {SHADER_OPTIONS.map(({ value, label, colour }) => (
            <button
              key={value}
              onClick={() => onShaderChange(value)}
              className={`
                px-2 py-1.5 rounded text-[10px] font-bold tracking-wider
                transition-all duration-200
                ${isMobile ? 'min-h-[44px]' : ''}
                ${shaderMode === value
                  ? `${colour} bg-white/10 ring-1 ring-white/20`
                  : 'text-wv-muted hover:text-wv-text hover:bg-white/5'
                }
              `}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="p-3 border-b border-wv-border">
        <div className="text-[9px] text-wv-muted tracking-widest uppercase mb-1">Map Tiles</div>
        <div className="text-[10px] text-wv-cyan font-bold tracking-wider">GOOGLE 3D (FIXED)</div>
      </div>

      {/* Data Layers Section */}
      <div className="p-3 border-b border-wv-border">
        <div className="text-[9px] text-wv-muted tracking-widest uppercase mb-2">Data Layers</div>
        <div className="flex flex-col gap-1">
          {LAYER_OPTIONS.map(({ key, label, icon }) => {
            const isOn = layers[key];
            const isLoading = !!layerLoading[key];
            return (
              <button
                key={key}
                onClick={() => onLayerToggle(key)}
                className={`
                  flex items-center gap-2 px-2 py-1.5 rounded text-[10px]
                  transition-all duration-200 text-left
                  ${isMobile ? 'min-h-[44px] text-[12px]' : ''}
                  ${isOn
                    ? isLoading ? 'text-wv-amber bg-wv-amber/10' : 'text-wv-green bg-wv-green/10'
                    : 'text-wv-muted hover:text-wv-text hover:bg-white/5'
                  }
                `}
              >
                <span className="text-sm">{icon}</span>
                <span className="tracking-wider">{label}</span>
                {isOn && isLoading ? (
                  <span className="ml-auto flex items-center gap-1.5">
                    <span className="text-[8px] text-wv-amber tracking-wider animate-pulse">LOADING</span>
                    <span className="w-1.5 h-1.5 rounded-full bg-wv-amber animate-pulse" />
                  </span>
                ) : (
                  <span className={`ml-auto w-1.5 h-1.5 rounded-full transition-colors duration-300 ${isOn ? 'bg-wv-green' : 'bg-wv-muted/30'}`} />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Flight Filters Section */}
      {layers.flights && (
        <div className="p-3">
          <div className="text-[9px] text-wv-muted tracking-widest uppercase mb-2">Flight Filters</div>
          <button
            onClick={onShowPathsToggle}
            className={`
              flex items-center gap-2 px-2 py-1.5 rounded text-[10px] w-full
              transition-all duration-200 text-left mb-1
              ${isMobile ? 'min-h-[44px]' : ''}
              ${showPaths
                ? 'text-wv-cyan bg-wv-cyan/10'
                : 'text-wv-muted hover:text-wv-text hover:bg-white/5'
              }
            `}
          >
            <span className="text-sm">⟿</span>
            <span className="tracking-wider">ROUTE PATHS</span>
            <span className={`ml-auto w-1.5 h-1.5 rounded-full ${showPaths ? 'bg-wv-cyan' : 'bg-wv-muted/30'}`} />
          </button>
          <div className="text-[8px] text-wv-muted tracking-widest uppercase mt-2 mb-1 px-1">Altitude Bands</div>
          <div className="flex flex-col gap-0.5">
            {ALTITUDE_BANDS.map(({ band, label, colour, dotColour }) => (
              <button
                key={band}
                onClick={() => onAltitudeToggle(band)}
                className={`
                  flex items-center gap-2 px-2 py-1 rounded text-[9px]
                  transition-all duration-200 text-left
                  ${isMobile ? 'min-h-[40px]' : ''}
                  ${altitudeFilter[band]
                    ? `${colour} bg-white/5`
                    : 'text-wv-muted/40 hover:text-wv-muted hover:bg-white/5 line-through'
                  }
                `}
              >
                <span className={`w-2 h-2 rounded-full ${altitudeFilter[band] ? dotColour : 'bg-wv-muted/20'}`} />
                <span className="tracking-wider">{label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Satellite Filters Section */}
      {layers.satellites && (
        <div className="p-3 border-t border-wv-border">
          <div className="text-[9px] text-wv-muted tracking-widest uppercase mb-2">Satellite Filters</div>
          <button
            onClick={onShowSatPathsToggle}
            className={`
              flex items-center gap-2 px-2 py-1.5 rounded text-[10px] w-full
              transition-all duration-200 text-left mb-1
              ${isMobile ? 'min-h-[44px]' : ''}
              ${showSatPaths
                ? 'text-wv-green bg-wv-green/10'
                : 'text-wv-muted hover:text-wv-text hover:bg-white/5'
              }
            `}
          >
            <span className="text-sm">⟿</span>
            <span className="tracking-wider">ORBIT PATHS</span>
            <span className={`ml-auto w-1.5 h-1.5 rounded-full ${showSatPaths ? 'bg-wv-green' : 'bg-wv-muted/30'}`} />
          </button>
          <div className="text-[8px] text-wv-muted tracking-widest uppercase mt-2 mb-1 px-1">Categories</div>
          <div className="flex flex-col gap-0.5">
            {SATELLITE_CATEGORIES.map(({ category, label, colour, dotColour }) => (
              <button
                key={category}
                onClick={() => onSatCategoryToggle(category)}
                className={`
                  flex items-center gap-2 px-2 py-1 rounded text-[9px]
                  transition-all duration-200 text-left
                  ${isMobile ? 'min-h-[40px]' : ''}
                  ${satCategoryFilter[category]
                    ? `${colour} bg-white/5`
                    : 'text-wv-muted/40 hover:text-wv-muted hover:bg-white/5 line-through'
                  }
                `}
              >
                <span className={`w-2 h-2 rounded-full ${satCategoryFilter[category] ? dotColour : 'bg-wv-muted/20'}`} />
                <span className="tracking-wider">{label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Zone Filters */}
      {layers.zones && (
        <div className="p-3 border-t border-wv-border">
          <div className="text-[9px] text-wv-muted tracking-widest uppercase mb-2">Zone Filters</div>
          <div className="flex flex-col gap-0.5">
            {([
              { key: 'gpsBlockade' as const, label: 'GPS BLOCKED', color: 'text-[#FF0080]', dot: 'bg-[#FF0080]' },
              { key: 'warZones' as const,    label: 'CONFLICT ZONES', color: 'text-[#FF2200]', dot: 'bg-[#FF2200]' },
              { key: 'sanctions' as const,   label: 'SANCTIONS', color: 'text-[#FFB300]', dot: 'bg-[#FFB300]' },
            ]).map(({ key, label, color, dot }) => (
              <button
                key={key}
                onClick={() => onZoneFilterToggle(key)}
                className={`
                  flex items-center gap-2 px-2 py-1 rounded text-[9px]
                  transition-all duration-200 text-left
                  ${isMobile ? 'min-h-[40px]' : ''}
                  ${zoneFilters[key]
                    ? `${color} bg-white/5`
                    : 'text-wv-muted/40 hover:text-wv-muted hover:bg-white/5 line-through'
                  }
                `}
              >
                <span className={`w-2 h-2 rounded-full ${zoneFilters[key] ? dot : 'bg-wv-muted/20'}`} />
                <span className="tracking-wider">{label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Heatmap Mode */}
      {layers.heatmap && (
        <div className="p-3 border-t border-wv-border">
          <div className="text-[9px] text-wv-muted tracking-widest uppercase mb-2">Density Source</div>
          <div className="grid grid-cols-3 gap-1">
            {([
              { value: 'flights' as const, label: 'FLIGHTS' },
              { value: 'ships' as const, label: 'SHIPS' },
              { value: 'combined' as const, label: 'ALL' },
            ]).map(({ value, label }) => (
              <button
                key={value}
                onClick={() => onHeatmapModeChange(value)}
                className={`
                  px-1 py-1.5 rounded text-[9px] font-bold tracking-wider
                  transition-all duration-200
                  ${heatmapMode === value
                    ? 'text-wv-cyan bg-wv-cyan/20 ring-1 ring-wv-cyan/30'
                    : 'text-wv-muted hover:text-wv-text hover:bg-white/5'
                  }
                `}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Locate Me + Reset View */}
      <div className="p-3 border-t border-wv-border flex flex-col gap-1">
        <button
          onClick={onLocateMe}
          disabled={geoStatus === 'requesting'}
          className={`
            w-full px-3 py-2 rounded text-[10px] font-bold tracking-wider
            transition-all duration-200 flex items-center justify-center gap-2
            ${isMobile ? 'min-h-[48px] text-[12px]' : ''}
            ${geoStatus === 'requesting'
              ? 'text-wv-cyan/50 bg-wv-cyan/5 cursor-wait'
              : geoStatus === 'success'
                ? 'text-wv-green bg-wv-green/10 hover:bg-wv-green/20'
                : 'text-wv-cyan bg-wv-cyan/10 hover:bg-wv-cyan/20'
            }
          `}
        >
          <span>{geoStatus === 'requesting' ? '◌' : '◎'}</span>
          <span>
            {geoStatus === 'requesting'
              ? 'LOCATING…'
              : geoStatus === 'success'
                ? 'RE-LOCATE'
                : 'LOCATE ME'
            }
          </span>
        </button>
        <button
          onClick={onResetView}
          className={`w-full px-3 py-2 rounded text-[10px] font-bold tracking-wider
            text-wv-amber bg-wv-amber/10 hover:bg-wv-amber/20
            transition-all duration-200 flex items-center justify-center gap-2
            ${isMobile ? 'min-h-[48px] text-[12px]' : ''}`}
        >
          <span>⟲</span>
          <span>RESET VIEW</span>
        </button>
      </div>
    </>
  );

  /* ── Mobile: FAB + full-screen modal ── */
  if (isMobile) {
    return (
      <>
        {/* Floating Action Button */}
        <button
          onClick={() => setMobileOpen(true)}
          className="fixed top-3 left-3 z-40 w-11 h-11 rounded-lg panel-glass
                     flex items-center justify-center
                     text-wv-green hover:bg-white/10 transition-colors
                     select-none active:scale-95"
          aria-label="Open operations panel"
        >
          <span className="text-lg">⚙</span>
          {activeLayerCount > 0 && (
            <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-wv-green
                             text-[8px] text-wv-black font-bold flex items-center justify-center">
              {activeLayerCount}
            </span>
          )}
        </button>

        <MobileModal
          open={mobileOpen}
          onClose={() => setMobileOpen(false)}
          title="Operations"
          icon="⚙"
          accent="bg-wv-green"
        >
          {panelContent}
        </MobileModal>
      </>
    );
  }

  /* ── Desktop: fixed side panel (unchanged) ── */
  return (
    <div className="fixed top-4 left-4 w-56 panel-glass rounded-lg overflow-hidden z-40 select-none max-h-[calc(100vh-2rem)] overflow-y-auto">
      {/* Header */}
      <div className="px-3 py-2 border-b border-wv-border flex items-center gap-2">
        <div className="w-2 h-2 rounded-full bg-wv-green animate-pulse" />
        <span className="text-[10px] text-wv-muted tracking-widest uppercase">Operations</span>
      </div>
      {panelContent}
    </div>
  );
}
