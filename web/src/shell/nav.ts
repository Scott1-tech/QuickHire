/* App navigation bridge for shell surfaces mounted outside the page tree
   (command palette, My day, Get started checklist, help). QuickHire registers
   the real navigator once; callers use `appNav()`. */

export interface AppNav {
  go: (page: string) => void;
  openDriver: (id: string) => void;
  openLead: (id: string) => void;
  openSettings: (section: string) => void;
  openPalette: () => void;
  openHelp: () => void;
  /** Page keys present in the sidebar (Insights only when that page exists). */
  pages: () => { key: string; label: string }[];
  currentPage: () => string;
}

const noop = () => {};
let nav: AppNav = {
  go: noop, openDriver: noop, openLead: noop, openSettings: noop, openPalette: noop, openHelp: noop,
  pages: () => [], currentPage: () => 'dashboard',
};

export function setAppNav(n: AppNav) { nav = n; }
/** Always the current navigator, even for components that rendered before it was registered. */
const live = new Proxy({} as typeof nav, { get: (_t, k) => (nav as any)[k] });
export const appNav = () => live;
