/* ⌘K command palette — one place to do anything: jump to a page, find any
   driver/lead/carrier/task/envelope/document, or run an action ("New task",
   "Call Robert Johnson", "Move Sarah Chen to Offer…", "Simulate incoming call",
   "Settings → RingCentral"). Fuzzy-ranked, grouped, fully keyboard driven:
   ↑/↓ move, ↵ run (or open a sub-list), Esc / ⌫ on empty go back or close. */
import React from 'react';
import { T } from '../tasks/lib';
import { Icon } from '../esign/ui';
import { rankItems, highlightRuns } from './fuzzy';
import { buildCommands, remember, Cmd, GROUP_ORDER } from './commands';
import { recentItems, recentIds } from './recent';
import { useOlderSearch, useRemoteSearch } from './workset';
import { useEscape } from './useEscape';
import { modLabel } from './shortcuts';

const PER_GROUP = 6;
const MAX_ROWS = 60;

function Highlight({ text, indices }: { text: string; indices: number[] }) {
  return <>{highlightRuns(text, indices).map((r, i) => r.hit ? <mark key={i} style={{ background: 'transparent', color: '#007AFF', fontWeight: 700 }}>{r.text}</mark> : <React.Fragment key={i}>{r.text}</React.Fragment>)}</>;
}

type Row = { cmd: Cmd; indices: number[] };

