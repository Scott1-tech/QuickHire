/* Client for POST /api/insights/ask. Only called when a QuickHire backend is
   actually serving the app (same evidence the phone uses), so the static preview
   never fires failing requests; any error falls back to the local engine. */
import { backendLikely } from '../phone/api';

export interface AskResult { answer: string; model?: string }

function token(): string {
  try { return (window as any).__QH_ADMIN_TOKEN || localStorage.getItem('qh_admin_token') || ''; } catch { return ''; }
}

export async function askBackend(question: string, metrics: unknown, timeoutMs = 25_000): Promise<AskResult | null> {
  if (typeof window === 'undefined' || !backendLikely()) return null;
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  try {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    const t = token(); if (t) h['X-Admin-Token'] = t;
    const r = await fetch('/api/insights/ask', { method: 'POST', headers: h, body: JSON.stringify({ question, metrics }), signal: ctl?.signal });
    if (!r.ok) return null;
    const j = await r.json();
    return j && typeof j.answer === 'string' && j.answer.trim() ? { answer: j.answer.trim(), model: j.model } : null;
  } catch { return null; } finally { if (timer) clearTimeout(timer); }
}
