/* React binding for the Insights engine. A hidden watcher subscribes to every
   source store; any change (debounced) re-runs the rules and reconciles the
   workflow state. A one-minute tick re-evaluates time-based rules (SLAs). The
   first render uses a non-committing evaluation so nothing is written during
   render. */
import React from 'react';
import { useRecruit } from '../recruit/store';
import { useHire } from '../hire/store';
import { usePhone } from '../phone/store';
import { useEsign } from '../esign/store';
import { useComms } from '../comms/store';
import { evaluate, join, lastEvaluation, ensureExampleSeed, type EvalResult } from './collect';
import { useInsightsState, state as insightsState } from './state';

const Watcher = React.memo(function Watcher({ onChange }: { onChange: () => void }) {
  useRecruit(); useHire(); usePhone(); useEsign(); useComms();
  React.useEffect(() => { onChange(); });
  return null;
});

export function useInsightsEngine() {
  const st = useInsightsState();
  const [res, setRes] = React.useState<EvalResult>(() => lastEvaluation() || evaluate(Date.now(), { commit: false }));
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const run = React.useCallback(() => { try { setRes(evaluate()); } catch (e) { console.warn('[insights] evaluation failed', e); } }, []);
  const schedule = React.useCallback(() => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(run, 250); }, [run]);
  React.useEffect(() => { ensureExampleSeed(); run(); const t = setInterval(run, 60_000); return () => { clearInterval(t); if (timer.current) clearTimeout(timer.current); }; }, [run]);
  // example-history switch changes the dataset itself
  const exRef = React.useRef(st.settings.exampleHistory);
  React.useEffect(() => { if (exRef.current !== st.settings.exampleHistory) { exRef.current = st.settings.exampleHistory; run(); } }, [st.settings.exampleHistory, run]);
  const issues = React.useMemo(() => join(res.all, insightsState), [res, st]);
  return { res: { ...res, issues }, state: st, refresh: run, watcher: <Watcher onChange={schedule} /> };
}
