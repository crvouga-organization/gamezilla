import type { PuzzlePlayerProps } from '@libs/game-puzzle-client-ts/puzzle-content-client';
import { numberlinkReplay } from '@libs/numberlink-shared-ts/numberlink-replay';
import { PathPuzzle } from '@pkgs/game-board-ui-client-ts/paths';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action, Command } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import { createMemo, createSignal, Show } from 'solid-js';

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

function ReviewButton(props: { replay: Replay }) {
  const { t } = useLingui();
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <Action
        task="review"
        scope="item"
        purpose="alternative"
        opens="dialog"
        label={t`Review paths`}
        run={() => setOpen(true)}
      />
      <Surface
        purpose="review"
        visible={open()}
        onClose={() => setOpen(false)}
        title={t`Your solution`}
        closeDataSet={{ testid: 'numberlink-review-close' }}
      >
        <Show when={open()}>
          <PathReview replay={props.replay} />
        </Show>
      </Surface>
    </>
  );
}

export function NumberlinkReview(
  props: Pick<PuzzlePlayerProps, 'definition' | 'state' | 'disabled'>
) {
  const replay = createMemo(() =>
    props.disabled ? null : numberlinkReplay(props.definition, props.state)
  );
  return (
    <Show when={replay()} keyed>
      {(solution) => <ReviewButton replay={solution} />}
    </Show>
  );
}
