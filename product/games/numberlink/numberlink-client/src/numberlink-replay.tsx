import { plural } from '@lingui/core/macro';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  Command,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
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
import type { NumberlinkAction } from '@product/numberlink-shared/numberlink-types';
import { createMemo, createSignal, For, Show, untrack } from 'solid-js';
import { createNumberlinkDrawing } from './create-numberlink-drawing';
import {
  type NumberlinkPathCheckResult,
  requestNumberlinkPathCheck,
} from './numberlink-path-check.actor';
import {
  finishAtEndPreference,
  flashBlockedPreference,
  showCutPathsPreference,
} from './numberlink-preferences';

type Replay = NonNullable<ReturnType<typeof numberlinkReplay>>;
type Practice = NonNullable<ReturnType<Replay['practice']>>;
type Attempt = ReturnType<Practice['attempt']>;

function practiceMessage(pair: Practice['pair'], result: Attempt | null) {
  const { t } = useLingui();
  const { label, from, to } = pair;
  if (result?.kind === 'complete')
    return t`Pair ${label} complete. Every space is filled.`;
  if (result?.kind === 'gap') {
    const gaps = plural(result.remaining, {
      one: '# gap left',
      other: '# gaps left',
    });
    return t`Pair ${label} joined, ${gaps}. Try a longer route.`;
  }
  if (result?.kind === 'partial')
    return t`Keep going. Continue from the loose end of path ${label}.`;
  if (result?.kind === 'blocked')
    return t`That would cut a saved path. Use the open spaces for pair ${label}.`;
  if (result?.kind === 'other')
    return t`Keep the other paths in place. Join pair ${label} at ${from} and ${to}.`;
  return t`Redraw pair ${label} between ${from} and ${to}. Fill every open space.`;
}

function PracticeBoard(props: {
  definition: Replay['definition'];
  entryCell: number | undefined;
  state: Practice['start'];
  disabled: boolean;
  onAction: (action: NumberlinkAction) => void;
}) {
  const flashBlocked = flashBlockedPreference.use();
  const showCutPaths = showCutPathsPreference.use();
  const drawing = createNumberlinkDrawing({
    definition: () => props.definition,
    state: () => props.state,
    disabled: () => props.disabled,
    finishAtEnd: finishAtEndPreference.use(),
    showCutPaths,
    onAction: (action) => props.onAction(action),
  });
  const joined = createMemo(() =>
    connectedPairs(props.definition, drawing.preview())
  );
  return (
    <PathPuzzle
      task="solve"
      entryCell={props.entryCell}
      definition={props.definition}
      liveStroke={drawing.liveStroke}
      labelState={drawing.labelState()}
      state={drawing.preview()}
      joined={joined()}
      severed={showCutPaths() ? drawing.severed() : undefined}
      drawingPair={drawing.scenePair()}
      rejected={flashBlocked() ? drawing.rejected() : undefined}
      disabled={props.disabled}
      begin={drawing.begin}
      extend={drawing.extend}
      extendSegment={drawing.extendSegment}
      finish={drawing.finish}
      interrupt={drawing.release}
      onActivate={drawing.activate}
      tip={drawing.tip}
      clear={drawing.clear}
      cancel={drawing.abandon}
    />
  );
}

function PathPractice(props: {
  definition: Replay['definition'];
  practice: Practice;
  back: () => void;
}) {
  const { t } = useLingui();
  const [result, setResult] = createSignal<Attempt | null>(null);
  const [state, setState] = createSignal(untrack(() => props.practice.start));
  const complete = () => result()?.kind === 'complete';
  return (
    <>
      <Narrative purpose="instruction" update="event">
        {practiceMessage(props.practice.pair, result())}
      </Narrative>
      <PracticeBoard
        entryCell={
          state() === props.practice.start
            ? props.practice.entryCell
            : undefined
        }
        definition={props.definition}
        state={state()}
        disabled={complete()}
        onAction={(action) => {
          const next = props.practice.attempt(action);
          if ('state' in next) setState(next.state);
          setResult(next);
        }}
      />
      <Section purpose="navigation">
        <Action
          purpose="alternative"
          label={complete() ? t`Try again` : t`Clear path`}
          disabled={state() === props.practice.start}
          run={() => {
            setResult(null);
            setState(props.practice.start);
          }}
        />
        <Action
          purpose="alternative"
          label={t`Back to review`}
          run={props.back}
        />
      </Section>
    </>
  );
}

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

function pathSummary(
  pair: Practice['pair'] | undefined,
  step: number,
  total: number
) {
  const { t } = useLingui();
  return pair
    ? t`Path ${step} of ${total} · Pair ${pair.label} from ${pair.from} to ${pair.to}`
    : t`Starting board · Step through your saved paths.`;
}

function PathReview(props: { replay: Replay }) {
  const { t } = useLingui();
  const launcher = useContinuation();
  const [step, seek] = createSignal(0);
  const [isolated, setIsolated] = createSignal(false);
  const [practice, setPractice] = createSignal<Practice | null>(null);
  const frame = createMemo(() => props.replay.frame(step(), isolated()));
  return (
    <Section purpose="sequence">
      <Show
        when={practice()}
        keyed
        fallback={
          <>
            <Narrative purpose="instruction" update="event">
              {pathSummary(frame().pair, step(), props.replay.length)}
            </Narrative>
            <PathPuzzle
              task="inspect"
              definition={props.replay.definition}
              state={frame().state}
              joined={frame().joined}
            />
            <PathControls step={step()} end={props.replay.length} seek={seek} />
            <Action
              purpose="primary"
              label={t`Practice this path`}
              continuation={launcher}
              disabled={step() === 0}
              run={() => setPractice(props.replay.practice(step()))}
            />
            <Action
              purpose="alternative"
              label={
                isolated()
                  ? t`Show paths together`
                  : t`Show only the current path`
              }
              disabled={step() === 0}
              run={() => setIsolated((value) => !value)}
            />
          </>
        }
      >
        {(drill) => (
          <PathPractice
            practice={drill}
            definition={props.replay.definition}
            back={() => {
              setPractice(null);
              launcher.resume();
            }}
          />
        )}
      </Show>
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
    if (result.kind === 'unavailable')
      return t`The path checker is unavailable. Your paths are unchanged.`;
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
  const { t } = useLingui();
  const [attempt, setAttempt] = createSignal(0);
  const [result, setResult] = createSignal<NumberlinkPathCheckResult | null>(
    null
  );
  const selectedCell = () => {
    const feedback = result();
    if (feedback?.kind === 'gap' || feedback?.kind === 'space')
      return feedback.cellIndex;
    return undefined;
  };
  createSteadyEffect(
    () => [props.review.definition, props.review.state, attempt()] as const,
    ([definition, state]) => {
      setResult(null);
      return requestNumberlinkPathCheck(definition, state, setResult);
    }
  );
  return (
    <Section purpose="sequence">
      <PathFeedback result={result()} />
      <Show when={result()?.kind === 'unavailable'}>
        <Action
          purpose="primary"
          label={t`Try again`}
          run={() => setAttempt((count) => count + 1)}
        />
      </Show>
      <PathPuzzle
        task="inspect"
        definition={props.review.definition}
        selectedCell={selectedCell()}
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
