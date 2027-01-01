import { t } from '@lingui/core/macro';
import {
  Action,
  useStepNavigation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { LessonStep } from '@product/how-to-play-client/lesson';
import { createSignal, Show } from 'solid-js';

function SeriesAttempt(props: {
  drill: LessonStep;
  restart: () => void;
  close: () => void;
}) {
  const [position, setPosition] = createSignal<string | null>(null);
  const [mistake, setMistake] = createSignal<string | null>(null);
  const [attempts, setAttempts] = createSignal(0);
  const [hint, setHint] = createSignal(false);
  const complete = () => position() !== null;
  const message = () => {
    if (complete()) return props.drill.success();
    if (hint())
      return [mistake(), props.drill.prompt()].filter(Boolean).join(' ');
    return mistake() ?? props.drill.challenge?.();
  };
  const play = (action: string) => {
    if (complete()) return;
    const start = props.drill.initial();
    const next = props.drill.play(start, action, 0);
    if (next !== null) setPosition(next);
    else {
      setMistake(props.drill.mistakePrompt?.(action, start, 0) ?? null);
      setAttempts((count) => count + 1);
    }
  };
  return (
    <Section purpose="description">
      <Narrative purpose="metadata">{props.drill.objective()}</Narrative>
      <Narrative
        purpose="instruction"
        update="event"
        dataSet={{ testid: 'series-prompt' }}
      >
        {message()}
      </Narrative>
      <props.drill.Board
        position={position() ?? props.drill.initial()}
        moveCount={complete() ? 1 : 0}
        complete={complete()}
        readOnly={false}
        showGuide={hint() && !complete()}
        syncKey={attempts()}
        onAction={play}
        onGuide={(focus) => setHint(focus !== null)}
        onLeave={props.close}
      />
      <Action
        purpose="alternative"
        task={complete() ? 'restart' : 'hint'}
        label={complete() ? t`Try again` : hint() ? t`Hide hint` : t`Show hint`}
        run={() => (complete() ? props.restart() : setHint(!hint()))}
        dataSet={{ testid: 'series-help' }}
      />
    </Section>
  );
}

type Attempt = { index: number; drill: LessonStep };

function SeriesDialog(props: {
  attempt: Attempt | null;
  total: number;
  open: (index: number) => void;
  close: () => void;
}) {
  const index = () => props.attempt?.index ?? 0;
  const steps = useStepNavigation(() => props.total);
  return (
    <Surface
      purpose="review"
      visible={props.attempt !== null}
      onClose={props.close}
      closeDataSet={{ testid: 'series-close' }}
      title={t`${index() + 1} of ${props.total} · ${props.attempt?.drill.title() ?? ''}`}
    >
      <Show when={props.attempt} keyed>
        {(current) => (
          <SeriesAttempt
            drill={current.drill}
            close={props.close}
            restart={() => props.open(current.index)}
          />
        )}
      </Show>
      <Section purpose="pair">
        <Action
          scope="item"
          task="previous"
          purpose="alternative"
          label={t`Previous`}
          name={t`Previous defense`}
          disabled={index() === 0}
          continuation={steps.previous}
          run={() => steps.goTo(index() - 1, props.open)}
          dataSet={{ testid: 'series-previous' }}
        />
        <Action
          scope="item"
          task="next"
          purpose="alternative"
          label={t`Next`}
          name={t`Next defense`}
          disabled={index() === props.total - 1}
          continuation={steps.next}
          run={() => steps.goTo(index() + 1, props.open)}
          dataSet={{ testid: 'series-next' }}
        />
      </Section>
    </Surface>
  );
}

export function withSeriesPractice(
  lesson: LessonStep,
  drills: readonly [LessonStep, ...LessonStep[]]
): LessonStep {
  return {
    ...lesson,
    Board: (props) => {
      const [attempt, setAttempt] = createSignal<Attempt | null>(null);
      const open = (index: number) => {
        const drill = drills[index];
        if (drill) setAttempt({ index, drill });
      };
      const visible = () => !props.readOnly && !props.complete;
      const close = () => setAttempt(null);
      return (
        <>
          <lesson.Board
            position={props.position}
            moveCount={props.moveCount}
            complete={props.complete}
            readOnly={props.readOnly || attempt() !== null}
            showGuide={props.showGuide}
            syncKey={props.syncKey}
            onAction={props.onAction}
            onGuide={props.onGuide}
            onLeave={props.onLeave}
          />
          <Show when={visible()}>
            <Action
              purpose="alternative"
              task="play"
              opens="dialog"
              label={t`Extra practice (${drills.length})`}
              name={t`Extra practice · ${drills.length} defenses`}
              run={() => open(0)}
              dataSet={{ testid: 'practice-series' }}
            />
            <SeriesDialog
              attempt={attempt()}
              total={drills.length}
              open={open}
              close={close}
            />
          </Show>
        </>
      );
    },
  };
}
