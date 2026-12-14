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
    if (props.session.mode !== 'vs-bot') return undefined;
    if (props.session.record?.moves.length && props.session.ruleReminder)
      return props.session.ruleReminder;
    return (
      props.session.goal ||
      props.session.ruleReminder ||
      t`Select a move to see it on the board.`
    );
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
              boardProvidesGoal={false}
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
