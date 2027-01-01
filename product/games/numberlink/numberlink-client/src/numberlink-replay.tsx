import { plural } from '@lingui/core/macro';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Action, Command } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { PathPuzzle } from '@product/game-board-ui-client/paths';
import type { PuzzlePackPlayerProps } from '@product/game-puzzle-client/puzzle-packs-client';
import {
  type numberlinkReplay,
  numberlinkReview,
} from '@product/numberlink-shared/numberlink-replay';
import { connectedPairs } from '@product/numberlink-shared/numberlink-state';
import { createMemo, createSignal, For, Show } from 'solid-js';
import {
  type NumberlinkPathCheckResult,
  requestNumberlinkPathCheck,
} from './numberlink-path-check.actor';

type Replay = NonNullable<ReturnType<typeof numberlinkReplay>>;

function PathControls(props: {
  step: number;
  end: number;
  seek: (step: number) => void;
}) {
  const { t } = useLingui();
  const labels = createMemo(() => ({
    start: t`Show starting board`,
    back: t`Previous path`,
    forward: t`Next path`,
    end: t`Show last path`,
  }));
  const targets = createMemo(() => ({
    start: 0,
    back: Math.max(0, props.step - 1),
    forward: Math.min(props.end, props.step + 1),
    end: props.end,
  }));
  return (
    <Section purpose="navigation">
      <For each={['start', 'back', 'forward', 'end'] as const}>
        {(movement) => (
          <Command
            intent="history"
            reviewing
            movement={movement}
            label={labels()[movement]}
            disabled={targets()[movement] === props.step}
            run={() => props.seek(targets()[movement])}
          />
        )}
      </For>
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

function gapMessage(
  result: Extract<NumberlinkPathCheckResult, { kind: 'gap' }>
) {
  const { t } = useLingui();
  const count = plural(result.remaining, {
    one: '# gap left',
    other: '# gaps left',
  });
  const location = result.bridge
    ? t`A bridge lane at ${result.cell} is empty.`
    : t`${result.cell} is empty.`;
  if (!result.redraw)
    return t`All pairs joined, ${count}. ${location} Reroute nearby paths to fill the board.`;
  const { label, from, to } = result.redraw;
  return t`All pairs joined, ${count}. ${location} Try redrawing just path ${label} from ${from} to ${to}.`;
}

function PathFeedback(props: { result: NumberlinkPathCheckResult | null }) {
  const { t } = useLingui();
  const message = () => {
    const result = props.result;
    if (!result) return t`Checking paths…`;
    if (result.kind === 'gap') return gapMessage(result);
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
  return (
    <Narrative purpose="instruction" update="event">
      {message()}
    </Narrative>
  );
}

function CheckPaths(props: { review: Extract<Review, { kind: 'check' }> }) {
  const [result, setResult] = createSignal<NumberlinkPathCheckResult | null>(
    null
  );
  createSteadyEffect(
    () => [props.review.definition, props.review.state] as const,
    ([definition, state]) => {
      setResult(null);
      return requestNumberlinkPathCheck(definition, state, setResult);
    }
  );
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
  props: Pick<PuzzlePackPlayerProps, 'definition' | 'state' | 'disabled'>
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
