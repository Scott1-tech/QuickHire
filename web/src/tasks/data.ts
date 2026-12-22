import { iso, addDays } from './lib';

export const ME = { name: 'John McCollins', initials: 'JM' };

export const PEOPLE = [
  { name: 'John McCollins', initials: 'JM' },
  { name: 'Nina Patel', initials: 'NP' },
  { name: 'Dana Reed', initials: 'DR' },
  { name: 'Sam Pike', initials: 'SP' },
  { name: 'Mark Hill', initials: 'MH' },
  { name: 'Ben Adams', initials: 'BA' },
];
export const nameOf = (i: string) => (PEOPLE.find((p) => p.initials === i) || { name: i }).name;

export const CARRIERS = ['Grand One LLC', 'DT National Transportation', 'Premier Trucking Group', 'RMR Transport'];

export const CARRIER_MC: Record<string, string> = {
  'Grand One LLC': 'MC-123456',
  'DT National Transportation': 'MC-234567',
  'Premier Trucking Group': 'MC-345678',
  'RMR Transport': 'MC-456789',
  'Midwest Freight Lines': 'MC-998812',
};

// Fleet keyed by carrier (MC). Enough units per carrier that the picker scrolls.
export const TRUCKS = [
  { unit: '101', carrier: 'Grand One LLC', driver: '—', status: 'Available' },
  { unit: '102', carrier: 'Grand One LLC', driver: '—', status: 'Available' },
  { unit: '103', carrier: 'Grand One LLC', driver: '—', status: 'Available' },
  { unit: '104', carrier: 'Grand One LLC', driver: '—', status: 'Shop' },
  { unit: '105', carrier: 'Grand One LLC', driver: '—', status: 'Available' },
  { unit: '106', carrier: 'Grand One LLC', driver: '—', status: 'Available' },
  { unit: '107', carrier: 'Grand One LLC', driver: '—', status: 'Available' },
  { unit: '108', carrier: 'Grand One LLC', driver: '—', status: 'Out of Service' },
  { unit: '201', carrier: 'DT National Transportation', driver: '—', status: 'Available' },
  { unit: '202', carrier: 'DT National Transportation', driver: '—', status: 'Available' },
  { unit: '203', carrier: 'DT National Transportation', driver: '—', status: 'Available' },
  { unit: '204', carrier: 'DT National Transportation', driver: '—', status: 'Available' },
  { unit: '205', carrier: 'DT National Transportation', driver: '—', status: 'Shop' },
  { unit: '301', carrier: 'Premier Trucking Group', driver: '—', status: 'Available' },
  { unit: '302', carrier: 'Premier Trucking Group', driver: '—', status: 'Available' },
  { unit: '303', carrier: 'Premier Trucking Group', driver: '—', status: 'Available' },
  { unit: '304', carrier: 'Premier Trucking Group', driver: '—', status: 'Out of Service' },
  { unit: '401', carrier: 'RMR Transport', driver: '—', status: 'Available' },
  { unit: '402', carrier: 'RMR Transport', driver: '—', status: 'Available' },
];

export const TAGS = ['Compliance', 'DocuSign', 'Follow-up', 'Urgent', 'Carrier Setup', 'Onboarding', 'PEV', 'Documents', 'Message', 'Truck'];

const now = new Date();
const D = (n: number) => iso(addDays(now, n));

let _id = 0;
const uid = () => 'tk' + (++_id);

function task(t: any) {
  return {
    id: uid(),
    title: '', description: '', status: 'todo', assignee: 'NP', priority: 'normal',
    due: null, start: null, relatedType: null, related: null, carrier: null, source: 'manual',
    tags: [], checklist: [], subtasks: [], comments: [], attachments: [], watching: false,
    createdBy: 'Nina Patel', createdDate: D(-6),
    activity: [{ id: 'a0', text: 'created this task', who: 'Nina Patel', time: D(-6) }],
    ...t,
  };
}

