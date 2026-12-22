/* Fuzzy matcher + ranker for the command palette (pure, unit-tested).

   Per query token, the best of these wins (higher is better):
     exact title            1000
     title starts with      900
     a word starts with     800   ("john" → "Robert Johnson")
     substring              700   (earlier = better)
     subsequence            < 600 ("rbjhn" → "Robert Johnson"; bonuses for
                                   consecutive letters and word starts)
   Every token must match the title, keywords or subtitle. Title matches weigh
   most; recently used items get a small boost. */

export interface MatchResult { score: number; indices: number[] }

export function normalize(s: string): string {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

const isBoundary = (text: string, i: number) => i === 0 || /[\s\-_/.·,()|—→>]/.test(text[i - 1]) || (/[a-z]/.test(text[i - 1]) && /[0-9]/.test(text[i])) || (/[0-9]/.test(text[i - 1]) && /[a-z]/.test(text[i]));

/** Score one (already split) query token against a text. null = no match. */
export function fuzzyMatch(query: string, text: string): MatchResult | null {
  const q = normalize(query).trim();
  const t = normalize(text);
  if (!q) return { score: 0, indices: [] };
  if (!t) return null;
  const range = (from: number, n: number) => Array.from({ length: n }, (_, k) => from + k);
  if (t === q) return { score: 1000, indices: range(0, q.length) };
  if (t.startsWith(q)) return { score: 900 - Math.min(80, t.length - q.length), indices: range(0, q.length) };
  // word-prefix match
  for (let i = 1; i < t.length; i++) {
    if (isBoundary(t, i) && t.startsWith(q, i)) return { score: 800 - Math.min(60, i), indices: range(i, q.length) };
  }
  // acronym: every letter starts a word ("nt" → "New Task", "rj" → "Robert Johnson")
  const compact = q.replace(/\s+/g, '');
  if (compact.length >= 2) {
    const acr = subsequence(compact, t, true);
    if (acr && acr.indices.length === compact.length && acr.indices.every((i) => isBoundary(t, i))) return { score: 760 - Math.min(20, acr.indices[0]), indices: acr.indices };
  }
  const sub = t.indexOf(q);
  if (sub >= 0) return { score: 700 - Math.min(80, sub), indices: range(sub, q.length) };
  // subsequence with bonuses (try word-start-preferring first, then plain greedy)
  if (q.replace(/\s/g, '').length < 2) return null;
  const a = subsequence(q, t, true);
  const b = a ? null : subsequence(q, t, false);
  return a || b;
}

function subsequence(q: string, t: string, preferBoundary: boolean): MatchResult | null {
  const indices: number[] = [];
  let score = 0; let prev = -1;
  for (let qi = 0; qi < q.length; qi++) {
    const ch = q[qi];
    if (ch === ' ') continue;
    let at = -1;
    if (prev >= 0 && t[prev + 1] === ch) at = prev + 1; // keep a run going
    else {
      let first = -1;
      for (let k = prev + 1; k < t.length; k++) {
        if (t[k] !== ch) continue;
        if (first < 0) first = k;
        if (!preferBoundary) break;
        if (isBoundary(t, k)) { at = k; break; }
      }
      if (at < 0) at = first;
    }
    if (at < 0) return null;
    score += 10;
    if (prev >= 0 && at === prev + 1) score += 14;
    if (isBoundary(t, at)) score += 18;
    if (at === 0) score += 12;
    if (prev >= 0) score -= Math.min(12, at - prev - 1);
    indices.push(at); prev = at;
  }
  if (!indices.length) return null;
  const spread = indices[indices.length - 1] - indices[0] + 1;
  score -= Math.max(0, spread - indices.length);
  return { score: Math.max(1, Math.min(599, 300 + score)), indices };
}

export interface Searchable { id: string; title: string; subtitle?: string; keywords?: string[]; group?: string; boost?: number }
export interface Ranked<T> { item: T; score: number; indices: number[] }

/** Rank items for a query. Empty query keeps input order (boosts applied). */
export function rankItems<T extends Searchable>(query: string, items: T[], opts: { limit?: number; recentIds?: string[] } = {}): Ranked<T>[] {
  const tokens = normalize(query).split(/\s+/).filter(Boolean);
  const recent = opts.recentIds || [];
  const out: Ranked<T>[] = [];
  items.forEach((item, order) => {
    const rIdx = recent.indexOf(item.id);
    const recentBoost = rIdx >= 0 ? 60 - Math.min(50, rIdx * 6) : 0;
    if (!tokens.length) { out.push({ item, score: (item.boost || 0) + recentBoost - order * 0.001, indices: [] }); return; }
    const kw = (item.keywords || []).join(' · ');
    let total = 0; const idx = new Set<number>();
    for (const tok of tokens) {
      const mt = fuzzyMatch(tok, item.title);
      const mk = kw ? fuzzyMatch(tok, kw) : null;
      const ms = item.subtitle ? fuzzyMatch(tok, item.subtitle) : null;
      const best = Math.max(mt ? mt.score : -1, mk ? mk.score * 0.8 : -1, ms ? ms.score * 0.6 : -1);
      if (best < 0) return; // a token matched nothing → item excluded
      if (mt && mt.score >= best) mt.indices.forEach((i) => idx.add(i));
      total += best;
    }
    let score = total / tokens.length;
    // the whole query as one phrase in the title is a strong signal
    const phrase = fuzzyMatch(tokens.join(' '), item.title);
    if (tokens.length > 1 && phrase && phrase.score >= 700) score += 120;
    score += (item.boost || 0) + recentBoost;
    score -= Math.min(20, item.title.length / 10); // shorter titles win ties
    out.push({ item, score, indices: Array.from(idx).sort((a, b) => a - b) });
  });
  out.sort((a, b) => b.score - a.score);
  return opts.limit ? out.slice(0, opts.limit) : out;
}

/** Split text into [plain, highlighted] runs for rendering matched letters. */
export function highlightRuns(text: string, indices: number[]): { text: string; hit: boolean }[] {
  if (!indices.length) return [{ text, hit: false }];
  const set = new Set(indices);
  const runs: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const hit = set.has(i);
    const last = runs[runs.length - 1];
    if (last && last.hit === hit) last.text += text[i]; else runs.push({ text: text[i], hit });
  }
  return runs;
}
