import {
  type Frame,
  powered,
  readDepot,
  solveRelay,
} from '@libs/sokoban-shared-ts/relay-rules';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { RelayFloor } from '@pkgs/sokoban-board-client-ts/warehouse';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { createMemo, createSignal, Show } from 'solid-js';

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
            <ReplayControls index={index()} end={end()} seek={setIndex} />
          </>
        )}
      </Show>
      <Action label={t`Back to editing`} run={props.close} />
    </Section>
  );
}

export function ReplayControls(props: {
  index: number;
  end: number;
  seek: (step: number) => void;
}) {
  const { t } = useLingui();
  return (
    <Section purpose="responses">
      <Action
        label={t`First move`}
        disabled={!props.index}
        run={() => props.seek(0)}
      />
      <Action
        label={t`Previous move`}
        disabled={!props.index}
        run={() => props.seek(props.index - 1)}
      />
      <Action
        label={t`Next move`}
        disabled={props.index === props.end}
        run={() => props.seek(props.index + 1)}
      />
      <Action
        label={t`Show finish`}
        disabled={props.index === props.end}
        run={() => props.seek(props.end)}
      />
    </Section>
  );
}
