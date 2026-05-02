/**
 * useEntitySearch — Global entity search & filtering across all data sources
 * Supports ships, flights, CCTV, earthquakes, satellites
 */

import { useState, useMemo } from 'react';

export interface Entity {
  id: string;
  type: 'ship' | 'flight' | 'camera' | 'earthquake' | 'satellite';
  name: string;
  latitude: number;
  longitude: number;
  heading?: number;
  speed?: number;
  status?: string;
  country?: string;
  source?: string;
  [key: string]: unknown;
}

export interface SearchFilter {
  query: string;
  type?: Entity['type'];
  country?: string;
  speedMin?: number;
  speedMax?: number;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
}

export function useEntitySearch(entities: Entity[]) {
  const [filter, setFilter] = useState<SearchFilter>({ query: '' });

  const results = useMemo(() => {
    if (!filter.query && !filter.type && !filter.country) {
      return entities;
    }

    return entities.filter((entity) => {
      // Text search
      if (filter.query) {
        const q = filter.query.toLowerCase();
        const match =
          entity.name.toLowerCase().includes(q) ||
          entity.id.toLowerCase().includes(q) ||
          (typeof entity.source === 'string' && entity.source.toLowerCase().includes(q)) ||
          (typeof entity.country === 'string' && entity.country.toLowerCase().includes(q));
        if (!match) return false;
      }

      // Type filter
      if (filter.type && entity.type !== filter.type) return false;

      // Country filter
      if (filter.country && entity.country !== filter.country) return false;

      // Speed range
      if (filter.speedMin !== undefined && (entity.speed ?? 0) < filter.speedMin) return false;
      if (filter.speedMax !== undefined && (entity.speed ?? 0) > filter.speedMax) return false;

      // Geo radius
      if (filter.latitude !== undefined && filter.longitude !== undefined && filter.radiusKm !== undefined) {
        const dist = haversine(entity.latitude, entity.longitude, filter.latitude, filter.longitude);
        if (dist > filter.radiusKm) return false;
      }

      return true;
    });
  }, [entities, filter]);

  return { results, filter, setFilter };
}

/** Haversine distance in km */
function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Earth radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}
