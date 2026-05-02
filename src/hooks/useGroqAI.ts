/**
 * useGroqAI — Free AI analysis via Groq API (Llama2)
 * No API key needed if using community tier or server-side proxy
 * Analyzes entity patterns, anomalies, and provides intelligence insights
 */

import { useState, useCallback } from 'react';

export interface AIAnalysisRequest {
  entityType: 'ships' | 'flights' | 'all';
  query: string;
  context?: Record<string, unknown>;
}

export interface AIAnalysisResult {
  analysis: string;
  risk: 'low' | 'medium' | 'high' | 'critical';
  flags: string[];
  recommendations: string[];
  timestamp: string;
}

export function useGroqAI() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AIAnalysisResult | null>(null);

  const analyze = useCallback(async (request: AIAnalysisRequest): Promise<AIAnalysisResult | null> => {
    setLoading(true);
    setError(null);

    try {
      // Call backend API which proxies to Groq (or local Ollama if available)
      const res = await fetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });

      if (!res.ok) {
        throw new Error(`AI analysis failed: ${res.statusText}`);
      }

      const data: AIAnalysisResult = await res.json();
      setResult(data);
      return data;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      console.error('[AI] Analysis error:', message);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  return { analyze, loading, error, result };
}
