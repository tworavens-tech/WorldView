export type StrategicType =
  | 'refinery'
  | 'chokepoint'
  | 'energy'
  | 'port'
  | 'subsea-cable'
  | 'nuclear';

export interface StrategicPoint {
  id: string;
  name: string;
  type: StrategicType;
  country: string;
  lat: number;
  lon: number;
  notes?: string;
}

export const STRATEGIC_POINTS: StrategicPoint[] = [
  { id: 'sp-hormuz', name: 'Strait of Hormuz', type: 'chokepoint', country: 'Iran/Oman', lat: 26.566, lon: 56.25, notes: 'Major global oil transit chokepoint' },
  { id: 'sp-suez', name: 'Suez Canal', type: 'chokepoint', country: 'Egypt', lat: 30.7, lon: 32.35, notes: 'Critical Europe-Asia maritime route' },
  { id: 'sp-bab', name: 'Bab el-Mandeb', type: 'chokepoint', country: 'Yemen/Djibouti', lat: 12.59, lon: 43.33, notes: 'Red Sea gateway' },
  { id: 'sp-malacca', name: 'Strait of Malacca', type: 'chokepoint', country: 'Singapore/Malaysia', lat: 2.5, lon: 101.0, notes: 'Key Indo-Pacific chokepoint' },
  { id: 'sp-panama', name: 'Panama Canal', type: 'chokepoint', country: 'Panama', lat: 9.08, lon: -79.68, notes: 'Atlantic-Pacific shipping corridor' },

  { id: 'sp-ras-tanura', name: 'Ras Tanura Refinery', type: 'refinery', country: 'Saudi Arabia', lat: 26.64, lon: 50.16, notes: 'Large Saudi refining/export hub' },
  { id: 'sp-jamnagar', name: 'Jamnagar Refinery Complex', type: 'refinery', country: 'India', lat: 22.37, lon: 69.87, notes: 'One of the largest refinery complexes globally' },
  { id: 'sp-port-arthur', name: 'Port Arthur Refinery', type: 'refinery', country: 'USA', lat: 29.89, lon: -93.94, notes: 'Major US Gulf Coast refinery node' },
  { id: 'sp-rotterdam-ref', name: 'Rotterdam Refining Hub', type: 'refinery', country: 'Netherlands', lat: 51.94, lon: 4.14, notes: 'EU strategic refinery/port cluster' },

  { id: 'sp-rotterdam-port', name: 'Port of Rotterdam', type: 'port', country: 'Netherlands', lat: 51.95, lon: 4.13, notes: 'Largest European seaport' },
  { id: 'sp-singapore-port', name: 'Port of Singapore', type: 'port', country: 'Singapore', lat: 1.26, lon: 103.84, notes: 'Global container/shipping hub' },
  { id: 'sp-shanghai-port', name: 'Port of Shanghai', type: 'port', country: 'China', lat: 31.4, lon: 121.8, notes: 'High-volume global port' },
  { id: 'sp-houston-port', name: 'Port of Houston', type: 'port', country: 'USA', lat: 29.73, lon: -95.0, notes: 'US petrochemical export corridor' },

  { id: 'sp-zaporizhzhia', name: 'Zaporizhzhia NPP', type: 'nuclear', country: 'Ukraine', lat: 47.511, lon: 34.585, notes: 'Largest nuclear plant in Europe' },
  { id: 'sp-borssele', name: 'Borssele NPP', type: 'nuclear', country: 'Netherlands', lat: 51.43, lon: 3.72, notes: 'EU grid-critical nuclear node' },

  { id: 'sp-fiber-marseille', name: 'Marseille Cable Landing', type: 'subsea-cable', country: 'France', lat: 43.29, lon: 5.37, notes: 'Major Mediterranean submarine cable landing area' },
  { id: 'sp-fiber-singapore', name: 'Singapore Cable Landing', type: 'subsea-cable', country: 'Singapore', lat: 1.29, lon: 103.85, notes: 'High-density APAC cable landing area' },
  { id: 'sp-fiber-virginia', name: 'Virginia Beach Cable Landing', type: 'subsea-cable', country: 'USA', lat: 36.85, lon: -75.98, notes: 'Transatlantic cable landing cluster' },

  { id: 'sp-itaipu', name: 'Itaipu Hydropower', type: 'energy', country: 'Brazil/Paraguay', lat: -25.406, lon: -54.588, notes: 'Large hydroelectric generation asset' },
  { id: 'sp-gorgon-lng', name: 'Gorgon LNG', type: 'energy', country: 'Australia', lat: -20.45, lon: 115.04, notes: 'Major LNG export infrastructure' },
];
