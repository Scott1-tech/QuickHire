import type WebPhoneType from 'ringcentral-web-phone';
import type InboundCallSession from 'ringcentral-web-phone/call-session/inbound';
import type OutboundCallSession from 'ringcentral-web-phone/call-session/outbound';
import { api } from '../comms/api';

/* The browser's own phone line: sign in to RingCentral, stay signed in, place and receive calls.
   Knows nothing about leads or screens; `store.ts` decides what to do with the calls. */
export type InSession = InboundCallSession;
export type Session = InboundCallSession | OutboundCallSession;
export const line = { status: 'off' as 'off' | 'connecting' | 'ready' | 'error', message: '' };

let web: WebPhoneType | null = null;
let attempt = 0;
let hooks = { changed: () => {}, incoming: (_: InSession) => {} };
export const setLineHooks = (h: typeof hooks) => { hooks = h; };
const set = (status: typeof line.status, message = '') => { line.status = status; line.message = message; hooks.changed(); };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** RingCentral expects one lasting id per device, and allows five at a time per user. */
function instanceId() {
  const make = () => crypto.randomUUID();
  try { const saved = localStorage.getItem('qh_phone_id') || make(); localStorage.setItem('qh_phone_id', saved); return saved; } catch { return make(); }
}
const explain = (e: any) => (/too many/i.test(e?.message || '') ? 'Five browsers or devices are already using this RingCentral phone. Close one and try again.' : "This browser couldn't connect to RingCentral. Try again.");

export async function connectLine(fresh = false): Promise<void> {
  if (line.status === 'connecting' || web) return;
  const mine = ++attempt; set('connecting');
  let w: WebPhoneType | null = null;
  try {
    const [{ default: WebPhone }, signIn] = await Promise.all([import('ringcentral-web-phone'), api.browserPhone(fresh)]);
    if (mine !== attempt) return;
    if (!signIn.ok) return set('error', signIn.message);
    w = new WebPhone({ sipInfo: signIn.sipInfo, instanceId: instanceId(), autoAnswer: false }); // never open the microphone unasked
    w.on('inboundCall', (s: InSession) => hooks.incoming(s));
    await w.start();
    if (mine !== attempt) { w.dispose().catch(() => {}); return; }
    web = w; watch(w); set('ready');
  } catch (e) {
    w?.sipClient.dispose().catch(() => {});
    if (mine !== attempt) return;
    if (!fresh && !/too many/i.test((e as any)?.message || '')) { line.status = 'off'; return connectLine(true); } // the saved sign-in may have expired
    set('error', explain(e));
  }
}
export async function disconnectLine() { attempt++; const w = web; web = null; set('off'); try { await w?.dispose(); } catch { /* already gone */ } }

async function recover(w: WebPhoneType) {
  await w.start();
  w.callSessions.forEach((s) => { if (s.state === 'answered') s.reInvite().catch(() => {}); });
}
/** Reconnect after the network drops or changes, as RingCentral's guide recommends. */
function watch(w: WebPhoneType) {
  const socket = (w.sipClient as any).wsc as WebSocket | undefined;
  socket?.addEventListener('close', async () => {
    for (let delay = 2000; web === w; delay = Math.min(delay * 2, 60000)) {
      set('connecting', 'Reconnecting…'); await wait(delay);
      if (web !== w) return;
      try { await recover(w); if (web === w) { watch(w); set('ready'); } return; } catch { /* try again */ }
    }
  }, { once: true });
}

/** Starts a call. The session arrives at once, so it can be cancelled while it's still being set up. */
export async function dialOut(to: string, callerId: string, onSession: (s: OutboundCallSession) => void): Promise<void> {
  if (!web) throw new Error('offline');
  const plain = (n: string) => n.replace(/^\+/, '');
  web.once('outboundCall', onSession);
  const s = await web.call(plain(to), plain(callerId) || undefined);
  if (s.state === 'init') throw new Error('refused'); // a refused call comes back without any event
}
/** The library waits forever for a reply that never comes; don't let that freeze the phone. */
export const within = <T,>(job: Promise<T> | T, ms = 15000): Promise<T> => { let t: any; return Promise.race([Promise.resolve(job), new Promise<never>((_, no) => { t = setTimeout(() => no(new Error('timeout')), ms); })]).finally(() => clearTimeout(t)); };
export const hangUp = (s: Session) => within(s.state === 'answered' ? s.hangup() : s.direction === 'outbound' ? (s as OutboundCallSession).cancel() : (s as InSession).decline(), 4000);

/* ── ringing sound ── */
let ringer: { stop: () => void } | null = null;
export function ring(on: boolean) {
  if (!on) { ringer?.stop(); ringer = null; return; }
  if (ringer) return;
  try {
    const ctx = new AudioContext(); const gain = ctx.createGain(); gain.gain.value = 0; gain.connect(ctx.destination);
    const tones = [440, 480].map((f) => { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(gain); o.start(); return o; });
    const beat = () => { const t = ctx.currentTime; gain.gain.setValueAtTime(0.07, t); gain.gain.setValueAtTime(0, t + 1.4); };
    beat(); const timer = setInterval(beat, 3500);
    ringer = { stop: () => { clearInterval(timer); tones.forEach((o) => o.stop()); ctx.close(); } };
  } catch { /* no sound available; the card still shows */ }
}
