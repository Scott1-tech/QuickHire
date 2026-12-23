/* Moving one person between stages, with the same questions the board asks:
   open requirements, a reason for closing, exit details, retention risk. */
import React from 'react';
import { PipeKey, HIRING_LOST_REASONS, DNR_REASONS, LEAD_LOST_REASONS, RISK_REASONS } from './stages';
import { CheckAction, missingForMove, planMove, stageDef, titleOf } from './lifecycle';
import * as S from './service';
import { stageTitle } from './config';
import { QuitModal, ReasonModal, RequirementsModal } from './Modals';

export function useMoveFlow(pipe: PipeKey, id: string, done: (r: S.ActionResult) => void, onAction: (a: CheckAction) => void) {
  const [ask, setAsk] = React.useState<{ kind: string; stage: string; handoff?: boolean } | null>(null);
  const def = S.pipes()[pipe]; const r = S.record(pipe, id); const close = () => setAsk(null);
  const move = (stage: string) => {
    if (!r) return; const plan = planMove(def, r, stage, Date.now());
    if (plan.kind === 'noop') return;
    if (['reason', 'risk', 'quit'].includes(plan.kind)) return setAsk({ kind: plan.kind, stage });
    if (plan.missing.length) return setAsk({ kind: 'req', stage, handoff: plan.kind === 'handoff' });
    done(plan.kind === 'handoff' ? S.handoff(pipe, id, []) : S.moveRecord(pipe, id, stage));
  };
  let modal: React.ReactNode = null;
  if (ask && r) {
    if (ask.kind === 'quit') modal = <QuitModal name={r.name} onClose={close} onConfirm={(q) => { close(); done(S.markQuit(id, q)); }} />;
    else if (ask.kind === 'req') modal = <RequirementsModal strict={!!stageDef(def, ask.stage)?.strict} name={r.name} target={titleOf(stageDef(def, ask.stage)) || ask.stage} missing={missingForMove(def, r, ask.stage)} onClose={close} onAction={onAction}
      onConfirm={(override) => { close(); done(ask.handoff ? S.handoff(pipe, id, override) : S.moveRecord(pipe, id, ask.stage, { override })); }} />;
    else { const risk = ask.kind === 'risk'; modal = <ReasonModal title={risk ? `Flag ${r.name} as at risk` : `Move ${r.name} to ${stageTitle(ask.stage)}`} subtitle={risk ? 'What’s driving the risk?' : 'Closing a record needs a reason'} danger={!risk} okLabel={risk ? 'Flag at risk' : `Move to ${stageTitle(ask.stage)}`}
      reasons={risk ? RISK_REASONS : pipe === 'leads' ? LEAD_LOST_REASONS : pipe === 'hiring' ? HIRING_LOST_REASONS : DNR_REASONS} onClose={close} onConfirm={(reason, note) => { close(); done(S.moveRecord(pipe, id, ask.stage, { reason, note })); }} />; }
  }
  return { move, modal, def };
}
