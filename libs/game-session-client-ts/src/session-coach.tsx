import { t } from '@lingui/core/macro';
import { CoachLine } from '@pkgs/game-coach-client-ts/coach-line';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { FramePlaceProps } from './game-session-screen-view';

export function SessionCoach(props: FramePlaceProps): JSX.Element {
  return (
    <Show when={props.mode === 'vs-bot'}>
      <BotCoach {...props} />
    </Show>
  );
}

function BotCoach(props: FramePlaceProps): JSX.Element {
  const guidance = () => {
    if (props.record?.moves.length && props.ruleReminder)
      return props.ruleReminder;
    return (
      props.goal ||
      props.ruleReminder ||
      t`Select a move to see it on the board.`
    );
  };
  return (
    <Show
      when={props.viewerSide !== null && props.coach}
      fallback={
        <Show when={guidance()}>
          {(message) => (
            <CoachLine
              hushed
              fixedHeight
              message={message()}
              numberOfLines={2}
              dataSet={{ 'coach-hint': '' }}
            />
          )}
        </Show>
      }
    >
      {(coach) => <CoachLine {...coach().line} fixedHeight numberOfLines={2} />}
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
      <CoachLine hushed fixedHeight numberOfLines={2} message={question()} />
    </Show>
  );
}
