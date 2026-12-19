import type { PuzzlePlayerProps } from '@libs/game-puzzle-client-ts/puzzle-content-client';
import {
  checkNumberlinkPaths,
  type PathCheck,
} from '@libs/numberlink-shared-ts/numberlink-path-check';
import {
  type numberlinkReplay,
  numberlinkReview,
} from '@libs/numberlink-shared-ts/numberlink-replay';
import { connectedPairs } from '@libs/numberlink-shared-ts/numberlink-state';
import { PathPuzzle } from '@pkgs/game-board-ui-client-ts/paths';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action, Command } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import { createMemo, createSignal, Show } from 'solid-js';
import { trappedSpace } from './numberlink-space-check';

type Replay = NonNullable<ReturnType<typeof numberlinkReplay>>;

function PathControls(props: {
  step: number;
  end: number;
  seek: (step: number) => void;
}) {
  const { t } = useLingui();
  return (
    <Section purpose="navigation">
      <Command
        intent="history"
        reviewing
        movement="start"
        label={t`Show starting board`}
        disabled={props.step === 0}
        run={() => props.seek(0)}
      />
      <Command
        intent="history"
        reviewing
        movement="back"
        label={t`Previous path`}
        disabled={props.step === 0}
        run={() => props.seek(props.step - 1)}
      />
      <Command
        intent="history"
        reviewing
        movement="forward"
        label={t`Next path`}
        disabled={props.step === props.end}
        run={() => props.seek(props.step + 1)}
      />
      <Command
        intent="history"
        reviewing
        movement="end"
        label={t`Show last path`}
        disabled={props.step === props.end}
        run={() => props.seek(props.end)}
      />
    </Section>
  );
}

function PathReview(props: { replay: Replay }) {
  const { t } = useLingui();
  const [step, seek] = createSignal(0);
  const [isolated, setIsolated] = createSignal(false);
  const frame = createMemo(() => props.replay.frame(step(), isolated()));
  const summary = () => {
    const pair = frame().pair;
    return pair
      ? t`Path ${step()} of ${props.replay.length} · Pair ${pair.label} from ${pair.from} to ${pair.to}`
      : t`Starting board · Step through your saved paths.`;
  };
  return (
    <Section purpose="sequence">
      <Narrative purpose="instruction" update="event">
        {summary()}
      </Narrative>
      <PathPuzzle
        task="inspect"
        definition={props.replay.definition}
        state={frame().state}
        joined={frame().joined}
      />
      <PathControls step={step()} end={props.replay.length} seek={seek} />
      <Action
        purpose="alternative"
        label={
          isolated() ? t`Show paths together` : t`Show only the current path`
        }
        disabled={step() === 0}
        run={() => setIsolated((value) => !value)}
      />
    </Section>
  );
}

type Review = NonNullable<ReturnType<typeof numberlinkReview>>;

function PathFeedback(props: {
  result: PathCheck | { kind: 'space'; cell: string };
}) {
  const { t } = useLingui();
  const message = () => {
    const result = props.result;
    if (result.kind === 'space')
      return t`${result.cell} needs a way in and a way out. Fewer than two sides are open. Back up or redraw a path beside it.`;
    if (result.kind === 'inconclusive')
      return t`There are too many possible routes to check. Try again after drawing another path.`;
    if (result.kind === 'coverage')
      return t`All pairs are connected. Redraw a path to cover the remaining spaces.`;
    if (result.kind !== 'blocked')
      return t`No blocked pairs found. Paths may still need the same space.`;
    if (result.redraw === result.pair)
      return t`Path ${result.pair} can’t reach its other end. Back up and try a different turn.`;
    if (result.redraw)
      return t`Pair ${result.pair} is cut off. Try shortening path ${result.redraw} to make room.`;
    return t`Pair ${result.pair} is cut off. Check the paths around both ends.`;
  };
  return <Narrative purpose="instruction">{message()}</Narrative>;
}

function CheckPaths(props: { review: Extract<Review, { kind: 'check' }> }) {
  const result = createMemo(() => {
    const { definition, state } = props.review;
    const check = checkNumberlinkPaths(definition, state);
    if (check.kind !== 'clear' && check.kind !== 'coverage') return check;
    const cell = trappedSpace(definition, state);
    return cell ? { kind: 'space' as const, cell } : check;
  });
  return (
    <Section purpose="sequence">
      <PathFeedback result={result()} />
      <PathPuzzle
        task="inspect"
        definition={props.review.definition}
        state={props.review.state}
        joined={connectedPairs(props.review.definition, props.review.state)}
      />
    </Section>
  );
}

function ReviewButton(props: { review: Review }) {
  const { t } = useLingui();
  const [open, setOpen] = createSignal(false);
  const solved = () => props.review.kind === 'solution';
  const content = () =>
    props.review.kind === 'solution' ? (
      <PathReview replay={props.review.replay} />
    ) : (
      <CheckPaths review={props.review} />
    );
  return (
    <>
      <Action
        task="review"
        scope="item"
        purpose="alternative"
        opens="dialog"
        label={solved() ? t`Review paths` : t`Check paths`}
        run={() => setOpen(true)}
      />
      <Surface
        purpose="review"
        visible={open()}
        onClose={() => setOpen(false)}
        title={solved() ? t`Your solution` : t`Path check`}
        closeDataSet={{ testid: 'numberlink-review-close' }}
      >
        <Show when={open()}>{content()}</Show>
      </Surface>
    </>
  );
}

export function NumberlinkReview(
  props: Pick<PuzzlePlayerProps, 'definition' | 'state' | 'disabled'>
) {
  const review = createMemo(() =>
    props.disabled ? null : numberlinkReview(props.definition, props.state)
  );
  return (
    <Show when={review()} keyed>
      {(current) => <ReviewButton review={current} />}
    </Show>
  );
}
