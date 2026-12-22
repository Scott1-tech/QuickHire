/* Three-way merge for records two teammates changed at once. Fields only one
   side touched keep that side's value; when both changed the same field, the
   edit being applied now (`mine`) wins. Lists of records merge by id. */
export function same(a: any, b: any): boolean {
  if (a === b) return true;
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return a == null && b == null;
  const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => same(a[k], b[k]));
}
const hasIds = (v: any) => Array.isArray(v) && v.every((x) => x && typeof x === 'object' && x.id != null);

export function merge3(base: any, mine: any, theirs: any): any {
  if (same(mine, base)) return theirs;
  if (same(theirs, base) || same(mine, theirs)) return mine;
  if (hasIds(mine) && hasIds(theirs) && (base == null || hasIds(base))) {
    const B = new Map((base || []).map((x: any) => [x.id, x])), T = new Map(theirs.map((x: any) => [x.id, x])), M = new Map(mine.map((x: any) => [x.id, x]));
    const kept = theirs.filter((x: any) => M.has(x.id) || !B.has(x.id) || !same(x, B.get(x.id))).map((x: any) => (M.has(x.id) ? merge3(B.get(x.id), M.get(x.id), x) : x));
    // mine that they do not have: new ones keep their end of the list; ones they deleted stay deleted unless I edited them
    const extra = mine.filter((x: any) => !T.has(x.id) && (!B.has(x.id) || !same(x, B.get(x.id))));
    const firstShared = mine.findIndex((x: any) => T.has(x.id));
    const front = extra.filter((x: any) => firstShared < 0 || mine.indexOf(x) < firstShared);
    return [...front, ...kept, ...extra.filter((x: any) => !front.includes(x))];
  }
  if (mine && theirs && typeof mine === 'object' && typeof theirs === 'object' && !Array.isArray(mine) && !Array.isArray(theirs)) {
    const out: any = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const v = merge3(base?.[k], mine[k], theirs[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return mine;
}
