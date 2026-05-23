import { useState, useEffect } from 'react';

export interface GPSBlockadeZone {
  id: string;
  name: string;
  region: string;
  coordinates: [number, number][];
  type: 'jamming' | 'spoofing' | 'conflict';
  severity: 'low' | 'medium' | 'high';
  lastReported: string;
  source: string;
}

export const useGPSBlockades = () => {
  const [blockadeZones, setBlockadeZones] = useState<GPSBlockadeZone[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchGPSBlockades = async () => {
      try {
        const response = await fetch('/api/gps-blockades');
        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }
        const data = await response.json();
        setBlockadeZones(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to fetch GPS blockade data');
        console.error('GPS Blockades fetch error:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchGPSBlockades();

    // Refresh every 5 minutes
    const interval = setInterval(fetchGPSBlockades, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  return { blockadeZones, loading, error };
};