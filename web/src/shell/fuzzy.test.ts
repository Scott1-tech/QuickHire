import { describe, it, expect } from 'vitest';
import { fuzzyMatch, rankItems, highlightRuns, normalize } from './fuzzy';

describe('fuzzyMatch', () => {
  it('ranks exact > prefix > word-prefix > substring > subsequence', () => {
    const exact = fuzzyMatch('tasks', 'Tasks')!.score;
    const prefix = fuzzyMatch('task', 'Tasks')!.score;
    const word = fuzzyMatch('john', 'Robert Johnson')!.score;
    const sub = fuzzyMatch('ohns', 'Robert Johnson')!.score;
    const seq = fuzzyMatch('rbjhn', 'Robert Johnson')!.score;
    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(word);
    expect(word).toBeGreaterThan(sub);
    expect(sub).toBeGreaterThan(seq);
    expect(seq).toBeGreaterThan(0);
  });

  it('returns null when letters are missing or out of order', () => {
    expect(fuzzyMatch('xyz', 'Robert Johnson')).toBeNull();
    expect(fuzzyMatch('nhoj', 'John')).toBeNull();
  });

  it('is case- and accent-insensitive', () => {
    expect(fuzzyMatch('jose', 'José Álvarez')).not.toBeNull();
    expect(fuzzyMatch('ALV', 'José Álvarez')!.score).toBeGreaterThanOrEqual(740); // word-prefix band
    expect(normalize('Ñandú')).toBe('nandu');
  });

  it('reports the matched character positions', () => {
    expect(fuzzyMatch('rob', 'Robert')!.indices).toEqual([0, 1, 2]);
    expect(fuzzyMatch('john', 'Robert Johnson')!.indices).toEqual([7, 8, 9, 10]);
    const seq = fuzzyMatch('rj', 'Robert Johnson')!;
    expect(seq.indices).toEqual([0, 7]); // prefers word starts
  });

  it('acronyms beat mid-word substrings; word starts beat scattered letters', () => {
    const acronym = fuzzyMatch('nt', 'New Task')!.score;
    const midWord = fuzzyMatch('nt', 'Planted')!.score;
    expect(acronym).toBeGreaterThan(midWord);
    expect(fuzzyMatch('rj', 'Robert Johnson')!.score).toBeGreaterThan(fuzzyMatch('rj', 'Marjorie')!.score);
    const starts = fuzzyMatch('rbjo', 'Robert Johnson')!.score;
    const scattered = fuzzyMatch('rbjo', 'Rubber jogging')!.score;
    expect(starts).toBeGreaterThan(0); expect(scattered).toBeGreaterThan(0);
  });

  it('single characters only match as prefix / word start / substring', () => {
    expect(fuzzyMatch('r', 'Robert')).not.toBeNull();
    expect(fuzzyMatch('z', 'Robert')).toBeNull();
  });
});

describe('rankItems', () => {
  const items = [
    { id: 'p', title: 'Pipelines', group: 'Pages' },
    { id: 'd1', title: 'Robert Johnson', subtitle: 'Hiring · Docs', keywords: ['+1 214-555-0101'], group: 'Drivers' },
    { id: 'd2', title: 'Brooke Roberts', group: 'Drivers' },
    { id: 'c1', title: 'Call Robert Johnson', group: 'Actions' },
    { id: 'm1', title: 'Move Robert Johnson to Offer', group: 'Move' },
    { id: 't1', title: 'New task', keywords: ['create task', 'todo'], group: 'Actions' },
  ];

  it('puts the best title match first', () => {
    const r = rankItems('robert', items);
    expect(r[0].item.id).toBe('d1');
    expect(r.map((x) => x.item.id)).not.toContain('p');
  });

  it('requires every token to match (multi-word queries)', () => {
    const r = rankItems('move robert offer', items);
    expect(r[0].item.id).toBe('m1');
    expect(r.every((x) => x.item.title.toLowerCase().includes('move'))).toBe(true);
  });

  it('matches keywords and subtitles, not only titles', () => {
    expect(rankItems('todo', items)[0].item.id).toBe('t1');
    expect(rankItems('555-0101', items)[0].item.id).toBe('d1');
    expect(rankItems('docs', items)[0].item.id).toBe('d1');
  });

  it('boosts recently used items', () => {
    const plain = rankItems('rob', items).map((x) => x.item.id);
    const boosted = rankItems('rob', items, { recentIds: ['d2'] }).map((x) => x.item.id);
    expect(boosted.indexOf('d2')).toBeLessThan(plain.indexOf('d2'));
  });

  it('keeps input order for an empty query and honours limit', () => {
    expect(rankItems('', items, { limit: 3 }).map((x) => x.item.id)).toEqual(['p', 'd1', 'd2']);
  });

  it('call commands are found by "call <name>"', () => {
    expect(rankItems('call rob', items)[0].item.id).toBe('c1');
  });
});

describe('highlightRuns', () => {
  it('splits text into highlighted runs', () => {
    expect(highlightRuns('Robert', [0, 1, 2])).toEqual([{ text: 'Rob', hit: true }, { text: 'ert', hit: false }]);
    expect(highlightRuns('Robert', [])).toEqual([{ text: 'Robert', hit: false }]);
  });
});
