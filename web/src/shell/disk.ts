/* Where the shared records live in this browser. A real workspace keeps them in
   memory (browsers allow only about 5 MB of storage, and drivers' data should not
   stay on a computer); the example workspace keeps them in localStorage. */
import { session } from './session';

const mem = new Map<string, string>();
const memory = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
export const disk: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = session ? memory
  : { getItem: (k) => localStorage.getItem(k), setItem: (k, v) => localStorage.setItem(k, v), removeItem: (k) => localStorage.removeItem(k) };
