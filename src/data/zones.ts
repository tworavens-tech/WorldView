/**
 * Geopolitical zones data — GPS jamming, active conflicts, sanctions.
 * Sources: GPSJAM.org, ACLED, OFAC/EU/UN sanctions lists (open data).
 * Coordinates: [longitude, latitude] pairs (GeoJSON convention).
 */

export type ZoneType = 'gps-blockade' | 'war-zone' | 'sanctions';
export type ZoneSeverity = 'low' | 'medium' | 'high' | 'critical';

export interface Zone {
  id: string;
  name: string;
  type: ZoneType;
  description: string;
  source: string;
  severity: ZoneSeverity;
  geometry:
    | { kind: 'polygon'; coords: number[] }      // flat [lon,lat,lon,lat,...] for Cesium
    | { kind: 'circle'; lon: number; lat: number; radiusMeters: number };
  updatedAt: string;
  recentEvents?: string[];
  frontlineNote?: string;
}

function poly(...pairs: [number, number][]): number[] {
  return pairs.flatMap(([lon, lat]) => [lon, lat]);
}

export const ZONES: Zone[] = [
  // ─── GPS BLOCKADE / JAMMING ───────────────────────────────────
  {
    id: 'gps-ua-east',
    name: 'GPS Jamming — Eastern Ukraine',
    type: 'gps-blockade',
    description: 'Active GPS/GNSS jamming and spoofing reported across frontline areas. Source: GPSJAM.org daily heatmap.',
    source: 'GPSJAM.org / Eurocontrol NOTAMs',
    severity: 'critical',
    geometry: {
      kind: 'circle',
      lon: 37.5,
      lat: 47.8,
      radiusMeters: 550_000,
    },
    updatedAt: '2025-01',
    recentEvents: [
      'Eurocontrol NOTAM active: GPS unreliable within 500km of frontline',
      'Multiple civil aircraft reported position deviations over eastern Ukraine',
      'GPSJAM.org heatmap shows persistent jamming across Donetsk, Zaporizhzhia',
      'FAA NOTAM restricts civil aviation over Ukrainian airspace',
    ],
  },
  {
    id: 'gps-il-gaza',
    name: 'GPS Jamming — Israel / Gaza / Lebanon',
    type: 'gps-blockade',
    description: 'Widespread GPS denial active since Oct 2023. Affects civil aviation over entire Eastern Mediterranean.',
    source: 'GPSJAM.org / IATA / ICAO NOTAMs',
    severity: 'critical',
    geometry: {
      kind: 'circle',
      lon: 35.1,
      lat: 32.0,
      radiusMeters: 420_000,
    },
    updatedAt: '2025-01',
    recentEvents: [
      'ICAO issued Level 3 safety concern for Eastern Mediterranean GPS',
      'Flights into Tel Aviv (TLV) frequently deviated up to 50nm off course',
      'GPS spoofing pushing aircraft into Lebanese/Iranian airspace in error',
      'IATA recommends IRS-only backup navigation for aircraft below FL200',
    ],
  },
  {
    id: 'gps-kaliningrad',
    name: 'GPS Jamming — Kaliningrad',
    type: 'gps-blockade',
    description: 'Russian electronic warfare unit Kaliningrad has disrupted GPS across the Baltic region since 2016.',
    source: 'Finnish Transport Authority / GPSJAM.org',
    severity: 'high',
    geometry: {
      kind: 'circle',
      lon: 20.5,
      lat: 54.7,
      radiusMeters: 300_000,
    },
    updatedAt: '2025-01',
    recentEvents: [
      'Finland CAA reported GPS anomalies affecting Helsinki approach corridors',
      'Estonia, Latvia and Lithuania filed formal ICAO complaints on jamming incidents',
      'NATO Baltic Air Policing aircraft noted navigation interference',
    ],
  },
  {
    id: 'gps-syria-iraq',
    name: 'GPS Jamming — Syria / Iraq Border',
    type: 'gps-blockade',
    description: 'Persistent GPS interference from multiple actors. ICAO has issued repeated safety warnings.',
    source: 'ICAO SIGMET / GPSJAM.org',
    severity: 'high',
    geometry: {
      kind: 'circle',
      lon: 38.5,
      lat: 35.5,
      radiusMeters: 400_000,
    },
    updatedAt: '2025-01',
  },
  {
    id: 'gps-nkorea',
    name: 'GPS Jamming — North Korea',
    type: 'gps-blockade',
    description: 'North Korea periodically jams GPS affecting South Korea, Japan and sea lanes. Documented since 2010.',
    source: 'South Korean MOLIT / NTA',
    severity: 'high',
    geometry: {
      kind: 'circle',
      lon: 127.5,
      lat: 39.5,
      radiusMeters: 380_000,
    },
    updatedAt: '2025-01',
  },
  {
    id: 'gps-iran',
    name: 'GPS Jamming — Iran / Persian Gulf',
    type: 'gps-blockade',
    description: 'Iran operates GPS spoofing capabilities in the Strait of Hormuz area. Multiple shipping incidents recorded.',
    source: 'US MARAD Advisory / GPSJAM.org',
    severity: 'high',
    geometry: {
      kind: 'circle',
      lon: 56.3,
      lat: 26.5,
      radiusMeters: 350_000,
    },
    updatedAt: '2025-01',
  },
  {
    id: 'gps-libya',
    name: 'GPS Jamming — Libya',
    type: 'gps-blockade',
    description: 'Sporadic GPS interference linked to Wagner Group electronic warfare systems operating in Libya.',
    source: 'GPSJAM.org / Eurocontrol',
    severity: 'medium',
    geometry: {
      kind: 'circle',
      lon: 14.2,
      lat: 27.0,
      radiusMeters: 450_000,
    },
    updatedAt: '2025-01',
  },

  // ─── WAR ZONES / ACTIVE CONFLICTS ────────────────────────────
  {
    id: 'war-ukraine',
    name: 'Ukraine — Active Conflict Zone',
    type: 'war-zone',
    description: 'Full-scale Russian invasion ongoing since Feb 2022. Entire country under threat; eastern/southern regions active frontline.',
    source: 'ACLED / UN OCHA / ISW',
    severity: 'critical',
    geometry: {
      kind: 'polygon',
      coords: poly(
        [22.1, 52.4], [24.0, 52.8], [27.0, 52.5], [30.0, 52.6], [33.5, 52.3],
        [38.5, 52.0], [40.2, 49.5], [39.7, 47.8], [37.6, 46.6], [35.0, 45.3],
        [33.5, 44.4], [31.5, 45.3], [30.5, 46.5], [28.0, 45.7], [25.5, 45.4],
        [22.5, 46.5], [22.0, 48.5], [22.1, 52.4],
      ),
    },
    updatedAt: '2025-01',
    frontlineNote: 'Frontline runs ~1,100km — Kherson/Zaporizhzhia sector stable; Donetsk axis sees daily advances/losses of 1–5km. Kursk incursion ongoing.',
    recentEvents: [
      'ISW: Russian forces advancing in Donetsk oblast near Pokrovsk and Kurakhove',
      'Ukrainian long-range strike hit Russian oil infrastructure in Saratov region',
      'Kharkiv: Russian glide bomb strikes on civilian infrastructure reported',
      'Kursk: Ukrainian forces maintain bridgehead under sustained Russian counterattack',
      'Zaporizhzhia nuclear plant on backup power after grid attack',
    ],
  },
  {
    id: 'war-gaza',
    name: 'Gaza Strip — Active Conflict Zone',
    type: 'war-zone',
    description: 'Active armed conflict since Oct 2023. Gaza Strip under intensive military operations. Civilian infrastructure severely damaged.',
    source: 'ACLED / UN OCHA / UNOSAT',
    severity: 'critical',
    geometry: {
      kind: 'polygon',
      coords: poly(
        [34.20, 31.59], [34.30, 31.59], [34.56, 31.48],
        [34.56, 31.22], [34.24, 31.21], [34.20, 31.35], [34.20, 31.59],
      ),
    },
    updatedAt: '2025-01',
    frontlineNote: 'IDF operating across all Gaza governorates. Rafah crossing closed. Northern Gaza largely destroyed. Ground operations continuing in Khan Yunis and Rafah.',
    recentEvents: [
      'IDF announces new ground operations in northern Gaza (Jabalia)',
      'UN OCHA: 90% of Gaza population displaced, acute famine conditions in north',
      'Ceasefire negotiations in Cairo ongoing — Hamas and Israel delegations present',
      'UNOSAT damage assessment: 60% of structures in Gaza damaged or destroyed',
      'Hezbollah cross-border fire exchange reported along Lebanese border',
    ],
  },
  {
    id: 'war-sudan',
    name: 'Sudan — Civil War',
    type: 'war-zone',
    description: 'Conflict between SAF and RSF since April 2023. Khartoum and Darfur hardest hit. Major humanitarian crisis.',
    source: 'ACLED / UN OCHA',
    severity: 'critical',
    geometry: {
      kind: 'polygon',
      coords: poly(
        [21.8, 22.0], [25.0, 22.0], [38.6, 22.0], [38.6, 17.5],
        [37.0, 14.0], [36.5, 12.0], [34.0, 11.0], [30.0, 10.0],
        [27.0, 10.5], [24.0, 11.0], [23.4, 15.0], [21.8, 20.0], [21.8, 22.0],
      ),
    },
    updatedAt: '2025-01',
    frontlineNote: 'RSF controls most of Darfur and Khartoum. SAF holds Khartoum North and corridor to Port Sudan. Frontline fluid in Gezira state.',
    recentEvents: [
      'RSF artillery strikes on Port Sudan — first attacks on de-facto capital',
      'UN: 8.8 million people displaced — largest displacement crisis globally',
      'ICRC reports El Fasher under siege, civilian casualties mounting in North Darfur',
      'SAF airstrike on Omdurman market kills 43 civilians (UN confirmed)',
    ],
  },
  {
    id: 'war-yemen',
    name: 'Yemen — Armed Conflict',
    type: 'war-zone',
    description: 'Ongoing civil war and Houthi operations including missile/drone attacks on shipping in the Red Sea since 2015.',
    source: 'ACLED / UN OCHA / UKMTO',
    severity: 'critical',
    geometry: {
      kind: 'polygon',
      coords: poly(
        [42.5, 19.0], [44.0, 19.0], [50.0, 18.0], [52.3, 16.5],
        [54.5, 16.0], [54.9, 14.0], [53.1, 12.6], [50.7, 11.5],
        [46.5, 11.5], [43.2, 12.5], [42.7, 13.8], [42.5, 16.0], [42.5, 19.0],
      ),
    },
    updatedAt: '2025-01',
    frontlineNote: 'Houthi (Ansar Allah) controls Sanaa, Hodeidah, Saada. Internationally recognized government holds Aden and southern coast. Marib frontline contested.',
    recentEvents: [
      'Houthi ballistic missile targeting Israeli port of Eilat intercepted by Arrow-3',
      'US/UK airstrike on Houthi missile storage sites in Hodeidah governorate',
      'UKMTO: 3 commercial vessels attacked in Gulf of Aden in 48h window',
      'Houthi drone swarm intercepted by USS Gravely — 17 drones destroyed',
      'Lloyd\'s insurance surcharge for Red Sea transit raised to 1.2% ship value',
    ],
  },
  {
    id: 'war-somalia',
    name: 'Somalia — Al-Shabaab Conflict',
    type: 'war-zone',
    description: 'Ongoing Al-Shabaab insurgency across central and southern Somalia. Piracy threat in adjacent waters.',
    source: 'ACLED / EU NAVFOR',
    severity: 'high',
    geometry: {
      kind: 'polygon',
      coords: poly(
        [41.0, 12.0], [44.0, 11.5], [48.0, 11.5], [51.5, 11.0],
        [51.4, 8.0], [51.0, 4.0], [43.5, -1.7], [41.5, 1.5],
        [41.0, 4.5], [40.8, 8.0], [41.0, 12.0],
      ),
    },
    updatedAt: '2025-01',
    recentEvents: [
      'Al-Shabaab IED attack on AU Mission convoy near Mogadishu kills 8',
      'SNA forces retake Xudur district following week-long offensive',
      'UNODC: Piracy incidents in Gulf of Aden up 40% — 6 vessels approached',
    ],
  },
  {
    id: 'war-drc',
    name: 'DR Congo — Eastern DRC Conflict',
    type: 'war-zone',
    description: 'M23 rebellion and multi-group conflict in North/South Kivu and Ituri provinces. Major humanitarian emergency.',
    source: 'ACLED / UN MONUSCO',
    severity: 'high',
    geometry: {
      kind: 'polygon',
      coords: poly(
        [26.0, 5.0], [30.0, 5.0], [31.3, 3.0], [31.5, 0.0],
        [30.5, -2.0], [29.0, -5.5], [26.0, -6.0], [25.0, -3.0],
        [25.5, 0.5], [26.0, 3.0], [26.0, 5.0],
      ),
    },
    updatedAt: '2025-01',
    frontlineNote: 'M23/Rwanda-backed forces control Goma and large areas of North Kivu. FARDC holding Bukavu and South Kivu. UN MONUSCO withdrawing.',
    recentEvents: [
      'M23 forces capture Goma — 2 million population displaced from city',
      'Rwanda denies military involvement despite UN Panel evidence of RDF presence',
      'UN MONUSCO begins withdrawal following host-government request',
      'MSF: Goma General Hospital overwhelmed — 900+ wounded in single day',
    ],
  },
  {
    id: 'war-myanmar',
    name: 'Myanmar — Civil War',
    type: 'war-zone',
    description: 'Armed conflict between military junta and resistance forces following 2021 coup. Multiple fronts active.',
    source: 'ACLED / Fortify Rights',
    severity: 'high',
    geometry: {
      kind: 'polygon',
      coords: poly(
        [92.0, 28.5], [95.0, 28.0], [98.5, 26.5], [99.5, 24.0],
        [100.5, 21.5], [101.2, 20.0], [99.5, 16.0], [98.0, 14.5],
        [97.5, 16.5], [95.0, 15.5], [92.5, 22.0], [92.0, 25.0], [92.0, 28.5],
      ),
    },
    updatedAt: '2025-01',
    frontlineNote: 'Military junta (SAC) controls major cities. PDFs and EAOs (KIA, KNLA, AA) control ~60% of territory including entire Rakhine state.',
    recentEvents: [
      'Arakan Army (AA) captures Sittwe port — junta loses last major Rakhine city',
      'SAC airstrikes on Mandalay resistance positions kill 22 civilians',
      'KIA and MNDAA advancing in Shan State toward Chinese border crossings',
      'UN: 2.8 million internally displaced — worst since 2021 coup',
    ],
  },
  {
    id: 'war-sahel',
    name: 'Sahel — Jihadist Insurgency',
    type: 'war-zone',
    description: 'JNIM / ISIS-GS operations across Mali, Burkina Faso, Niger. Multiple coup governments. Wagner/Russia presence.',
    source: 'ACLED / UN MINUSMA',
    severity: 'high',
    geometry: {
      kind: 'polygon',
      coords: poly(
        [-5.5, 20.0], [0.0, 20.0], [4.0, 20.0], [8.0, 20.0], [12.0, 23.0],
        [15.5, 23.0], [15.5, 14.0], [13.0, 13.0], [8.5, 11.0],
        [4.0, 11.0], [0.0, 11.0], [-5.0, 11.0], [-8.0, 14.0],
        [-5.5, 17.5], [-5.5, 20.0],
      ),
    },
    updatedAt: '2025-01',
    recentEvents: [
      'JNIM overruns Burkina Faso military position in Sahel region — 60 soldiers killed',
      'Wagner/Africa Corps advisers present with Malian FAMa during Timbuktu operations',
      'Niger expelled all French and US military — Russian military partnership formalized',
      'UN WFP: food access cut to 90% of northern Mali following JNIM blockade',
    ],
  },
  {
    id: 'war-red-sea',
    name: 'Red Sea — Houthi Maritime Threat Zone',
    type: 'war-zone',
    description: 'Houthi anti-ship missile and drone attacks on commercial shipping. Operation Prosperity Guardian active.',
    source: 'UKMTO / IMO / US CENTCOM',
    severity: 'critical',
    geometry: {
      kind: 'polygon',
      coords: poly(
        [32.0, 30.0], [38.0, 28.0], [43.5, 22.0], [45.0, 15.0],
        [43.0, 11.5], [40.0, 11.5], [37.0, 14.5], [32.5, 22.0],
        [32.0, 27.0], [32.0, 30.0],
      ),
    },
    updatedAt: '2025-01',
    recentEvents: [
      'UKMTO WARNINGORDER: 4 incidents within 72h in southern Red Sea',
      'MV Galaxy Leader remains seized by Houthis — crew of 25 held',
      'Operation Prosperity Guardian: USS Carney and HMS Diamond on active patrol',
      'Suez Canal traffic down 66% vs. 2023 — vessels rerouting via Cape of Good Hope',
      'Maersk, MSC, CMA CGM: Red Sea suspended indefinitely',
    ],
  },

  // ─── SANCTIONS / EMBARGOED ZONES ──────────────────────────────
  {
    id: 'sanction-nkorea',
    name: 'North Korea — UN/US/EU Sanctions',
    type: 'sanctions',
    description: 'Comprehensive international sanctions. UN Security Council resolutions 1718, 1874, 2094, 2270+. Arms embargo, trade restrictions, financial sanctions.',
    source: 'UN Security Council / OFAC / EU',
    severity: 'critical',
    geometry: {
      kind: 'polygon',
      coords: poly(
        [124.2, 40.1], [126.0, 42.5], [129.7, 42.5], [130.7, 42.0],
        [130.6, 40.5], [129.5, 38.5], [127.5, 37.7], [124.5, 37.8],
        [124.2, 38.5], [124.2, 40.1],
      ),
    },
    updatedAt: '2025-01',
  },
  {
    id: 'sanction-iran',
    name: 'Iran — OFAC/EU Sanctions',
    type: 'sanctions',
    description: 'Broad US, EU, and UN sanctions on Iran. Oil, financial, arms sectors. JCPOA nuclear deal collapsed. IRGC sanctioned.',
    source: 'OFAC / EU Council / UN',
    severity: 'critical',
    geometry: {
      kind: 'polygon',
      coords: poly(
        [44.0, 39.8], [48.0, 40.0], [53.0, 37.5], [56.5, 37.5],
        [61.0, 36.5], [63.3, 35.0], [61.5, 29.0], [57.5, 25.0],
        [54.0, 23.5], [50.0, 24.5], [44.5, 26.0], [44.0, 30.0],
        [44.0, 33.5], [44.0, 36.5], [44.0, 39.8],
      ),
    },
    updatedAt: '2025-01',
  },
  {
    id: 'sanction-russia',
    name: 'Russia — Western Sanctions Package',
    type: 'sanctions',
    description: 'Largest sanctions package in history. EU, US, UK, G7 financial, energy, technology, arms sanctions since Feb 2022.',
    source: 'EU Council / OFAC / HM Treasury',
    severity: 'high',
    geometry: {
      kind: 'polygon',
      coords: poly(
        [27.0, 70.0], [60.0, 73.0], [90.0, 72.0], [120.0, 72.0],
        [140.0, 72.0], [170.0, 68.0], [190.0, 63.0], [180.0, 52.0],
        [160.0, 48.0], [135.0, 46.0], [120.0, 50.0], [100.0, 52.0],
        [80.0, 52.0], [60.0, 55.0], [50.0, 45.0], [38.0, 47.0],
        [32.0, 52.0], [27.0, 57.0], [22.0, 60.0], [24.0, 65.0],
        [27.0, 70.0],
      ),
    },
    updatedAt: '2025-01',
  },
  {
    id: 'sanction-syria',
    name: 'Syria — US/EU/Arab League Sanctions',
    type: 'sanctions',
    description: 'Comprehensive sanctions since 2011 civil war. Oil, financial, arms embargo. Caesar Act (US) 2020.',
    source: 'OFAC Caesar Act / EU Council',
    severity: 'high',
    geometry: {
      kind: 'polygon',
      coords: poly(
        [35.7, 37.2], [38.0, 37.4], [42.4, 37.2], [42.4, 33.5],
        [40.7, 32.3], [38.5, 32.7], [36.5, 32.5], [35.5, 33.0],
        [35.7, 35.0], [35.7, 37.2],
      ),
    },
    updatedAt: '2025-01',
  },
  {
    id: 'sanction-belarus',
    name: 'Belarus — EU/US/UK Sanctions',
    type: 'sanctions',
    description: 'Sanctions imposed after 2020 election fraud and support for Russia in Ukraine war. Financial, transport, energy sectors.',
    source: 'EU Council / OFAC / HM Treasury',
    severity: 'medium',
    geometry: {
      kind: 'polygon',
      coords: poly(
        [24.0, 53.9], [26.0, 54.8], [28.0, 56.2], [32.0, 56.0],
        [32.7, 53.5], [32.0, 51.5], [24.5, 51.5], [23.7, 52.5],
        [24.0, 53.9],
      ),
    },
    updatedAt: '2025-01',
  },
  {
    id: 'sanction-cuba',
    name: 'Cuba — US Embargo',
    type: 'sanctions',
    description: 'US trade embargo in place since 1962. Comprehensive restrictions on trade, investment, and financial transactions.',
    source: 'OFAC Cuba Sanctions',
    severity: 'medium',
    geometry: {
      kind: 'polygon',
      coords: poly(
        [-85.0, 23.2], [-82.0, 23.3], [-75.0, 20.0], [-74.2, 19.8],
        [-74.5, 20.5], [-78.0, 22.5], [-82.0, 23.0], [-85.0, 23.2],
      ),
    },
    updatedAt: '2025-01',
  },
  {
    id: 'sanction-venezuela',
    name: 'Venezuela — OFAC Sanctions',
    type: 'sanctions',
    description: 'US sanctions on Venezuelan government and state oil company PDVSA. Gold, oil sector, financial restrictions.',
    source: 'OFAC Venezuela Sanctions',
    severity: 'medium',
    geometry: {
      kind: 'polygon',
      coords: poly(
        [-73.5, 12.0], [-70.0, 12.5], [-60.0, 11.0], [-60.0, 8.0],
        [-63.0, 4.0], [-67.0, 2.0], [-72.0, 2.0], [-73.5, 4.0],
        [-73.5, 8.0], [-73.5, 12.0],
      ),
    },
    updatedAt: '2025-01',
  },
];

export const ZONE_COLORS: Record<ZoneType, { fill: string; outline: string; alpha: number }> = {
  'gps-blockade': { fill: '#FF0080', outline: '#FF40A0', alpha: 0.25 },
  'war-zone':     { fill: '#FF2200', outline: '#FF5500', alpha: 0.25 },
  'sanctions':    { fill: '#FFB300', outline: '#FFD700', alpha: 0.20 },
};

export const ZONE_SEVERITY_ALPHA: Record<ZoneSeverity, number> = {
  low:      0.10,
  medium:   0.18,
  high:     0.25,
  critical: 0.35,
};
