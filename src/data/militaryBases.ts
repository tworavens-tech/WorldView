export type Alliance = 'NATO' | 'USA' | 'RUS' | 'CHN' | 'UK' | 'FRA' | 'OTHER';
export type BaseType = 'airbase' | 'naval' | 'army' | 'missile' | 'nuclear' | 'command' | 'logistics';

export interface MilitaryBase {
  id: string;
  name: string;
  country: string;
  alliance: Alliance;
  type: BaseType;
  lat: number;
  lon: number;
  notes?: string;
}

export const MILITARY_BASES: MilitaryBase[] = [
  // ── USA / NATO ────────────────────────────────────────────────────────────
  { id: 'us-ramstein',    name: 'Ramstein AB',              country: 'Germany',      alliance: 'NATO', type: 'airbase',   lat: 49.4368,  lon: 7.6005,   notes: 'USAF Europe HQ, Air Mobility Command' },
  { id: 'us-lakenheath',  name: 'RAF Lakenheath',           country: 'UK',           alliance: 'NATO', type: 'airbase',   lat: 52.4096,  lon: 0.5607,   notes: 'F-35A, USAF 48th Fighter Wing' },
  { id: 'us-incirlik',    name: 'Incirlik AB',              country: 'Turkey',       alliance: 'NATO', type: 'airbase',   lat: 37.0012,  lon: 35.4259,  notes: 'US nuclear weapons storage (B61)' },
  { id: 'us-rota',        name: 'Naval Station Rota',       country: 'Spain',        alliance: 'NATO', type: 'naval',     lat: 36.6406,  lon: -6.3514,  notes: 'US Navy 6th Fleet support' },
  { id: 'us-aviano',      name: 'Aviano AB',                country: 'Italy',        alliance: 'NATO', type: 'airbase',   lat: 46.0319,  lon: 12.5966,  notes: 'USAF 31st Fighter Wing, F-16' },
  { id: 'us-naples',      name: 'NSA Naples',               country: 'Italy',        alliance: 'NATO', type: 'naval',     lat: 40.8518,  lon: 14.2681,  notes: 'US Naval Support Activity' },
  { id: 'us-vicenza',     name: 'Caserma Del Din',          country: 'Italy',        alliance: 'NATO', type: 'army',      lat: 45.5452,  lon: 11.5354,  notes: 'US Army Africa HQ' },
  { id: 'us-grafenwoehr', name: 'Camp Grafenwöhr',          country: 'Germany',      alliance: 'NATO', type: 'army',      lat: 49.6982,  lon: 11.9316,  notes: 'V Corps training area' },
  { id: 'us-mons',        name: 'SHAPE Mons',               country: 'Belgium',      alliance: 'NATO', type: 'command',   lat: 50.4522,  lon: 3.9259,   notes: 'Supreme HQ Allied Powers Europe' },
  { id: 'us-mildenhall',  name: 'RAF Mildenhall',           country: 'UK',           alliance: 'NATO', type: 'airbase',   lat: 52.3619,  lon: 0.4864,   notes: 'KC-135 tankers, USAF' },
  { id: 'us-sigonella',   name: 'NAS Sigonella',            country: 'Italy',        alliance: 'NATO', type: 'naval',     lat: 37.4016,  lon: 14.9237,  notes: 'P-8 Poseidon, drone ops' },
  { id: 'us-souda',       name: 'Souda Bay',                country: 'Greece',       alliance: 'NATO', type: 'naval',     lat: 35.5315,  lon: 24.0732,  notes: 'Strategic Med chokepoint' },
  { id: 'us-deveselu',    name: 'Deveselu (AEGIS Ashore)',  country: 'Romania',      alliance: 'NATO', type: 'missile',   lat: 44.3030,  lon: 24.2930,  notes: 'SM-3 BMD interceptors' },
  { id: 'us-redzikowo',   name: 'Redzikowo AEGIS',          country: 'Poland',       alliance: 'NATO', type: 'missile',   lat: 54.4500,  lon: 17.2000,  notes: 'AEGIS Ashore, activated 2024' },
  { id: 'us-malbork',     name: 'Malbork AB',               country: 'Poland',       alliance: 'NATO', type: 'airbase',   lat: 54.0260,  lon: 19.1340,  notes: 'F-16 rotational deployment' },
  { id: 'us-bondsteel',   name: 'Camp Bondsteel',           country: 'Kosovo',       alliance: 'NATO', type: 'army',      lat: 42.3589,  lon: 21.3464,  notes: 'Largest US base in Balkans' },
  { id: 'us-mihail',      name: 'Mihail Kogalniceanu',      country: 'Romania',      alliance: 'NATO', type: 'airbase',   lat: 44.3620,  lon: 28.4882,  notes: 'NATO eastern flank hub' },
  { id: 'us-lemonnier',   name: 'Camp Lemonnier',           country: 'Djibouti',     alliance: 'USA',  type: 'airbase',   lat: 11.5483,  lon: 43.0464,  notes: 'AFRICOM, drone ops Horn of Africa' },
  { id: 'us-udeid',       name: 'Al Udeid AB',              country: 'Qatar',        alliance: 'USA',  type: 'airbase',   lat: 25.1175,  lon: 51.3148,  notes: 'CENTCOM forward HQ, B-52, tankers' },
  { id: 'us-diegogarcia', name: 'Diego Garcia',             country: 'BIOT',         alliance: 'USA',  type: 'naval',     lat: -7.3114,  lon: 72.4113,  notes: 'Strategic bomber/SSBN support' },
  { id: 'us-bahrain',     name: '5th Fleet HQ Bahrain',     country: 'Bahrain',      alliance: 'USA',  type: 'naval',     lat: 26.2172,  lon: 50.5778,  notes: 'US Naval Forces Central Command' },
  { id: 'us-arifjan',     name: 'Camp Arifjan',             country: 'Kuwait',       alliance: 'USA',  type: 'army',      lat: 29.1928,  lon: 47.9476,  notes: 'US Army Central (ARCENT)' },
  { id: 'us-ali-al-salem',name: 'Ali Al Salem AB',          country: 'Kuwait',       alliance: 'USA',  type: 'airbase',   lat: 29.3468,  lon: 47.5177,  notes: 'F-16, A-10 operations' },
  { id: 'us-eskan',       name: 'Prince Sultan AB',         country: 'Saudi Arabia', alliance: 'USA',  type: 'airbase',   lat: 24.0627,  lon: 47.5805,  notes: 'Reactivated 2019, THAAD' },
  { id: 'us-osan',        name: 'Osan AB',                  country: 'South Korea',  alliance: 'USA',  type: 'airbase',   lat: 37.0890,  lon: 127.0299, notes: 'A-10, F-16, 7th AF HQ' },
  { id: 'us-humphreys',   name: 'Camp Humphreys',           country: 'South Korea',  alliance: 'USA',  type: 'army',      lat: 36.9697,  lon: 127.0168, notes: 'Largest US overseas base' },
  { id: 'us-kadena',      name: 'Kadena AB',                country: 'Japan',        alliance: 'USA',  type: 'airbase',   lat: 26.3513,  lon: 127.7680, notes: 'F-15C/D, largest USAF base in Asia' },
  { id: 'us-yokosuka',    name: 'Yokosuka Naval Base',      country: 'Japan',        alliance: 'USA',  type: 'naval',     lat: 35.2832,  lon: 139.6694, notes: '7th Fleet HQ, USS Ronald Reagan' },
  { id: 'us-iwakuni',     name: 'MCAS Iwakuni',             country: 'Japan',        alliance: 'USA',  type: 'airbase',   lat: 34.1437,  lon: 132.2362, notes: 'F-35B, carrier air wing' },
  { id: 'us-guam',        name: 'Andersen AFB Guam',        country: 'Guam',         alliance: 'USA',  type: 'airbase',   lat: 13.5762,  lon: 144.9266, notes: 'B-52, B-2, strategic Pacific hub' },
  { id: 'us-pearlharbor', name: 'Pearl Harbor–Hickam',      country: 'USA',          alliance: 'USA',  type: 'naval',     lat: 21.3556,  lon: -157.9756,notes: 'Pacific Fleet HQ, INDOPACOM' },
  { id: 'us-bragg',       name: 'Fort Liberty (Bragg)',     country: 'USA',          alliance: 'USA',  type: 'army',      lat: 35.1417,  lon: -79.0060, notes: '82nd Airborne, JSOC' },
  { id: 'us-norfolk',     name: 'Naval Station Norfolk',    country: 'USA',          alliance: 'USA',  type: 'naval',     lat: 36.9451,  lon: -76.3089, notes: 'Largest naval base worldwide' },
  { id: 'us-diegooak',    name: 'NAS Whidbey Island',       country: 'USA',          alliance: 'USA',  type: 'naval',     lat: 48.3518,  lon: -122.6564,notes: 'EA-18G Growler EW aircraft' },
  { id: 'us-soccent',     name: 'Tampa (SOCOM/CENTCOM)',    country: 'USA',          alliance: 'USA',  type: 'command',   lat: 27.9760,  lon: -82.5102, notes: 'USSOCOM & CENTCOM HQ' },
  { id: 'us-pentagon',    name: 'Pentagon',                 country: 'USA',          alliance: 'USA',  type: 'command',   lat: 38.8719,  lon: -77.0563, notes: 'DoD HQ' },
  { id: 'us-cheyenne',    name: 'Cheyenne Mountain',        country: 'USA',          alliance: 'USA',  type: 'command',   lat: 38.7446,  lon: -104.8460,notes: 'NORAD / USNORTHCOM' },
  { id: 'us-minot',       name: 'Minot AFB',                country: 'USA',          alliance: 'USA',  type: 'nuclear',   lat: 48.4157,  lon: -101.3579,notes: 'B-52H, ICBM Minuteman III' },

  // ── RUSSIA ───────────────────────────────────────────────────────────────
  { id: 'ru-hmeimim',     name: 'Hmeimim AB',               country: 'Syria',        alliance: 'RUS',  type: 'airbase',   lat: 35.4011,  lon: 37.2360,  notes: 'Su-35, Su-57 deployments, Syria ops' },
  { id: 'ru-tartus',      name: 'Tartus Naval Base',         country: 'Syria',        alliance: 'RUS',  type: 'naval',     lat: 34.9000,  lon: 35.8833,  notes: 'Only Russian Med naval base' },
  { id: 'ru-kaliningrad', name: 'Baltic Fleet Kaliningrad',  country: 'Russia',       alliance: 'RUS',  type: 'naval',     lat: 54.7065,  lon: 20.5112,  notes: 'Iskander-M, S-400, NATO enclave' },
  { id: 'ru-sevastopol',  name: 'Sevastopol (occupied)',     country: 'Ukraine',      alliance: 'RUS',  type: 'naval',     lat: 44.6166,  lon: 33.5254,  notes: 'Black Sea Fleet HQ (contested)' },
  { id: 'ru-murmansk',    name: 'Severomorsk (N. Fleet)',    country: 'Russia',       alliance: 'RUS',  type: 'naval',     lat: 68.9585,  lon: 33.0827,  notes: 'SSBN/nuclear submarine base' },
  { id: 'ru-vladivostok', name: 'Pacific Fleet Vladivostok', country: 'Russia',       alliance: 'RUS',  type: 'naval',     lat: 43.1056,  lon: 131.8735, notes: 'Pacific Fleet HQ' },
  { id: 'ru-petropavl',   name: 'Petropavlovsk-Kamchatsky', country: 'Russia',       alliance: 'RUS',  type: 'naval',     lat: 53.0400,  lon: 158.6540, notes: 'SSBN submarine base' },
  { id: 'ru-engels',      name: 'Engels-2 AB',               country: 'Russia',       alliance: 'RUS',  type: 'airbase',   lat: 51.4563,  lon: 46.1756,  notes: 'Tu-160 Blackjack, Tu-95 Bear bombers' },
  { id: 'ru-belaya',      name: 'Belaya AB',                 country: 'Russia',       alliance: 'RUS',  type: 'airbase',   lat: 52.9177,  lon: 103.5756, notes: 'Tu-95MS strategic bombers' },
  { id: 'ru-mozdok',      name: 'Mozdok AB',                 country: 'Russia',       alliance: 'RUS',  type: 'airbase',   lat: 43.7885,  lon: 44.5952,  notes: 'Forward air base, Caucasus' },
  { id: 'ru-pskov',       name: 'Pskov (76th Guards)',       country: 'Russia',       alliance: 'RUS',  type: 'army',      lat: 57.8194,  lon: 28.3552,  notes: '76th Airborne Division (VDV)' },
  { id: 'ru-novorossiysk',name: 'Novorossiysk Naval Base',   country: 'Russia',       alliance: 'RUS',  type: 'naval',     lat: 44.7238,  lon: 37.7685,  notes: 'Black Sea Fleet relocation' },
  { id: 'ru-iskander',    name: 'Luga Missile Base',         country: 'Russia',       alliance: 'RUS',  type: 'missile',   lat: 58.7384,  lon: 29.8474,  notes: 'Iskander-M near Baltic/NATO border' },
  { id: 'ru-olenya',      name: 'Olenya AB (Kola)',          country: 'Russia',       alliance: 'RUS',  type: 'airbase',   lat: 68.1520,  lon: 33.4637,  notes: 'MiG-31 / hypersonic Kinzhal' },
  { id: 'ru-shaykovka',   name: 'Shaykovka AB',              country: 'Russia',       alliance: 'RUS',  type: 'airbase',   lat: 54.2275,  lon: 34.3428,  notes: 'Tu-22M3 Backfire bombers' },
  { id: 'ru-dzhankoi',    name: 'Dzhankoi AB (Crimea)',      country: 'Ukraine',      alliance: 'RUS',  type: 'airbase',   lat: 45.6948,  lon: 34.3868,  notes: 'Occupied Crimea logistics hub' },
  { id: 'ru-novaya-zemly',name: 'Rogachevo AB (Arctic)',     country: 'Russia',       alliance: 'RUS',  type: 'airbase',   lat: 71.6158,  lon: 52.4782,  notes: 'Arctic air defence, Novaya Zemlya' },

  // ── CHINA ────────────────────────────────────────────────────────────────
  { id: 'cn-sanya',       name: 'Yulin Naval Base Sanya',   country: 'China',        alliance: 'CHN',  type: 'naval',     lat: 18.2390,  lon: 109.5147, notes: 'SSBN/nuclear submarine, South Sea Fleet' },
  { id: 'cn-zhoushan',    name: 'Zhoushan Naval Base',      country: 'China',        alliance: 'CHN',  type: 'naval',     lat: 29.9352,  lon: 121.9680, notes: 'East Sea Fleet HQ' },
  { id: 'cn-qingdao',     name: 'Qingdao Naval Base',       country: 'China',        alliance: 'CHN',  type: 'naval',     lat: 36.0671,  lon: 120.3826, notes: 'North Sea Fleet HQ, carrier home port' },
  { id: 'cn-djibouti',    name: 'PLA Support Base Djibouti',country: 'Djibouti',     alliance: 'CHN',  type: 'logistics', lat: 11.5150,  lon: 43.0570,  notes: 'China\'s first overseas military base' },
  { id: 'cn-fiery-cross', name: 'Fiery Cross Reef',         country: 'South China Sea',alliance:'CHN', type: 'airbase',   lat: 9.5500,   lon: 114.2167, notes: 'Artificial island AB, J-11, missiles' },
  { id: 'cn-subi',        name: 'Subi Reef',                country: 'South China Sea',alliance:'CHN', type: 'airbase',   lat: 10.9167,  lon: 114.0833, notes: 'Runways, hangars, SAM' },
  { id: 'cn-mischief',    name: 'Mischief Reef',            country: 'South China Sea',alliance:'CHN', type: 'airbase',   lat: 9.9000,   lon: 115.5333, notes: 'Fortified artificial island' },
  { id: 'cn-woody',       name: 'Woody Island (Paracel)',   country: 'South China Sea',alliance:'CHN', type: 'airbase',   lat: 16.8376,  lon: 112.3374, notes: 'J-10, HQ-9 SAM, radar' },
  { id: 'cn-lhasa',       name: 'Lhasa Gonggar Airbase',   country: 'China',        alliance: 'CHN',  type: 'airbase',   lat: 29.2974,  lon: 90.9119,  notes: 'High-altitude Tibet base vs India' },
  { id: 'cn-hotan',       name: 'Hotan AB',                 country: 'China',        alliance: 'CHN',  type: 'airbase',   lat: 37.0378,  lon: 79.8647,  notes: 'Xinjiang, H-6 capable' },
  { id: 'cn-wuhan',       name: 'PLA Ground HQ Wuhan',      country: 'China',        alliance: 'CHN',  type: 'command',   lat: 30.5928,  lon: 114.3055, notes: 'Central Theater Command' },
  { id: 'cn-xian',        name: 'Xi\'an Satellite Base',   country: 'China',        alliance: 'CHN',  type: 'command',   lat: 34.3416,  lon: 108.9398, notes: 'Strategic Support Force SATCOM' },
  { id: 'cn-daiqin',      name: 'Daqing DF-41 Silo Field', country: 'China',        alliance: 'CHN',  type: 'nuclear',   lat: 46.5833,  lon: 125.1000, notes: 'DF-41 ICBM silo expansion (est.)' },
  { id: 'cn-jilantai',    name: 'Jilantai Test Range',      country: 'China',        alliance: 'CHN',  type: 'missile',   lat: 39.7000,  lon: 105.8000, notes: 'DF-5/DF-41 test launches' },

  // ── UK ───────────────────────────────────────────────────────────────────
  { id: 'uk-akrotiri',    name: 'RAF Akrotiri',             country: 'Cyprus',       alliance: 'UK',   type: 'airbase',   lat: 34.5836,  lon: 32.9862,  notes: 'Typhoon, Sentinel, Rivet Joint' },
  { id: 'uk-brize',       name: 'RAF Brize Norton',         country: 'UK',           alliance: 'UK',   type: 'airbase',   lat: 51.7500,  lon: -1.5833,  notes: 'A400M, Voyager tanker, SAS staging' },
  { id: 'uk-faslane',     name: 'HMNB Clyde (Faslane)',    country: 'UK',           alliance: 'UK',   type: 'nuclear',   lat: 56.0727,  lon: -4.8227,  notes: 'Trident SSBN home base' },
  { id: 'uk-portsmouth',  name: 'HMNB Portsmouth',          country: 'UK',           alliance: 'UK',   type: 'naval',     lat: 50.8000,  lon: -1.1100,  notes: 'QE-class carrier base' },
  { id: 'uk-falklands',   name: 'Mount Pleasant (Falklands)',country:'Falkland Islands',alliance:'UK', type: 'airbase',   lat: -51.8228, lon: -58.4472, notes: 'South Atlantic strategic garrison' },
  { id: 'uk-bahrain',     name: 'HMS Jufair Bahrain',       country: 'Bahrain',      alliance: 'UK',   type: 'naval',     lat: 26.2060,  lon: 50.5990,  notes: 'UK naval base, Gulf region' },
  { id: 'uk-bfbs-cyprus', name: 'Dhekelia SBA',             country: 'Cyprus',       alliance: 'UK',   type: 'army',      lat: 34.9867,  lon: 33.7448,  notes: 'British Forces Cyprus' },

  // ── FRANCE ───────────────────────────────────────────────────────────────
  { id: 'fr-djibouti',    name: 'Camp Lemonier (FR)',       country: 'Djibouti',     alliance: 'FRA',  type: 'army',      lat: 11.5850,  lon: 43.1400,  notes: 'French Foreign Legion 13e DBLE' },
  { id: 'fr-abu-dhabi',   name: 'Al Dhafra AB (FR)',        country: 'UAE',          alliance: 'FRA',  type: 'airbase',   lat: 24.2482,  lon: 54.5476,  notes: 'Rafale, French base in Gulf' },
  { id: 'fr-chad',        name: 'N\'Djamena (Barkhane)',   country: 'Chad',          alliance: 'FRA',  type: 'airbase',   lat: 12.1337,  lon: 15.0340,  notes: 'French Sahel ops HQ' },
  { id: 'fr-kourou',      name: 'Kourou Space Center',      country: 'French Guiana',alliance: 'FRA',  type: 'logistics', lat: 5.2369,   lon: -52.7684, notes: 'Ariane/CSG launch facility' },
  { id: 'fr-tahiti',      name: 'Papeete Naval Base',       country: 'French Polynesia',alliance:'FRA',type: 'naval',     lat: -17.5351, lon: -149.5696,notes: 'Pacific French forces' },
  { id: 'fr-ist-senegal', name: 'Dakar (Forces FRA)',       country: 'Senegal',      alliance: 'FRA',  type: 'army',      lat: 14.7278,  lon: -17.4550, notes: 'West Africa French deployment' },

  // ── OTHER NOTABLE ────────────────────────────────────────────────────────
  { id: 'nato-brunssum',  name: 'JFC Brunssum',             country: 'Netherlands',  alliance: 'NATO', type: 'command',   lat: 50.9500,  lon: 5.9833,   notes: 'NATO Joint Force Command' },
  { id: 'nato-naples',    name: 'JFC Naples',               country: 'Italy',        alliance: 'NATO', type: 'command',   lat: 40.9153,  lon: 14.2455,  notes: 'NATO Joint Force Command S' },
  { id: 'il-nevatim',     name: 'Nevatim AB',               country: 'Israel',       alliance: 'OTHER',type: 'airbase',   lat: 31.2083,  lon: 35.0126,  notes: 'IAF F-35I Adir, primary strike' },
  { id: 'il-hatzerim',    name: 'Hatzerim AB',              country: 'Israel',       alliance: 'OTHER',type: 'airbase',   lat: 31.2330,  lon: 34.6658,  notes: 'IAF F-16, training base' },
  { id: 'in-ambala',      name: 'Ambala AB',                country: 'India',        alliance: 'OTHER',type: 'airbase',   lat: 30.3686,  lon: 76.8169,  notes: 'Rafale, 17 Sqn, vs Pakistan/China' },
  { id: 'in-visakha',     name: 'INS Visakhapatnam',        country: 'India',        alliance: 'OTHER',type: 'naval',     lat: 17.7008,  lon: 83.2953,  notes: 'Eastern Naval Command, SSBN' },
  { id: 'pk-kamra',       name: 'PAC Kamra AB',             country: 'Pakistan',     alliance: 'OTHER',type: 'airbase',   lat: 33.8787,  lon: 72.4037,  notes: 'F-16, JF-17, Pakistan aerospace hub' },
  { id: 'kr-osan',        name: 'Suwon AB',                 country: 'South Korea',  alliance: 'OTHER',type: 'airbase',   lat: 37.2394,  lon: 127.0062, notes: 'ROKAF F-15K' },
  { id: 'jp-yokota',      name: 'Yokota AB',                country: 'Japan',        alliance: 'USA',  type: 'airbase',   lat: 35.7485,  lon: 139.3483, notes: 'USAF 5th AF HQ, C-130' },
  { id: 'au-pine-gap',    name: 'Pine Gap (JDFPG)',         country: 'Australia',    alliance: 'OTHER',type: 'command',   lat: -23.7989, lon: 133.7373, notes: 'NSA/CIA SIGINT — Five Eyes' },
  { id: 'au-darwin',      name: 'RAAF Darwin',              country: 'Australia',    alliance: 'OTHER',type: 'airbase',   lat: -12.4251, lon: 130.8726, notes: 'USMC rotation, F/A-18' },
  { id: 'tr-kayseri',     name: 'Erkilet AB (Kayseri)',     country: 'Turkey',       alliance: 'NATO', type: 'airbase',   lat: 38.7705,  lon: 35.4953,  notes: 'F-16, TURAF tactical hub' },
  { id: 'eg-cairo-west',  name: 'Cairo West AB',            country: 'Egypt',        alliance: 'OTHER',type: 'airbase',   lat: 30.1157,  lon: 30.9167,  notes: 'F-16 Block 52+, major Arab air force' },
  { id: 'sa-khamis',      name: 'Khamis Mushayt AB',        country: 'Saudi Arabia', alliance: 'OTHER',type: 'airbase',   lat: 18.2972,  lon: 42.8007,  notes: 'Typhoon, F-15 Saudi AF' },
  { id: 'kp-sunan',       name: 'Sunan (Pyongyang) Base',  country: 'North Korea',  alliance: 'OTHER',type: 'airbase',   lat: 39.0742,  lon: 125.6700, notes: 'KPA AF HQ, MiG-29' },
  { id: 'kp-yongbyon',    name: 'Yongbyon Nuclear',         country: 'North Korea',  alliance: 'OTHER',type: 'nuclear',   lat: 39.7840,  lon: 125.7550, notes: 'Active plutonium/HEU reactor' },
  { id: 'ir-tehran-mehr', name: 'Mehrabad AB Tehran',       country: 'Iran',         alliance: 'OTHER',type: 'airbase',   lat: 35.6892,  lon: 51.3130,  notes: 'IRIAF F-14 Tomcats' },
  { id: 'ir-bandar',      name: 'Bandar Abbas Naval Base',  country: 'Iran',         alliance: 'OTHER',type: 'naval',     lat: 27.1865,  lon: 56.2808,  notes: 'IRIN, Strait of Hormuz control' },
  { id: 'ir-natanz',      name: 'Natanz Nuclear',           country: 'Iran',         alliance: 'OTHER',type: 'nuclear',   lat: 33.7241,  lon: 51.7261,  notes: 'Underground uranium enrichment' },
  { id: 'ir-fordow',      name: 'Fordow Nuclear',           country: 'Iran',         alliance: 'OTHER',type: 'nuclear',   lat: 34.8840,  lon: 50.9770,  notes: 'Hardened mountain nuclear facility' },
];
