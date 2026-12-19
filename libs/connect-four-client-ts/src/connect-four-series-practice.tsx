import type { LessonStep } from '@libs/how-to-play-client-ts/lesson';
import { t } from '@lingui/core/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';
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
    if (hint()) return props.drill.prompt();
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
      <Narrative purpose="instruction" dataSet={{ testid: 'series-prompt' }}>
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

export function withSeriesPractice(
  lesson: LessonStep,
  drill: LessonStep
): LessonStep {
  return {
    ...lesson,
    Board: (props) => {
      const [run, setRun] = createSignal(0);
      const visible = () => !props.readOnly && !props.complete;
      const close = () => setRun(0);
      return (
        <>
          <lesson.Board
            position={props.position}
            moveCount={props.moveCount}
            complete={props.complete}
            readOnly={props.readOnly || run() > 0}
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
              label={t`Extra practice · 8×7 series`}
              run={() => setRun(1)}
              dataSet={{ testid: 'practice-series' }}
            />
            <Surface
              purpose="review"
              visible={run() > 0}
              onClose={close}
              closeDataSet={{ testid: 'series-close' }}
              title={drill.title()}
            >
              <Show when={run()} keyed>
                {(current) => (
                  <SeriesAttempt
                    drill={drill}
                    close={close}
                    restart={() => setRun(current + 1)}
                  />
                )}
              </Show>
            </Surface>
          </Show>
        </>
      );
    },
  };
}
