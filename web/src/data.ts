// Mock data + static definitions for the QuickHire recruiter command center.

export const CARRIERS = [
  { name: 'GRAND ONE LLC', dot: '1234567', badge: 'G' },
  { name: 'DT NATIONAL TRANSPORTATION', dot: '2345678', badge: 'DT' },
  { name: 'PREMIER TRUCKING GROUP', dot: '3456789', badge: 'PT' },
];

export const CARRIER_LIST = [
  { id: 'c1', name: 'GRAND ONE LLC', dot: '1234567', mc: 'MC-123456', auth: 'active', complete: 92, address: '1200 Fleet Ave, Dallas, TX', phone: '(214) 555-0100', dba: 'Grand One' },
  { id: 'c2', name: 'DT NATIONAL TRANSPORTATION LLC', dot: '2345678', mc: 'MC-234567', auth: 'active', complete: 78, address: '88 Cargo Rd, Atlanta, GA', phone: '(404) 555-0200', dba: 'DT National' },
  { id: 'c3', name: 'PREMIER TRUCKING GROUP INC', dot: '3456789', mc: 'MC-345678', auth: 'active', complete: 64, address: '500 Lane St, Chicago, IL', phone: '(312) 555-0300', dba: '—' },
  { id: 'c4', name: 'RMR TRANSPORT', dot: '4567890', mc: 'MC-456789', auth: 'pending', complete: 41, address: '77 Depot Way, Phoenix, AZ', phone: '(602) 555-0400', dba: 'RMR' },
];

export const TRUCKS_TBL = [
  { unit: '101', carrier: 'GRAND ONE LLC', driver: '—', status: 'Available', reg: 'Sep 2026', regOk: true, insp: 'Jul 2026', inspOk: true, ins: 'Dec 2026', insOk: true },
  { unit: '102', carrier: 'GRAND ONE LLC', driver: '—', status: 'Available', reg: 'Aug 2026', regOk: true, insp: 'Oct 2026', inspOk: true, ins: 'Nov 2026', insOk: true },
  { unit: '103', carrier: 'GRAND ONE LLC', driver: '—', status: 'Available', reg: 'Jun 2026', regOk: false, insp: 'Jun 2026', inspOk: false, ins: 'Oct 2026', insOk: true },
  { unit: '104', carrier: 'GRAND ONE LLC', driver: '—', status: 'Shop', reg: 'Jan 2027', regOk: true, insp: 'Sep 2026', inspOk: true, ins: 'Jan 2027', insOk: true },
  { unit: '201', carrier: 'DT NATIONAL', driver: '—', status: 'Available', reg: 'Jul 2026', regOk: true, insp: 'Aug 2026', inspOk: true, ins: 'Nov 2026', insOk: true },
];

export const STAGES = ['Lead', 'Screening', 'Background Check', 'Offer', 'Onboarding', 'Hired'];
export const STAGE_TITLES: Record<string, string> = { Lead: 'Lead', Screening: 'Screening', 'Background Check': 'Background Check', Offer: 'Offer', Onboarding: 'Onboarding', Hired: 'Hired / Complete' };
export const STAGE_DOT: Record<string, string> = { Lead: '#8E8E93', Screening: '#007AFF', 'Background Check': '#FF9F0A', Offer: '#007AFF', Onboarding: '#34C759', Hired: '#34C759' };

export const TEMPLATES = [
  { name: 'Offer Letter', fields: 8, updated: '2d ago', status: 'Live', carriers: 'All carriers' },
  { name: 'MVR Consent', fields: 5, updated: '1w ago', status: 'Live', carriers: 'All carriers' },
  { name: 'PSP Consent', fields: 5, updated: '1w ago', status: 'Live', carriers: 'All carriers' },
  { name: 'Drug Testing Consent', fields: 4, updated: '2w ago', status: 'Live', carriers: 'GRAND ONE, DT National' },
  { name: 'Clearinghouse Consent', fields: 6, updated: '3w ago', status: 'Live', carriers: 'All carriers' },
  { name: 'Company Driver Agreement', fields: 12, updated: '4d ago', status: 'Draft', carriers: 'GRAND ONE LLC' },
  { name: 'Owner Operator Agreement', fields: 14, updated: '5d ago', status: 'Draft', carriers: 'DT National' },
  { name: 'Equipment Lease Agreement', fields: 11, updated: '1mo ago', status: 'Live', carriers: 'DT National' },
];

