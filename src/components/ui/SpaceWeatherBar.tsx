/**
 * SpaceWeatherBar — compact NOAA space weather status strip.
 * Shows Kp index, solar wind Bz, GPS disruption risk.
 */

import type { SpaceWeather } from '../../hooks/useSurveillance';

interface SpaceWeatherBarProps {
  data: SpaceWeather | null;
}

const RISK_COLOR: Record<string, string> = {
  low:    'text-green-400 border-green-500/40',
  medium: 'text-yellow-400 border-yellow-500/40',
  high:   'text-red-400 border-red-500/60',
};

const KP_COLOR = (kp: number) =>
  kp >= 7 ? 'text-red-400' : kp >= 5 ? 'text-orange-400' : kp >= 3 ? 'text-yellow-400' : 'text-green-400';

export default function SpaceWeatherBar({ data }: SpaceWeatherBarProps) {
  if (!data) return null;

  const kp = data.kp?.value ?? null;
  const bz = data.solarWind?.bz ?? null;
  const speed = data.solarWind?.speed ?? null;

  return (
    <div className="fixed top-0 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 px-3 py-1 bg-black/80 border-b border-cyan-500/20 text-[10px] font-mono">
      <span className="text-gray-500">☀ SPACE WEATHER</span>

      <span className="text-gray-600">|</span>

      <span>
        Kp: <span className={kp !== null ? KP_COLOR(kp) : 'text-gray-500'}>{kp !== null ? kp.toFixed(1) : '—'}</span>
      </span>

      <span>
        Bz: <span className={bz !== null ? (bz < -5 ? 'text-red-400' : bz < 0 ? 'text-yellow-400' : 'text-green-400') : 'text-gray-500'}>
          {bz !== null ? `${bz > 0 ? '+' : ''}${bz.toFixed(1)} nT` : '—'}
        </span>
      </span>

      {speed !== null && (
        <span>SW: <span className="text-cyan-400">{Math.round(speed)} km/s</span></span>
      )}

      <span className="text-gray-600">|</span>

      <span>GPS: <span className={RISK_COLOR[data.gpsRisk ?? 'low']?.split(' ')[0] || 'text-green-400'}>{(data.gpsRisk ?? 'low').toUpperCase()}</span></span>
      <span>Storm: <span className={RISK_COLOR[data.geomStormRisk ?? 'low']?.split(' ')[0] || 'text-green-400'}>{(data.geomStormRisk ?? 'low').toUpperCase()}</span></span>

      {(data.alerts ?? []).length > 0 && (
        <>
          <span className="text-gray-600">|</span>
          <span className="text-orange-400 animate-pulse">⚠ {data.alerts.length} NOAA ALERT{data.alerts.length > 1 ? 'S' : ''}</span>
        </>
      )}
    </div>
  );
}
