import {
  type Frame,
  powered,
  readDepot,
  solveRelay,
} from '@product/sokoban-shared/relay-rules';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { RelayFloor } from '@platform/sokoban-board-client/warehouse';
import { Action, Command } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { createMemo, createSignal, For, Show } from 'solid-js';

export function RelayReplay(props: { rows: string[]; close: () => void }) {
  const { t } = useLingui();
  const board = createMemo(() => readDepot(props.rows));
  const result = createMemo(() => solveRelay(board()));
  const path = createMemo(() => {
    const value = result();
    return typeof value === 'string' ? [] : value;
  });
  const [index, setIndex] = createSignal(0);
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
            {result() === 'limit'
              ? t`Search limit reached. Solvability is unknown.`
              : t`No solution exists for this layout.`}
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
