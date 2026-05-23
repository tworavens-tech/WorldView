import { useState, useEffect } from 'react';

export interface WantedPerson {
  id: string;
  name: string;
  forename: string;
  surname: string;
  nationalities: string[];
  sex: string;
  dob: string | null;
  charges: string;
  thumbnail: string | null;
  latitude: number;
  longitude: number;
}

// Country code → approximate centroid [lat, lon]
const COUNTRY_CENTROIDS: Record<string, [number, number]> = {
  AF: [33.93, 67.71], AL: [41.15, 20.17], DZ: [28.03, 1.66], AO: [-11.2, 17.87],
  AR: [-38.41, -63.62], AM: [40.07, 45.04], AU: [-25.27, 133.78], AT: [47.52, 14.55],
  AZ: [40.14, 47.58], BD: [23.68, 90.36], BE: [50.5, 4.47], BJ: [9.31, 2.32],
  BO: [-16.29, -63.59], BA: [44.0, 17.68], BR: [-14.24, -51.93], BG: [42.73, 25.48],
  BF: [12.36, -1.56], BI: [-3.37, 29.92], KH: [12.57, 104.99], CM: [3.85, 11.5],
  CA: [56.13, -106.35], CF: [6.61, 20.94], TD: [15.45, 18.73], CL: [-35.68, -71.54],
  CN: [35.86, 104.19], CO: [4.57, -74.3], CD: [-4.04, 21.76], CG: [-0.23, 15.83],
  CR: [9.75, -83.75], HR: [45.1, 15.2], CU: [21.52, -77.78], CZ: [49.82, 15.47],
  DK: [56.26, 9.5], DO: [18.74, -70.16], EC: [-1.83, -78.18], EG: [26.82, 30.8],
  SV: [13.79, -88.9], ET: [9.14, 40.49], FI: [61.92, 25.75], FR: [46.23, 2.21],
  GA: [-0.8, 11.61], DE: [51.17, 10.45], GH: [7.95, -1.02], GR: [39.07, 21.82],
  GT: [15.78, -90.23], GN: [9.95, -11.2], GW: [11.8, -15.18], HT: [18.97, -72.29],
  HN: [15.2, -86.24], HU: [47.16, 19.5], IN: [20.59, 78.96], ID: [-0.79, 113.92],
  IR: [32.43, 53.69], IQ: [33.22, 43.68], IE: [53.41, -8.24], IL: [31.05, 34.85],
  IT: [41.87, 12.57], JM: [18.11, -77.3], JP: [36.2, 138.25], JO: [30.59, 36.24],
  KZ: [48.02, 66.92], KE: [-0.02, 37.91], KP: [40.34, 127.51], KR: [35.91, 127.77],
  KW: [29.31, 47.48], KG: [41.2, 74.77], LA: [19.86, 102.5], LB: [33.85, 35.86],
  LR: [6.43, -9.43], LY: [26.34, 17.23], LT: [55.17, 23.88], MK: [41.61, 21.75],
  MG: [-18.77, 46.87], MW: [-13.25, 34.3], MY: [4.21, 108.0], ML: [17.57, -3.99],
  MR: [21.01, -10.94], MX: [23.63, -102.55], MD: [47.41, 28.37], MA: [31.79, -7.09],
  MZ: [-18.67, 35.53], MM: [21.91, 95.96], NA: [-22.96, 18.49], NP: [28.39, 84.12],
  NL: [52.13, 5.29], NZ: [-40.9, 174.89], NI: [12.87, -85.21], NE: [17.61, 8.08],
  NG: [9.08, 8.68], NO: [60.47, 8.47], OM: [21.0, 57.0], PK: [30.38, 69.35],
  PA: [8.54, -80.78], PG: [-6.31, 143.96], PY: [-23.44, -58.44], PE: [-9.19, -75.02],
  PH: [12.88, 121.77], PL: [51.92, 19.15], PT: [39.4, -8.22], PR: [18.22, -66.59],
  QA: [25.35, 51.18], RO: [45.94, 24.97], RU: [61.52, 105.32], RW: [-1.94, 29.87],
  SA: [23.89, 45.08], SN: [14.5, -14.45], RS: [44.02, 21.01], SL: [8.46, -11.78],
  SO: [5.15, 46.2], ZA: [-30.56, 22.94], SS: [4.86, 31.57], ES: [40.46, -3.75],
  LK: [7.87, 80.77], SD: [12.86, 30.22], SE: [60.13, 18.64], CH: [46.82, 8.23],
  SY: [34.8, 38.99], TW: [23.7, 121.0], TJ: [38.86, 71.28], TZ: [-6.37, 34.89],
  TH: [15.87, 100.99], TL: [-8.87, 125.73], TG: [8.62, 0.82], TN: [33.89, 9.54],
  TR: [38.96, 35.24], TM: [38.97, 59.56], UG: [1.37, 32.29], UA: [48.38, 31.17],
  AE: [23.42, 53.85], GB: [55.38, -3.44], US: [37.09, -95.71], UY: [-32.52, -55.77],
  UZ: [41.38, 64.59], VE: [6.42, -66.59], VN: [14.06, 108.28], YE: [15.55, 48.52],
  ZM: [-13.13, 27.85], ZW: [-19.02, 29.15],
};

const DEFAULT_COORDS: [number, number] = [0, 0];

export function usePersons(enabled: boolean) {
  const [persons, setPersons] = useState<WantedPerson[]>([]);

  useEffect(() => {
    if (!enabled) return;

    const load = async () => {
      try {
        const res = await fetch('/api/persons');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();

        const mapped: WantedPerson[] = data
          .filter((p: any) => p.nationalities?.length > 0)
          .map((p: any) => {
            const nat = p.nationalities[0];
            const [lat, lon] = COUNTRY_CENTROIDS[nat] ?? DEFAULT_COORDS;
            // Spread within country to avoid stacking
            const jitter = () => (Math.random() - 0.5) * 6;
            return { ...p, latitude: lat + jitter(), longitude: lon + jitter() };
          });

        setPersons(mapped);
        console.info(`[PERSONS] Loaded ${mapped.length} INTERPOL red notices`);
      } catch (err) {
        console.warn('[PERSONS] Failed to load:', err);
      }
    };

    load();
    const t = setInterval(load, 3600_000); // refresh every hour
    return () => clearInterval(t);
  }, [enabled]);

  return { persons };
}
