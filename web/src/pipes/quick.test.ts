import { beforeEach, expect, it } from 'vitest';
import { store as rStore } from '../recruit/store';
import { addFunnel, editStage, setConfig } from './config';
import { quickFields, quickValues } from './quick';
import * as S from './service';
import { LEAD_STAGE } from './stages';
import { openStages } from './lifecycle';

beforeEach(() => setConfig({}));
const lead = () => rStore.leads.find((l: any) => l.stageName === LEAD_STAGE.CONTACTED && !l.archived);

it('fills only what was typed, own fields under custom', () => {
  setConfig({ leads: { id: 'leads', custom: [{ id: 'cf_hz', label: 'Hazmat', type: 'yesno' }] } });
  expect(quickValues(quickFields('leads', 'leads'), { email: ' a@b.co ', experienceYears: '4', lane: '', cf_hz: 'Yes' })).toEqual({ email: 'a@b.co', experienceYears: 4, custom: { cf_hz: 'Yes' } });
});
it('sends a lead on to the linked pipeline, and undo brings it back', () => {
  const id = addFunnel('Owner-operators', [{ title: 'Equipment check', color: '#000' }]);
  const def = S.pipeDef('leads'); editStage('leads', def.stages.filter((s) => !s.final), LEAD_STAGE.QUALIFIED, { goesTo: id });
  const l = lead(); const r = S.moveRecord('leads', l.id, LEAD_STAGE.QUALIFIED);
  expect([r.ok, l.funnel, l.stageName]).toEqual([true, id, 'Equipment check']);
  r.undo!.undo(); const back = S.record('leads', l.id); expect([back.funnel, back.stageName]).toEqual([undefined, LEAD_STAGE.CONTACTED]);
});
it('keeps stage rules when something else is edited', () => {
  const open = () => S.pipeDef('leads').stages.filter((s) => !s.final);
  editStage('leads', open(), LEAD_STAGE.QUALIFIED, { strict: true }); editStage('leads', open(), LEAD_STAGE.CONTACTED, { title: 'Talked' });
  expect(openStages(S.pipeDef('leads')).find((s) => s.name === LEAD_STAGE.QUALIFIED)?.strict).toBe(true);
});
