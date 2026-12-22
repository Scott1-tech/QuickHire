/* Ask Anna — question box with a deterministic local answer (text + chart or
   record list + the evidence behind it). When a QuickHire backend is serving
   the app, the same question and a compact metrics summary also go to
   /api/insights/ask and Claude's wording replaces the text; any failure keeps
   the local answer. */
import React from 'react';
import { Hover } from '../lib/dc';
import { answer, compactSummary, SUGGESTED, type Answer, type AnswerCtx } from './answer';
import { askBackend } from './api';
import { PairedBars, fmtChart } from './charts';
import { SEVERITY_META } from './config';
import type { RecordRef } from './types';
import { card, ExampleChip, RecordChip, T, Icon } from './ui';

export default function AskAnna({ ctx, onOpenRecord, narrow }: { ctx: AnswerCtx; onOpenRecord: (r: RecordRef) => void; narrow: boolean }) {
  const [q, setQ] = React.useState('');
  const [res, setRes] = React.useState<{ question: string; a: Answer; ai?: { text: string; model?: string } | null; loading: boolean } | null>(null);
  const seq = React.useRef(0);
  const ask = (question: string) => {
    const text = question.trim(); if (!text) return;
    const a = answer(text, ctx);
    const id = ++seq.current;
    setRes({ question: text, a, ai: null, loading: true });
    setQ('');
    askBackend(text, compactSummary(ctx)).then((r) => { if (seq.current === id) setRes((cur) => (cur ? { ...cur, ai: r ? { text: r.answer, model: r.model } : null, loading: false } : cur)); });
  };
  return <section style={{ ...card, padding: narrow ? 14 : 18 }} aria-label="Ask Anna">
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
      <span style={{ width: 30, height: 30, borderRadius: 9, background: 'linear-gradient(135deg,#007AFF,#5AC8FA)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}><Icon name="sparkles" size={16} /></span>
      <div style={{ minWidth: 0 }}><div style={{ fontSize: 15, fontWeight: 700 }}>Ask Anna</div><div style={{ fontSize: 12, color: T.muted }}>Answers come from your numbers, with the evidence shown.</div></div>
    </div>
    <form onSubmit={(e) => { e.preventDefault(); ask(q); }} style={{ display: 'flex', gap: 8 }}>
      <input data-testid="ask-input" aria-label="Ask a question about your recruiting numbers" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Why did hires drop this month?" style={{ flex: 1, minWidth: 0, height: 40, borderRadius: 10, border: '1px solid rgba(0,0,0,0.12)', padding: '0 12px', fontSize: 14, fontFamily: 'inherit', outline: 'none', background: '#fff' }} />
      <Hover as="button" type="submit" data-testid="ask-submit" disabled={!q.trim()} style={{ height: 40, padding: narrow ? '0 12px' : '0 16px', borderRadius: 10, border: 'none', background: '#007AFF', color: '#fff', fontSize: 13.5, fontWeight: 650, cursor: q.trim() ? 'pointer' : 'default', opacity: q.trim() ? 1 : 0.55, display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: 'inherit', flex: 'none' }} hover={q.trim() ? { background: '#0066D6' } : {}}><Icon name="send" size={14} />{!narrow && 'Ask'}</Hover>
    </form>
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
      {(res?.a.suggestions?.length ? res.a.suggestions : SUGGESTED).slice(0, narrow ? 3 : 4).map((s) => <Hover key={s} as="button" type="button" data-testid="ask-suggestion" onClick={() => ask(s)} style={{ height: 28, padding: '0 10px', borderRadius: 999, border: '1px solid rgba(0,0,0,0.1)', background: '#fff', color: T.muted, fontSize: 12, fontWeight: 550, cursor: 'pointer', fontFamily: 'inherit', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} hover={{ background: 'rgba(0,122,255,0.06)', color: '#0066CC', borderColor: 'rgba(0,122,255,0.3)' }}>{s}</Hover>)}
    </div>
    {res && <div data-testid="ask-answer" data-intent={res.a.intent} style={{ marginTop: 16, paddingTop: 16, borderTop: `1px solid ${T.hair}` }}>
      <div style={{ fontSize: 12, color: T.faint, marginBottom: 4 }}>“{res.question}”</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>{res.a.title}</div>
        {res.a.example && <ExampleChip />}
      </div>
      <p style={{ margin: '8px 0 0', fontSize: 13.5, lineHeight: 1.6, color: T.text, whiteSpace: 'pre-wrap' }}>{res.ai?.text || res.a.text}</p>
      <div style={{ fontSize: 11.5, color: T.faint, marginTop: 6 }}>{res.loading ? 'Checking with the QuickHire AI service…' : res.ai ? `Worded by ${res.ai.model || 'Claude'} via QuickHire · numbers and chart computed locally` : 'Local analysis of your workspace data'}</div>
      {res.a.chart && <div style={{ marginTop: 14 }}>
        <div style={{ fontSize: 12.5, fontWeight: 650, marginBottom: 6 }}>{res.a.chart.title}</div>
        <PairedBars rows={res.a.chart.rows} fmt={res.a.chart.fmt} legend={res.a.chart.legend || null} labelWidth={narrow ? 92 : 150} />
      </div>}
      {!!res.a.items?.length && <ul style={{ margin: '12px 0 0', padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {res.a.items.map((it, k) => <li key={k} style={{ display: 'flex', gap: 8, fontSize: 12.5, lineHeight: 1.45 }}>
          {it.severity ? <Icon name={SEVERITY_META[it.severity as keyof typeof SEVERITY_META]?.icon || 'alert'} size={13} style={{ color: SEVERITY_META[it.severity as keyof typeof SEVERITY_META]?.color, marginTop: 2 }} /> : <span style={{ width: 4, height: 4, borderRadius: 9, background: '#C7C7CC', marginTop: 8, flex: 'none' }} />}
          <span><span style={{ fontWeight: 600 }}>{it.label}</span>{it.detail && <span style={{ color: T.muted }}> — {it.detail}</span>}</span>
        </li>)}
      </ul>}
      {!!res.a.records?.length && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 12 }} data-testid="ask-records">{res.a.records.slice(0, 10).map((r) => <RecordChip key={r.kind + r.id} r={r} onOpen={onOpenRecord} />)}</div>}
      {!!res.a.evidence.length && <details style={{ marginTop: 12 }}>
        <summary style={{ fontSize: 12, color: '#0066CC', fontWeight: 600, cursor: 'pointer' }}>How this was calculated</summary>
        <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 12, color: T.muted, lineHeight: 1.55 }}>{res.a.evidence.map((e, k) => <li key={k}>{e}</li>)}</ul>
      </details>}
    </div>}
  </section>;
}
export { fmtChart };
