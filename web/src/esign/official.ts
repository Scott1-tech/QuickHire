/* Agency forms used exactly as published. Only the fillable layer was removed
   from the PDFs so our own fields can sit on the same lines; the server checks
   each file by its hash before sending. When an agency publishes a revision,
   replace the file, its hash (service.py OFFICIAL) and the positions here. */
import { EDoc, Field, FieldType, PAGE_W, LETTER, PT_TO_PX, uid } from './model';
import w9Url from './forms/irs-w9-2024-03.pdf?url';
import pspUrl from './forms/fmcsa-psp-2016-02.pdf?url';

interface Spec { type: FieldType; page?: number; at: [number, number, number, number]; label: string; id?: string; extra?: Partial<Field>; when?: { id: string; op: 'checked' | 'equals' | 'notEquals'; value?: string } }
interface Official { name: string; url: string; pages: number; revision: string; fields: Spec[] }
const CLASSES: [string, number, number][] = [['Individual/sole proprietor', 73, 180], ['C corporation', 180, 180], ['S corporation', 252, 180], ['Partnership', 324, 180], ['Trust/estate', 389, 180], ['LLC', 73, 194], ['Other', 73, 230]];
export const OFFICIAL: Record<string, Official> = {
  w9: { name: 'IRS Form W-9', url: w9Url, pages: 6, revision: 'Rev. March 2024', fields: [
    { type: 'text', at: [59, 117, 517, 15], label: 'Name (as shown on your tax return)', extra: { mergeKey: 'driver.name' } },
    { type: 'text', at: [59, 141, 517, 15], label: 'Business name, if different', extra: { required: false } },
    ...CLASSES.map(([label, x, y], i): Spec => ({ type: 'radio', at: [x - 1, y - 1, 10, 10], label: 'Tax classification', id: i ? undefined : 'class', extra: { group: 'Tax classification', optionValue: label } })),
    { type: 'text', at: [418, 190, 28, 13], label: 'LLC tax classification: C, S or P', when: { id: 'class', op: 'equals', value: 'LLC' }, extra: { validation: { kind: 'regex', pattern: '[CSPcsp]', message: 'Enter C, S or P.' } } },
    { type: 'text', at: [162, 227, 284, 13], label: 'Other classification', when: { id: 'class', op: 'equals', value: 'Other' } },
    { type: 'checkbox', at: [440, 262, 10, 10], label: 'Foreign partners, owners or beneficiaries (line 3b)', extra: { required: false } },
    { type: 'text', at: [544, 191, 32, 13], label: 'Exempt payee code, if any', extra: { required: false } },
    { type: 'text', at: [501, 227, 75, 13], label: 'FATCA exemption code, if any', extra: { required: false } },
    { type: 'text', at: [59, 285, 329, 15], label: 'Address (number, street, apt.)' },
    { type: 'text', at: [59, 309, 329, 15], label: 'City, state and ZIP code' },
    { type: 'text', at: [390, 290, 186, 16], label: 'Requester', extra: { mergeKey: 'carrier.name', readOnly: true, required: false } },
    { type: 'text', at: [418, 374, 158, 20], label: 'Social security number', when: { id: 'class', op: 'equals', value: 'Individual/sole proprietor' }, extra: { comb: '###-##-####', validation: { kind: 'ssn' } } },
    { type: 'text', at: [418, 422, 144, 20], label: 'Employer identification number (EIN)', when: { id: 'class', op: 'notEquals', value: 'Individual/sole proprietor' }, extra: { comb: '##-#######', validation: { kind: 'regex', pattern: '\\d{2}-?\\d{7}', message: 'Enter a 9-digit EIN, like 12-3456789.' } } },
    // the signature certifies, under penalties of perjury, the statements printed right above it
    { type: 'signature', at: [128, 577, 235, 23], label: 'Signature of U.S. person' }, { type: 'dateSigned', at: [408, 581, 130, 16], label: 'Date' },
  ] },
  psp_consent: { name: 'PSP Disclosure and Authorization (FMCSA)', url: pspUrl, pages: 2, revision: '2/11/2016', fields: [
    { type: 'text', at: [272, 114, 146, 17], label: 'Prospective employer', extra: { mergeKey: 'carrier.name', readOnly: true } },
    { type: 'text', at: [84, 585, 115, 17], label: 'Prospective employer (authorization)', extra: { mergeKey: 'carrier.name', readOnly: true } },
    { type: 'dateSigned', page: 1, at: [62, 74, 130, 18], label: 'Date' }, { type: 'signature', page: 1, at: [247, 62, 195, 31], label: 'Signature' }, { type: 'fullName', page: 1, at: [247, 141, 215, 20], label: 'Name (please print)' },
  ] },
};
const px = (n: number) => Math.round(n * PT_TO_PX * 10) / 10;
export const officialPages = (key: string) => Array.from({ length: OFFICIAL[key].pages }, () => ({ w: PAGE_W, h: Math.round(LETTER.h * PT_TO_PX) }));
export function officialFields(key: string, docId: string, recipientId: string): Field[] {
  const ids = new Map<string, string>(); OFFICIAL[key].fields.forEach((f) => { if (f.id) ids.set(f.id, uid('f')); });
  return OFFICIAL[key].fields.map((f) => ({ id: (f.id && ids.get(f.id)) || uid('f'), docId, recipientId, page: f.page || 0, type: f.type, x: px(f.at[0]), y: px(f.at[1]), w: px(f.at[2]), h: px(f.at[3]), required: true, label: f.label, tooltip: f.label, ...(f.when ? { conditional: { fieldId: ids.get(f.when.id)!, op: f.when.op, value: f.when.value } } : {}), ...f.extra }));
}
export async function officialBytes(key: string): Promise<Uint8Array> { const r = await fetch(OFFICIAL[key].url); if (!r.ok) throw new Error('The official form could not be loaded'); return new Uint8Array(await r.arrayBuffer()); }
export const isOfficial = (d: Pick<EDoc, 'source' | 'catalogKey'>) => !!d.catalogKey && !!OFFICIAL[d.catalogKey];
