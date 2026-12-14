import { t } from '@lingui/core/macro';
import { Guidance } from '@pkgs/game-coach-client-ts/guidance';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { FramePlaceProps } from './game-session-screen-view';

export function SessionCoach(props: {
  readonly session: Pick<
    FramePlaceProps,
    | 'play'
    | 'record'
    | 'ruleReminder'
    | 'goal'
    | 'mode'
    | 'viewerSide'
    | 'coach'
    | 'playfield'
  >;
}): JSX.Element {
  const guidance = () => {
    if (props.session.play.canAnswerDraw)
      return t`Accept the draw to end the game, or decline to keep playing.`;
    if (props.session.record?.moves.length && props.session.ruleReminder)
      return props.session.ruleReminder;
    return props.session.goal;
  };
  return (
    <Show
      when={
        props.session.mode === 'vs-bot' &&
        props.session.viewerSide !== null &&
        props.session.coach
      }
      fallback={
        <Show when={guidance()}>
          {(message) => (
            <Guidance
              purpose="goal"
              message={message()}
              boardProvidesGoal={
                props.session.playfield !== undefined &&
                props.session.playfield !== 'square-grid' &&
                !props.session.play.canAnswerDraw
              }
            />
          )}
        </Show>
      }
    >
      {(coach) => <Guidance purpose="move" commentary={coach().line} />}
    </Show>
  );
}

export function ReplayPrompt(props: {
  readonly ply: number;
  readonly total: number;
}): JSX.Element {
  const question = () => {
    if (props.ply === 0)
      return t`Try to predict the next move before you reveal it.`;
    if (props.ply === props.total)
      return t`Where did the game turn? Step back to that moment.`;
    return t`What changed here? Go back one step to compare.`;
  };
  return (
    <Show when={props.total > 0}>
      <Guidance purpose="question" message={question()} />
    </Show>
  );
}
