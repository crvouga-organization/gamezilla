import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { createScrollTarget } from '@platform/ui-client/scroll';
import { StackVertical } from '@platform/ui-client/stack';
import { Action, Command } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  type Frame,
  powered,
  readDepot,
  type solveRelay,
} from '@product/sokoban-shared/relay-rules';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { RelayFloor } from './depot';
import { requestRelaySolution } from './relay-solver';
import './review.css';

export function WarehouseReview(props: {
  step: number;
  practicing: boolean;
  children: JSX.Element;
}) {
  const view = createScrollTarget();
  createSteadyEffect(
    () => [props.step, props.practicing] as const,
    (_, before) => {
      if (before)
        view.scrollIntoView({
          block: 'start',
          behavior: 'instant',
          scope: 'scroller',
        });
    }
  );
  return (
    <StackVertical
      gap="xs"
      dataSet={{ 'warehouse-review': props.practicing ? 'practice' : 'replay' }}
      scrollTarget={view.target}
    >
      {props.children}
    </StackVertical>
  );
}

function useRelayReplay(props: { rows: string[] }) {
  const { t } = useLingui();
  const board = createMemo(() => readDepot(props.rows));
  const [result, setResult] = createSignal<
    ReturnType<typeof solveRelay> | 'failed' | null
  >(null);
  const [index, setIndex] = createSignal(0);
  createSteadyEffect(
    () => props.rows,
    (rows) => {
      setIndex(0);
      setResult(null);
      return requestRelaySolution(rows, setResult);
    }
  );
  const message = () => {
    switch (result()) {
      case null:
        return t`Checking…`;
      case 'failed':
        return t`Something went wrong`;
      case 'limit':
        return t`Search limit reached. Solvability is unknown.`;
      default:
        return t`No solution exists for this layout.`;
    }
  };
  const path = createMemo(() => {
    const value = result();
    return Array.isArray(value) ? value : [];
  });
  return { board, path, index, setIndex, message };
}

/** Shows a read-only solution for the current layout and returns to the editor on close. */
export function RelayReplay(props: { rows: string[]; close: () => void }) {
  const { t } = useLingui();
  const { board, path, index, setIndex, message } = useRelayReplay(props);
  const frame = () => path()[index()];
  const end = () => path().length - 1;
  const summary = (current: Frame) =>
    t`Shortest solution · Move ${current.moves} of ${end()} · Pushes ${current.pushes}`;
  return (
    <Section purpose="play">
      <Show
        when={frame()}
        fallback={
          <Narrative purpose="body" update="event">
            {message()}
          </Narrative>
        }
      >
        {(current) => (
          <>
            <RelayFloor
              board={board()}
              frame={current()}
              revision={index()}
              powered={powered(board(), current())}
              players={[null, null]}
              identity=""
              disabled
              solved={index() === end()}
              walkEnabled={false}
              onDirection={() => undefined}
              onSquare={() => undefined}
            />
            <Narrative purpose="body" update="event">
              {summary(current())}
            </Narrative>
            <ReplayControls relay index={index()} end={end()} seek={setIndex} />
          </>
        )}
      </Show>
      <Action
        purpose="alternative"
        label={t`Back to editing`}
        run={props.close}
      />
    </Section>
  );
}

/** Seeks within the inclusive move range from zero to end and disables moves that stay put. */
export function ReplayControls(props: {
  index: number;
  end: number;
  seek: (step: number) => void;
  relay?: boolean;
}) {
  const { t } = useLingui();
  const labels = createMemo(() => ({
    start: props.relay ? t`First move` : t`Show starting board`,
    back: t`Previous move`,
    forward: t`Next move`,
    end: t`Show finish`,
  }));
  const targets = createMemo(() => ({
    start: 0,
    back: Math.max(0, props.index - 1),
    forward: Math.min(props.end, props.index + 1),
    end: props.end,
  }));
  return (
    <Section purpose={props.relay ? 'responses' : 'navigation'}>
      <For each={['start', 'back', 'forward', 'end'] as const}>
        {(movement) => {
          const run = () => props.seek(targets()[movement]);
          const disabled = () => targets()[movement] === props.index;
          return props.relay ? (
            <Action
              purpose="alternative"
              label={labels()[movement]}
              disabled={disabled()}
              run={run}
            />
          ) : (
            <Command
              intent="history"
              reviewing
              movement={movement}
              label={labels()[movement]}
              disabled={disabled()}
              run={run}
            />
          );
        }}
      </For>
    </Section>
  );
}
