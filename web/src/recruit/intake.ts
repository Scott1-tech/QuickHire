/* Leads that came in through the server can be sent the online application. */
import { api, session } from '../shell/session';

export const canSendApplication = (l: any) => !!session && !!l?.intakeId && !l.consent?.doNotContact && !l.archived;
/** Only a person pressing the button gets here: new leads are never contacted automatically. */
export async function sendApplication(l: any): Promise<{ ok: boolean; message: string; link?: string }> {
  try {
    const r = await api('POST', `/leads/${encodeURIComponent(l.intakeId)}/convert`, {}); const by = [r.email?.sent && 'email', r.sms?.sent && 'text'].filter(Boolean);
    if (by.length) return { ok: true, message: `Application sent to ${l.name} by ${by.join(' and ')}` };
    try { await navigator.clipboard.writeText(r.link); return { ok: false, message: 'Email and texting aren’t connected. The application link was copied, so you can send it yourself', link: r.link }; } catch { return { ok: false, message: 'Email and texting aren’t connected on the server yet', link: r.link }; }
  } catch (e: any) { return { ok: false, message: e?.message || 'The application could not be sent' }; }
}
