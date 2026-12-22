/* Deep-link intents: "go to a page and open X there" without prop-threading.
   The palette, onboarding checklist and My day call `requestIntent('newTask')`
   right after navigating; the page that owns the action calls
   `useIntent('newTask', open)`. If the page is already mounted the handler runs
   now, otherwise the request waits (briefly) for the page to mount. */
import React from 'react';

export type IntentName = 'newTask' | 'newLead' | 'sendEnvelope' | 'invite' | 'create' | 'openTask' | 'openEnvelope' | 'prepareEnvelope' | 'openPipe' | 'openIssue';
type Handler = (payload?: any) => void;

const PENDING_TTL = 5000;
const pending = new Map<string, { payload: any; at: number }>();
const handlers = new Map<string, Set<{ current: Handler }>>();

export function requestIntent(name: IntentName, payload?: any) {
  const hs = handlers.get(name);
  if (hs && hs.size) { hs.forEach((h) => h.current(payload)); return true; }
  pending.set(name, { payload, at: Date.now() });
  return false;
}

/** True when some mounted page currently handles this intent. */
export const hasIntentHandler = (name: IntentName) => !!handlers.get(name)?.size;

export function useIntent(name: IntentName, handler: Handler) {
  const ref = React.useRef(handler);
  ref.current = handler;
  React.useEffect(() => {
    const box = { current: (p: any) => ref.current(p) };
    let set = handlers.get(name); if (!set) { set = new Set(); handlers.set(name, set); }
    set.add(box);
    const p = pending.get(name);
    if (p) { pending.delete(name); if (Date.now() - p.at < PENDING_TTL) box.current(p.payload); }
    return () => { set!.delete(box); };
  }, [name]);
}
