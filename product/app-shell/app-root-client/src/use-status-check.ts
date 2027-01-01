import {
  createSteadyEffect,
  createSteadyMemo,
} from '@platform/clock-client/steady';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import {
  type Operation,
  useOperation,
  useOutcome,
} from '@platform/ui-semantic-client/semantic-action';
import {
  type Accessor,
  createSignal,
  flush,
  onCleanup,
  untrack,
} from 'solid-js';

/** A check answers only for this visit and only while its result is current. */
export function useStatusCheck<T extends { readonly state: string }>(args: {
  readonly current: Accessor<T>;
  readonly check: () => Promise<T>;
  readonly failure: T['state'];
  readonly describe: (state: T['state']) => string;
  readonly labels: { idle: string; loading: string; success: string };
}): { operation: Operation; status: Accessor<T> } {
  const active = useScreenActive();
  const report = useOutcome();
  const current = createSteadyMemo(args.current);
  const [answer, setAnswer] = createSignal<T>();
  let dismiss: (() => void) | undefined;
  let attempt = 0;
  const clear = () => {
    dismiss?.();
    dismiss = undefined;
  };
  const leave = () => {
    attempt++;
    clear();
  };
  onCleanup(leave);
  createSteadyEffect(active, (shown) => {
    if (!shown) {
      leave();
      setAnswer(undefined);
    }
  });
  createSteadyEffect(current, (next, previous) => {
    if (next.state !== (untrack(answer) ?? previous)?.state) clear();
    setAnswer(undefined);
  });
  const operation = useOperation({
    operation: async (allowDeparture) => {
      allowDeparture();
      clear();
      const id = ++attempt;
      const started = current();
      let found: T;
      try {
        found = await args.check();
      } catch {
        found = { ...current(), state: args.failure };
      }
      flush();
      if (id !== attempt || !active()) return 'handled' as const;
      // The live snapshot can advance while an older request is still returning.
      const live = current();
      const latest = started === live ? found : live;
      if (latest.state === 'connected' && found.state !== latest.state)
        return 'handled' as const;
      setAnswer(() => latest);
      dismiss = report(
        latest.state === 'connected'
          ? { result: 'completed', message: args.labels.success }
          : { result: 'failed', message: args.describe(latest.state) }
      );
      return 'handled' as const;
    },
    get labels() {
      return args.labels;
    },
  });
  return { operation, status: () => answer() ?? current() };
}
