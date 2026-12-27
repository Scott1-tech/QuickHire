/* The sections of Settings. A real workspace shows only sections that do something;
   the example workspace keeps its full tour. */
import { SETTINGS_NAV } from '../data';
import { isManager, session } from './session';

export const settingsKey = (label: string) => label.toLowerCase().replace(/[^a-z]/g, '');
const LIVE = ['Preferences', 'Company', 'Users & Roles', ...(isManager ? ['Connections'] : []), 'Phone', 'Lead Sources', 'Anna AI', ...(session?.operator ? ['Companies'] : [])];
export const settingsSections = session ? LIVE : SETTINGS_NAV;

const MOVED: Record<string, string> = { ringcentral: 'phone', integrations: 'connections', email: 'connections', fmcsa: 'connections', docusign: 'connections', security: 'usersroles', dataexport: 'company' };
/** Older links and shortcuts still land somewhere useful. */
export function settingsSection(key: string): string {
  if (!session) return key || 'company';
  const to = MOVED[key] || key;
  return settingsSections.some((l) => settingsKey(l) === to) ? to : 'preferences';
}