export function CommandPalette({ onClose, initialQuery = '' }: { onClose: () => void; initialQuery?: string }) {
  const [query, setQuery] = React.useState(initialQuery);
  const [stack, setStack] = React.useState<{ title: string; items: Cmd[] }[]>([]);
  const [active, setActive] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const top = stack[stack.length - 1];

  const back = () => { setStack((s) => s.slice(0, -1)); setQuery(''); setActive(0); };
  useEscape(() => (top ? back() : onClose()));
  React.useEffect(() => { inputRef.current?.focus(); }, [stack.length]);

  const remote = useRemoteSearch(query); const oldTasks = useOlderSearch('tasks.items', query); const oldDocs = useOlderSearch('esign.envelopes', query);
  // all commands (rebuilt as the query changes so "move …" combos expand lazily)
  const all = React.useMemo(() => {
    const seen = new Set<string>();
    return buildCommands(query).filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
  }, [query.trim().toLowerCase().startsWith('mov') ? query : '', remote.v, oldTasks.v, oldDocs.v]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows: { group: string; rows: Row[] }[] = React.useMemo(() => {
    if (top) {
      const ranked = rankItems(query, top.items);
      return [{ group: top.title, rows: ranked.map((r) => ({ cmd: r.item, indices: r.indices })) }];
    }
    if (!query.trim()) {
      const byId = new Map(all.map((c) => [c.id, c]));
      const recent = recentItems().map((r) => byId.get(r.id)).filter(Boolean).slice(0, 5) as Cmd[];
      const recentSet = new Set(recent.map((c) => c.id));
      const actions = all.filter((c) => c.group === 'Actions' && c.id.startsWith('act:') && !recentSet.has(c.id)).slice(0, 7);
      const pages = all.filter((c) => c.group === 'Pages' && !recentSet.has(c.id));
      return [
        { group: 'Recent', rows: recent.map((cmd) => ({ cmd, indices: [] })) },
        { group: 'Actions', rows: actions.map((cmd) => ({ cmd, indices: [] })) },
        { group: 'Pages', rows: pages.map((cmd) => ({ cmd, indices: [] })) },
      ].filter((g) => g.rows.length);
    }
    const ranked = rankItems(query, all, { recentIds: recentIds() }).filter((r) => r.score > 0);
    const groups = new Map<string, Row[]>();
    const moveMode = /^mov/i.test(query.trim());
    for (const r of ranked) {
      const g = r.item.group;
      const list = groups.get(g) || [];
      if (list.length >= (moveMode && g === 'Move' ? 12 : PER_GROUP)) continue;
      list.push({ cmd: r.item, indices: r.indices });
      groups.set(g, list);
    }
    // groups appear in order of their best match (ties → canonical order)
    const order = Array.from(groups.keys()).sort((a, b) => {
      const ia = ranked.findIndex((r) => r.item.group === a); const ib = ranked.findIndex((r) => r.item.group === b);
      return ia - ib || GROUP_ORDER.indexOf(a as any) - GROUP_ORDER.indexOf(b as any);
    });
    let budget = MAX_ROWS;
    return order.map((g) => { const rs = (groups.get(g) || []).slice(0, Math.max(0, budget)); budget -= rs.length; return { group: g, rows: rs }; }).filter((g) => g.rows.length);
  }, [all, query, top]);

  const flat = rows.flatMap((g) => g.rows);
  React.useEffect(() => { setActive(0); }, [query, stack.length]);
  React.useEffect(() => {
    const el = listRef.current?.querySelector(`[data-index="${active}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const run = (cmd: Cmd) => {
    if (cmd.children) { const items = cmd.children(); setStack((s) => [...s, { title: cmd.title.replace(/…$/, ''), items }]); setQuery(''); return; }
    remember(cmd);
    onClose();
    cmd.run?.();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (flat.length ? (i + 1) % flat.length : 0)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (flat.length ? (i - 1 + flat.length) % flat.length : 0)); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(Math.max(0, flat.length - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); const r = flat[active]; if (r) run(r.cmd); }
    else if (e.key === 'Escape') { e.preventDefault(); if (top) back(); else onClose(); }
    else if (e.key === 'Backspace' && !query && top) { e.preventDefault(); back(); }
  };

  let idx = -1;
  const activeId = flat[active] ? `qh-cmd-${active}` : undefined;
  return <div data-palette style={{ position: 'fixed', inset: 0, zIndex: 200, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: 'min(14vh, 120px) 12px 12px', animation: 'qhFade .14s ease' }}>
    <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(17,24,39,0.30)', backdropFilter: 'blur(3px)' }} />
    <div role="dialog" aria-modal="true" aria-label="Command palette" style={{ position: 'relative', width: 640, maxWidth: '100%', maxHeight: 'min(560px, calc(100vh - 24px - min(14vh, 120px)))', display: 'flex', flexDirection: 'column', background: '#fff', border: '1px solid rgba(0,0,0,0.08)', borderRadius: 16, boxShadow: '0 30px 80px rgba(0,0,0,0.3)', overflow: 'hidden', animation: 'qhScaleIn .14s ease' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '13px 16px', borderBottom: `1px solid ${T.hair}` }}>
        <Icon name="search" size={18} style={{ color: T.faint }} />
        {top && <button onClick={back} title="Back" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: 26, padding: '0 9px', borderRadius: 7, border: 'none', background: 'rgba(0,122,255,0.10)', color: '#0066CC', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', maxWidth: 220, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontFamily: 'inherit', flex: 'none' }}><Icon name="chevronLeft" size={13} />{top.title}</button>}
        <input ref={inputRef} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKeyDown}
          placeholder={top ? 'Choose a stage…' : 'Search or type a command — try “call”, “new task”, a driver’s name…'}
          role="combobox" aria-expanded="true" aria-controls="qh-cmd-list" aria-activedescendant={activeId} aria-autocomplete="list" aria-label="Command palette search"
          style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', fontSize: 15.5, fontFamily: 'inherit', color: T.text, background: 'transparent' }} />
        <kbd style={{ flex: 'none', fontSize: 11, fontWeight: 600, color: T.faint, background: '#F2F2F7', border: `1px solid ${T.hair}`, borderRadius: 6, padding: '2px 7px', fontFamily: 'inherit' }}>Esc</kbd>
      </div>
      <div ref={listRef} id="qh-cmd-list" role="listbox" aria-label="Results" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 8 }}>
        {flat.length === 0 && <div style={{ padding: '28px 16px', textAlign: 'center', color: T.faint, fontSize: 13.5 }}>
          <div style={{ fontWeight: 600, color: T.muted, marginBottom: 4 }}>No matches for “{query}”</div>
          Try a name, phone number, carrier, task or an action like “new lead”.
        </div>}
        {rows.map((g) => <div key={g.group} role="group" aria-label={g.group} style={{ marginBottom: 4 }}>
          <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: T.faint, padding: '8px 10px 4px' }}>{g.group}</div>
          {g.rows.map((r) => { idx += 1; const i = idx; const on = i === active; return (
            <div key={r.cmd.id} id={`qh-cmd-${i}`} role="option" aria-selected={on} data-index={i} data-cmd={r.cmd.id}
              onMouseMove={() => { if (!on) setActive(i); }} onClick={() => run(r.cmd)}
              style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '8px 10px', borderRadius: 10, cursor: 'pointer', background: on ? 'rgba(0,122,255,0.09)' : 'transparent' }}>
              <span style={{ width: 30, height: 30, flex: 'none', borderRadius: 8, background: on ? '#fff' : '#F2F2F7', color: on ? '#007AFF' : T.muted, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: on ? '0 1px 2px rgba(0,0,0,0.08)' : 'none' }}><Icon name={r.cmd.icon} size={15} /></span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: T.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}><Highlight text={r.cmd.title} indices={r.indices} /></div>
                {r.cmd.subtitle && <div style={{ fontSize: 11.5, color: T.faint, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.cmd.subtitle}</div>}
              </div>
              {r.cmd.hint && <span style={{ flex: 'none', fontSize: 11, fontWeight: 600, color: T.faint, background: on ? '#fff' : 'transparent', border: `1px solid ${T.hair}`, borderRadius: 6, padding: '1px 6px', whiteSpace: 'nowrap' }}>{r.cmd.hint}</span>}
              {r.cmd.children && <Icon name="chevronRight" size={14} style={{ color: '#C7C7CC', flex: 'none' }} />}
            </div>); })}
        </div>)}
      </div>
      <div style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', padding: '9px 16px', borderTop: `1px solid ${T.hair}`, background: '#FCFCFD', fontSize: 11.5, color: T.faint }}>
        <span><b style={{ color: T.muted }}>↑↓</b> navigate</span><span><b style={{ color: T.muted }}>↵</b> open</span><span><b style={{ color: T.muted }}>esc</b> {top ? 'back' : 'close'}</span>
        <span style={{ marginLeft: 'auto' }}><b style={{ color: T.muted }}>{modLabel()} K</b> anywhere · <b style={{ color: T.muted }}>?</b> shortcuts</span>
      </div>
    </div>
  </div>;
}

export default CommandPalette;