export const SEED_TASKS = [
  task({ title: 'Carrier setup — RMR Transport', description: 'Complete carrier onboarding requirements.', status: 'inprogress', priority: 'normal', due: D(4), start: D(-1), assignee: 'SP', relatedType: 'carrier', related: 'RMR Transport', carrier: 'RMR Transport', source: 'carrier', tags: ['Carrier Setup'],
    checklist: [{ id: 'c1', text: 'Look up DOT/MC', done: true }, { id: 'c2', text: 'Complete requirements', done: true }, { id: 'c3', text: 'Upload insurance', done: false }, { id: 'c4', text: 'Add contacts', done: false }, { id: 'c5', text: 'Invite carrier', done: false }] }),
  task({ title: 'Look up DOT 998812 — Midwest Freight', status: 'todo', priority: 'low', due: D(6), assignee: 'SP', relatedType: 'carrier', related: 'Midwest Freight Lines', carrier: 'Midwest Freight Lines', source: 'carrier', tags: ['Carrier Setup'] }),
  task({ title: 'Upload insurance COI — Premier Trucking', status: 'waiting', priority: 'normal', due: D(7), assignee: 'SP', relatedType: 'carrier', related: 'Premier Trucking Group', carrier: 'Premier Trucking Group', source: 'carrier', tags: ['Carrier Setup', 'Documents'] }),
  task({ title: 'Unit 103 registration expiring', description: 'Truck registration expires in 30 days. Renew before expiration.', status: 'review', priority: 'high', due: D(0), assignee: 'DR', relatedType: 'truck', related: 'Unit 103', carrier: 'Grand One LLC', source: 'compliance', tags: ['Compliance', 'Truck'] }),
  task({ title: 'Quarterly compliance audit', description: 'Review document readiness across the active fleet.', status: 'todo', priority: 'normal', due: D(12), start: D(8), assignee: 'JM', source: 'manual', tags: ['Compliance'] }),
  task({ title: 'Review carrier requirements — DT National', status: 'complete', priority: 'normal', due: D(-1), assignee: 'SP', relatedType: 'carrier', related: 'DT National Transportation', carrier: 'DT National Transportation', source: 'carrier', tags: ['Carrier Setup'] }),
];

export const TEMPLATES = [
  { id: 't1', name: 'New Driver Onboarding', category: 'Onboarding', assignee: 'DR', checklist: ['Review application', 'Verify CDL', 'Verify medical card', 'Send offer package', 'Complete MVR / PSP / Clearinghouse', 'Assign truck', 'Schedule orientation'] },
  { id: 't2', name: 'Missing Documents Follow-up', category: 'Documents', assignee: 'NP', checklist: ['Confirm missing documents', 'Send upload link', 'Text driver', 'Call if no response', 'Mark received'] },
  { id: 't3', name: 'DocuSign Reminder', category: 'DocuSign', assignee: 'NP', checklist: ['Check envelope status', 'Send reminder', 'Call driver if not signed', 'Mark completed when signed'] },
  { id: 't4', name: 'Employment Verification', category: 'PEV', assignee: 'DR', checklist: ['Send verification request', 'Follow up after 2 days', 'Review response', 'Mark PEV complete'] },
  { id: 't5', name: 'Carrier Setup', category: 'Carrier Setup', assignee: 'SP', checklist: ['Look up DOT / MC', 'Complete requirements', 'Upload insurance', 'Add contacts', 'Invite carrier'] },
  { id: 't6', name: 'Compliance Renewal', category: 'Compliance', assignee: 'NP', checklist: ['Notify driver', 'Request updated document', 'Review document', 'Approve and update expiration'] },
];

export const SEED_AUTOMATIONS = [
  { id: 'au1', trigger: 'Application submitted', condition: 'New candidate application received', action: 'Create "Review Application" task', enabled: true, lastRun: D(0) },
  { id: 'au2', trigger: 'Candidate stale', condition: 'No activity for 3 days', action: 'Create "Follow-up" task', enabled: true, lastRun: D(-1) },
  { id: 'au3', trigger: 'DocuSign unsigned', condition: 'Envelope not signed after 24 hours', action: 'Create "Send Reminder" task', enabled: true, lastRun: D(0) },
  { id: 'au4', trigger: 'CDL expiring', condition: 'CDL expires within 30 days', action: 'Create "Renewal" task', enabled: true, lastRun: D(-2) },
  { id: 'au5', trigger: 'Medical card expiring', condition: 'Medical card expires within 30 days', action: 'Create "Renewal" task', enabled: true, lastRun: D(-2) },
  { id: 'au6', trigger: 'Employment verification not returned', condition: 'No response after 2 days', action: 'Create "PEV follow-up" task', enabled: true, lastRun: D(-1) },
  { id: 'au7', trigger: 'Checklist completed', condition: 'Onboarding checklist 100% done', action: 'Create "Assign Truck" task', enabled: true, lastRun: D(-3) },
  { id: 'au8', trigger: 'SMS failed', condition: 'Outbound SMS delivery failed', action: 'Create "Call Driver" task', enabled: false, lastRun: D(-5) },
  { id: 'au9', trigger: 'Carrier profile incomplete', condition: 'Profile incomplete for 3 days', action: 'Create "Carrier Setup follow-up" task', enabled: true, lastRun: D(-1) },
  { id: 'au10', trigger: 'Candidate enters Offer stage', condition: 'Stage changed to Offer', action: 'Create "Send Offer Package" task', enabled: true, lastRun: D(0) },
];
