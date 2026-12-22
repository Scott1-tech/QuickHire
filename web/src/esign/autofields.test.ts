import { describe, expect, it } from 'vitest';
import { PageScan, findFields, parseTag, partyOf, readLabel } from './autofields';
import { Field, combChars, fillMerge, validateForSend } from './model';

const run = (str: string, x: number, y: number, size = 12) => ({ str, x, y, size, w: str.length * size * 0.5 });
const page = (p: Partial<PageScan>): PageScan[] => [{ w: 680, h: 880, runs: [], ...p }];
const sum = (p: PageScan[]) => findFields(p).map((f) => `${f.field.mergeKey || f.field.type}/${f.party}`);

describe('finding fields in a contract', () => {
  it('reads labels before underscores, several on one line', () => {
    const p = page({ runs: [run('Driver Name: ______________ Phone: ____________', 60, 100), run('CDL #: __________  State issued: _____  Class of license: ____', 60, 130), run('DOT #: ________ MC #: ________', 60, 160)] });
    expect(sum(p)).toEqual(['driver.name/driver', 'driver.phone/driver', 'driver.cdlNumber/driver', 'driver.cdlState/driver', 'driver.cdlClass/driver', 'carrier.dot/driver', 'carrier.mc/driver']);
  });
  it('gives each signature block to the right person, labels under the line', () => {
    const p = page({ runs: [run('CARRIER', 60, 600), run('DRIVER', 380, 600), run('________________', 60, 650), run('________________', 380, 650), run('Signature', 60, 666), run('Signature', 380, 666), run('________________', 60, 700), run('________________', 380, 700), run('Date', 60, 716), run('Date', 380, 716)] });
    expect(sum(p)).toEqual(['signature/carrier', 'signature/driver', 'dateSigned/carrier', 'dateSigned/driver']);
  });
  it('understands blanks inside a sentence', () => {
    const p = page({ runs: [run('This agreement is made this ____ day of ____________, 20__ between', 60, 100), run('______________________ (“Carrier”) and ____________________ (“Contractor”).', 60, 120), run('Driver is paid $______ per mile.', 60, 140)] });
    expect(findFields(p).map((f) => f.field.mergeKey)).toEqual(['today.day', 'today.month', 'today.year', 'carrier.name', 'driver.name', 'emp.payRate']);
  });
  it('uses drawn lines but not underlined words or page dividers', () => {
    const p = page({ runs: [run('Email:', 60, 100), run('IMPORTANT NOTICE', 60, 200)], rules: [{ x: 105, y: 103, w: 180 }, { x: 60, y: 203, w: 96 }, { x: 20, y: 300, w: 640 }] });
    expect(sum(p)).toEqual(['driver.email/driver']);
  });
  it('finds checkboxes and names them by the words after', () => {
    const f = findFields(page({ runs: [run('☐ I own my truck', 60, 100), run('[ ] Hazmat endorsement', 60, 130)] }));
    expect(f.map((x) => [x.field.type, x.field.label])).toEqual([['checkbox', 'I own my truck'], ['checkbox', 'Hazmat endorsement']]);
  });
  it('takes over the form fields a PDF already has, without doubling the lines under them', () => {
    const w = (name: string, kind: any, x: number, y: number, more = {}) => ({ name, kind, x, y, w: 160, h: 18, ...more });
    const f = findFields(page({ runs: [run('Address: ____________________', 60, 100), run('Notes', 60, 140)], widgets: [w('Text1', 'text', 110, 86), w('driverPhone', 'text', 110, 200), w('sig', 'signature', 110, 300), w('type', 'dropdown', 110, 340, { options: ['Company', 'Owner'] })] }));
    expect(f.map((x) => x.field.mergeKey || x.field.type)).toEqual(['driver.address', 'driver.phone', 'signature', 'dropdown']); expect(f[3].field.options).toEqual(['Company', 'Owner']);
  });
  it('places tags written into a document', () => {
    const f = findFields(page({ runs: [run('Pay: {{emp.payRate}}', 60, 100), run('{{signature:carrier}}', 60, 200), run('{{nonsense}}', 60, 240)] }));
    expect(f.map((x) => [x.field.mergeKey || x.field.type, x.party, !!x.cover])).toEqual([['emp.payRate', 'driver', true], ['signature', 'carrier', true]]);
  });
  it('does not mistake other people’s details for the driver’s', () => {
    expect(readLabel('Emergency contact phone', 'driver')?.merge).toBeUndefined(); expect(readLabel('Company address', 'carrier')?.merge).toBe('carrier.address');
    expect(readLabel('Previous employer address', 'driver')?.merge).toBeUndefined(); expect(readLabel('CDL expiration date', 'driver')).toMatchObject({ type: 'date' });
    expect(readLabel('Social Security Number', 'driver')?.validation?.kind).toBe('ssn'); expect(partyOf('Signature of authorized representative')).toBe('carrier');
  });
  it('parses every kind of tag', () => {
    expect(parseTag('{{choose:Truck type|Dry van|Reefer}}')?.extra?.options).toEqual(['Dry van', 'Reefer']); expect(parseTag('{{signature block:carrier}}')).toMatchObject({ block: true, party: 'carrier' });
    expect(parseTag('{{custom.x1}}', [{ key: 'custom.x1', label: 'Home terminal' }])?.label).toBe('Home terminal'); expect(parseTag('{{driver.shoe}}')).toBeNull();
  });
});
describe('filling in data', () => {
  const f = (o: Partial<Field>): Field => ({ id: 'f', docId: 'd', page: 0, x: 0, y: 0, w: 1, h: 1, type: 'text', recipientId: 'r', required: true, readOnly: true, ...o });
  it('asks the driver only for what the record lacks', () => {
    const { fields } = fillMerge([f({ mergeKey: 'driver.phone', askIfMissing: true }), f({ mergeKey: 'driver.name', askIfMissing: true })], { 'driver.name': 'Ali' });
    expect(fields.map((x) => [x.readOnly, x.value])).toEqual([[false, undefined], [true, 'Ali']]);
    expect(fillMerge(fields, { 'driver.phone': '555', 'driver.name': 'Ali' }).fields[0]).toMatchObject({ readOnly: true, value: '555' });
  });
  it('will not send a contract with the pay left blank', () => {
    const env: any = { documents: [{ id: 'd' }], subject: 's', recipients: [{ id: 'r', name: 'A', email: 'a@b.co', action: 'sign' }], fields: [f({ type: 'signature', readOnly: false }), f({ mergeKey: 'emp.payRate' })] };
    expect(validateForSend(env).join()).toMatch(/Pay rate/); env.fields[1].value = '$0.65'; expect(validateForSend(env)).toEqual([]);
  });
  it('puts one digit in each printed box', () => { expect(combChars('###-##-####', '123-45-6789').map(([c, i]) => c + i).join(' ')).toBe('10 21 32 44 55 67 78 89 910'); expect(combChars('##-#######', '•••••1234')).toHaveLength(9); });
});