export const PACKAGES = [
  { name: 'Company Driver Onboarding', docs: ['Offer Letter', 'Company Driver Agreement', 'W-9 Tax Form', 'Drug Testing Consent'] },
  { name: 'Owner Operator Onboarding', docs: ['Owner Operator Agreement', 'Equipment Lease', 'W-9 Tax Form', 'MVR Consent'] },
  { name: 'Compliance Consent Package', docs: ['MVR Consent', 'PSP Consent', 'Clearinghouse Consent'] },
  { name: 'Rehire Package', docs: ['Offer Letter', 'Drug Testing Consent', 'MVR Consent'] },
];

export const INTEGRATIONS = [
  { key: 'docusign', name: 'DocuSign', mark: 'DS', logoBg: '#FFC821', sync: 'Synced 4m ago' },
  { key: 'ringcentral', name: 'RingCentral', mark: 'RC', logoBg: '#FF6B00', sync: 'Synced 1h ago' },
  { key: 'gmail', name: 'Gmail', mark: 'M', logoBg: '#EA4335', sync: '' },
  { key: 'fmcsa', name: 'FMCSA', mark: 'F', logoBg: '#1F4E96', sync: 'Synced 20m ago' },
  { key: 'tenstreet', name: 'Tenstreet', mark: 'TS', logoBg: '#0B7285', sync: '' },
  { key: 'drive', name: 'Google Drive', mark: 'GD', logoBg: '#1FA463', sync: 'Synced 2h ago' },
  { key: 'onedrive', name: 'OneDrive', mark: 'OD', logoBg: '#0364B8', sync: '' },
  { key: 'slack', name: 'Slack', mark: 'SL', logoBg: '#611f69', sync: '' },
];

export const SETTINGS_NAV = ['Company', 'Users & Roles', 'Integrations', 'DocuSign', 'RingCentral', 'Email', 'FMCSA', 'Lead Sources', 'Anna AI', 'Security', 'Data Export'];

export const AVATAR_COLORS = ['#007AFF', '#5856D6', '#34C759', '#FF9F0A', '#AF52DE', '#0FB5AE', '#FF2D55'];

export const ICONS: Record<string, string> = {
  dashboard: '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  hiring: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  drivers: '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 18.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
  carriers: '<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/>',
  compliance: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  docusign: '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><path d="M14 2v6h6"/><path d="m9 15 2 2 4-4"/>',
  messages: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  tasks: '<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
  gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
  reports: '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  chevR: '<path d="m9 18 6-6-6-6"/>',
  chevD: '<path d="m6 9 6 6 6-6"/>',
  collapse: '<path d="m11 17-5-5 5-5"/><path d="m18 17-5-5 5-5"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  note: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  task: '<path d="m9 11 3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  check: '<path d="M20 6 9 17l-4-4"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  fileText: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/>',
  send: '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4Z"/>',
  eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  spark: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
  funnel: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
  sign: '<path d="M3 17c3.5 0 4-6 7.5-6S14 17 17.5 17"/><path d="M19 21H5"/>',
  type: '<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>',
  calendar: '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
  checkbox: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="m9 11 2 2 4-4"/>',
  wand: '<path d="M15 4V2"/><path d="M15 16v-2"/><path d="M8 9h2"/><path d="M20 9h2"/><path d="M17.8 11.8 19 13"/><path d="M15 9h.01"/><path d="M17.8 6.2 19 5"/><path d="m3 21 9-9"/><path d="M12.2 6.2 11 5"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
  list: '<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
};
