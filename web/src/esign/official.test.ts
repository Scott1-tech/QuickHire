// @ts-nocheck node built-ins, checked by vitest
import { createHash } from 'node:crypto'; import { readFileSync } from 'node:fs'; import { describe, expect, it } from 'vitest';
import { officialFields, OFFICIAL } from './official';
import { completion, validateForSend, Values } from './model';
import { catalogDoc } from './store';
const service = readFileSync('../backend/app/esign/service.py', 'utf8');
describe('agency forms', () => {
  it('ship with the exact files the server expects', () => { for (const [k, f] of [['w9', 'irs-w9-2024-03'], ['psp_consent', 'fmcsa-psp-2016-02']]) expect(service).toContain(`"${k}": "${createHash('sha256').update(readFileSync(`src/esign/forms/${f}.pdf`)).digest('hex')}"`); });
  it('W-9 asks an individual for an SSN and a company for an EIN', () => {
    const f = officialFields('w9', 'd', 'r'); const id = (l: string) => f.find((x) => x.label!.startsWith(l))!.id; const pick = (o: string) => f.find((x) => x.optionValue === o)!.id;
    const missing = (v: Values) => completion(f, 'r', v).missing.map((m) => m.label); const base = { [id('Name')]: 'Ali', [id('Address')]: '1 Main', [id('City')]: 'Dallas, TX 75201', [id('Signature')]: 'signed' };
    expect(missing({ ...base, [pick('Individual/sole proprietor')]: 'on' })).toEqual(['Social security number']);
    expect(missing({ ...base, [pick('C corporation')]: 'on' })).toEqual(['Employer identification number (EIN)']);
    expect(missing({ ...base, [pick('C corporation')]: 'on', [id('Employer')]: '12-3456789' })).toEqual([]);
  });
  it('PSP is refused when bundled or without an employer', () => {
    const d = catalogDoc('psp_consent'); expect(d.pages.length).toBe(OFFICIAL.psp_consent.pages); const r: any = { id: 'r', name: 'A', email: 'a@b.co', action: 'sign', order: 1 };
    const env = (docs: any[], employer: string): any => ({ documents: docs, recipients: [r], subject: 's', expiresAt: new Date(Date.now() + 9e8).toISOString(), fields: officialFields('psp_consent', d.id, 'r').map((x) => (x.mergeKey ? { ...x, value: employer } : x)) });
    expect(validateForSend(env([d], 'GRAND ONE LLC'))).toEqual([]); expect(validateForSend(env([d], '')).join()).toMatch(/employer/); expect(validateForSend(env([d, catalogDoc('drug_testing_consent')], 'X')).join()).toMatch(/combined/);
  });
});
