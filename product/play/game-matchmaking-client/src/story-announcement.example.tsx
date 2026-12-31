import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { TurnUpdate } from '@product/game-ui-client/game-command';
import { AbsenceWait } from '@product/game-ui-client/return-to-game';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { MatchAbsence } from './multiplayer-game-view';

export function StoryAnnouncement(props: {
  readonly title: string;
  readonly detail?: string | undefined;
  readonly answer?: boolean | undefined;

  readonly actor?: 'opponent' | 'viewer' | undefined;
  readonly lowTime?: boolean | undefined;
  readonly absence?: MatchAbsence | null | undefined;
}): JSX.Element {
  return (
    <TurnUpdate
      event="match"
      title={
        <Show when={props.absence} fallback={props.title}>
          <Supplement purpose="description">{props.title}</Supplement>
        </Show>
      }
      detail={props.detail}
      deadline={
        props.absence == null ? undefined : (
          <AbsenceWait
            absence={props.absence}
            deadline={props.absence.deadline}
            pausedAt={0}
          />
        )
      }
      actor={props.absence ? 'none' : (props.actor ?? 'viewer')}
      lowTime={props.lowTime === true}
      answerRequired={props.answer === true}
      testId="multiplayer-announcement"
    />
  );
}
