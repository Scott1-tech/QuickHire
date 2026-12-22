/* The app used to ship with made-up drivers, and browsers that opened it still have
   them saved. Real drivers can share a sample's name, and older versions gave people
   without an email a "name@example.com" one, so match the samples' exact details. */

/** Email → phone of the drivers that used to fill the recruiting and hiring boards. */
const PEOPLE: Record<string, string[]> = {
  'marcus.bell@example.com': ['4695550188'],
  'rj@example.com': ['2145550101', '5550100101'], 'lm@example.com': ['2145550102', '5550100102'], 'dh@example.com': ['2145550103', '5550100103'],
  'sc@example.com': ['5550100104'], 'mo@example.com': ['5550100105'], 'tb@example.com': ['3055550106', '5550100106'],
  'kb@example.com': ['2145550107', '5550100107'], 'ab@example.com': ['4045550140', '5550100108'], 'dr@example.com': ['5550100109'],
  'jc@example.com': ['5550100110'], 'cm@example.com': ['2145550130'],
};
/** Sample roster rows became profiles, all with this phone number, when someone opened them. */
const ROSTER = /^(james\.wilson|maria\.garcia|carlos\.mendez|angela\.white|tony\.russo|robert\.johnson|kevin\.brooks|aisha\.bello|diego\.ramos)@example\.com$/;

export function isSamplePerson(p: { email?: string; phone?: string }): boolean {
  const email = (p.email || '').toLowerCase(); const phone = (p.phone || '').replace(/\D/g, '').slice(-10);
  return (PEOPLE[email] || []).includes(phone) || (ROSTER.test(email) && phone === '5550100000');
}

const AGREEMENTS = new Set(['sarah.chen offer_letter', 'mike.okafor company_driver_agreement', 'derek.hill psp_consent', 'aisha.bello clearinghouse_consent', 'robert.johnson mvr_consent', 'tracy.bowman w9']);
/** Untouched sample agreements. Anything someone has worked on since has more than its first history entry. */
export const isSampleAgreement = (e: any): boolean =>
  e.audit?.length === 1 && e.recipients?.length === 1 && e.documentKeys?.length === 1 && /@example\.com$/.test(e.recipients[0].email || '')
  && AGREEMENTS.has(`${e.recipients[0].email.replace(/@.*/, '')} ${e.documentKeys[0]}`);

const NOTICES = new Set(['Robert Johnson — Medical Card missing', 'Sarah Chen viewed the Offer Letter', 'Mike Okafor completed onboarding']);
export const isSampleNotice = (n: { title?: string }): boolean => NOTICES.has(n.title || '');
