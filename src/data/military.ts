/**
 * Military aircraft ICAO 24-bit hex address ranges and squawk codes.
 * Sources: ICAO Doc 9303, ADSB Exchange community data, ACARS community lists.
 */

export interface MilitaryHexRange {
  start: number;
  end: number;
  country: string;
  countryCode: string;
  branch?: string;
}

// Convert hex string to number for range checks
export function hexToInt(hex: string): number {
  return parseInt(hex.replace(/[^0-9a-fA-F]/g, ''), 16);
}

export const MILITARY_HEX_RANGES: MilitaryHexRange[] = [
  // USA — US Military (USAF, USN, USMC, Army, USCG, special ops)
  { start: 0xAE0000, end: 0xAFFFFF, country: 'United States', countryCode: 'US', branch: 'Military' },
  // UK — Royal Air Force / Royal Navy
  { start: 0x430000, end: 0x43FFFF, country: 'United Kingdom', countryCode: 'GB', branch: 'RAF/RN' },
  { start: 0x440000, end: 0x44FFFF, country: 'United Kingdom', countryCode: 'GB', branch: 'RAF/RN' },
  // Germany — Luftwaffe / Heer Aviation / Navy
  { start: 0x3C4000, end: 0x3C43FF, country: 'Germany', countryCode: 'DE', branch: 'Luftwaffe' },
  { start: 0x3C8000, end: 0x3C8FFF, country: 'Germany', countryCode: 'DE', branch: 'Luftwaffe' },
  // France — Armée de l'Air / Marine Nationale
  { start: 0x396000, end: 0x396FFF, country: 'France', countryCode: 'FR', branch: 'AdlA' },
  { start: 0x3A8000, end: 0x3A8FFF, country: 'France', countryCode: 'FR', branch: 'AdlA' },
  // Russia — VKS / Russian Naval Aviation
  { start: 0x0A0000, end: 0x0FFFFF, country: 'Russia', countryCode: 'RU', branch: 'VKS' },
  // China — PLA Air Force / PLA Naval Aviation
  { start: 0x780000, end: 0x7BFFFF, country: 'China', countryCode: 'CN', branch: 'PLAAF' },
  // Australia — RAAF
  { start: 0x7C0000, end: 0x7C3FFF, country: 'Australia', countryCode: 'AU', branch: 'RAAF' },
  // Canada — RCAF
  { start: 0xC00000, end: 0xC3FFFF, country: 'Canada', countryCode: 'CA', branch: 'RCAF' },
  // Italy — Aeronautica Militare
  { start: 0x300000, end: 0x31FFFF, country: 'Italy', countryCode: 'IT', branch: 'AMI' },
  // Israel — Israeli Air Force (IAF)
  { start: 0x468000, end: 0x46FFFF, country: 'Israel', countryCode: 'IL', branch: 'IAF' },
  // Saudi Arabia — Royal Saudi Air Force
  { start: 0x710000, end: 0x717FFF, country: 'Saudi Arabia', countryCode: 'SA', branch: 'RSAF' },
  // UAE — UAE Air Force
  { start: 0x896000, end: 0x8963FF, country: 'UAE', countryCode: 'AE', branch: 'UAEAF' },
  // India — Indian Air Force
  { start: 0x800000, end: 0x83FFFF, country: 'India', countryCode: 'IN', branch: 'IAF' },
  // Japan — Japan Air Self-Defense Force / JMSDF
  { start: 0x840000, end: 0x87FFFF, country: 'Japan', countryCode: 'JP', branch: 'JASDF' },
  // South Korea — ROKAF
  { start: 0x718000, end: 0x71FFFF, country: 'South Korea', countryCode: 'KR', branch: 'ROKAF' },
  // Turkey — Turkish Air Force
  { start: 0x4B8000, end: 0x4BFFFF, country: 'Turkey', countryCode: 'TR', branch: 'TuAF' },
  // Poland — Polish Air Force
  { start: 0x488000, end: 0x48FFFF, country: 'Poland', countryCode: 'PL', branch: 'PAF' },
  // Netherlands — Royal Netherlands Air Force
  { start: 0x480000, end: 0x487FFF, country: 'Netherlands', countryCode: 'NL', branch: 'RNLAF' },
  // Spain — Ejército del Aire
  { start: 0x340000, end: 0x34FFFF, country: 'Spain', countryCode: 'ES', branch: 'EdA' },
  // Sweden — Swedish Air Force
  { start: 0x4A0000, end: 0x4AFFFF, country: 'Sweden', countryCode: 'SE', branch: 'SwAF' },
  // Norway — Royal Norwegian Air Force
  { start: 0x470000, end: 0x477FFF, country: 'Norway', countryCode: 'NO', branch: 'RNoAF' },
  // Iran — IRIAF / IRGC Aviation
  { start: 0x730000, end: 0x737FFF, country: 'Iran', countryCode: 'IR', branch: 'IRIAF' },
  // Pakistan — Pakistan Air Force
  { start: 0x760000, end: 0x76FFFF, country: 'Pakistan', countryCode: 'PK', branch: 'PAF' },
];

// Military squawk codes (Mode A codes commonly used by military aircraft)
export const MILITARY_SQUAWKS = new Set([
  '7777', // Military interception / air defense
  '7400', // Link lost (often military UAS/drone)
  '7500', // Hijack (also relevant)
  '0000', // Often military/government test
]);

// Known military operator strings (in callsigns or aircraft data)
export const MILITARY_OPERATOR_PATTERNS = [
  /^(USAF|USMC|USN|USCG|ARMY)\d/i,
  /^RCH\d/i,          // US Air Mobility Command
  /^(CNV|VV)\d/i,     // US Navy
  /^DUKE\d/i,         // US Air Force
  /^HOMER\d/i,        // NATO AWACS
  /^NATO\d/i,
  /^SPAR\d/i,         // US Air Force Special Airlift
  /^VENUS\d/i,        // USAF tankers
  /^COBRA\d/i,
  /^VIPER\d/i,
  /^PHANTOM\d/i,
  /^REACH\d/i,        // USAF AMC
  /^TOPGUN\d/i,
  /^KNIGHT\d/i,
  /^SWIFT\d/i,
  /^JOLLY\d/i,        // Combat search & rescue
  /^PEDRO\d/i,        // USAF CSAR
];

/**
 * Returns true if the ICAO24 hex address falls within a known military range.
 */
export function isMilitaryHex(icao24: string): MilitaryHexRange | null {
  if (!icao24 || icao24.length < 4) return null;
  const code = hexToInt(icao24);
  if (isNaN(code)) return null;
  return MILITARY_HEX_RANGES.find((r) => code >= r.start && code <= r.end) ?? null;
}

/**
 * Returns true if callsign matches a known military pattern.
 */
export function isMilitaryCallsign(callsign: string): boolean {
  if (!callsign) return false;
  return MILITARY_OPERATOR_PATTERNS.some((pat) => pat.test(callsign));
}

/**
 * Returns true if squawk indicates military.
 */
export function isMilitarySquawk(squawk: string): boolean {
  return MILITARY_SQUAWKS.has(squawk);
}
