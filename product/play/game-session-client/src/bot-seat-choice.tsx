import { t } from '@lingui/core/macro';
import type { BotDifficulty } from '@platform/turn-game-shared/game-rules';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import {
  Choice,
  SetupChoice,
} from '@platform/ui-semantic-client/semantic-selection';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { DEFAULT_BOT_DIFFICULTY } from '@product/game-session-shared/game-session-state';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { FrameSetupSeat } from './game-frame-view-types';
import { botName } from './game-session-bot-name';

function strength(level: BotDifficulty) {
  return level === 'easy' ? t`Easy` : level === 'medium' ? t`Medium` : t`Hard`;
}

export function botSeatOptions(seat: FrameSetupSeat, friends: boolean) {
  const levels = seat.choices?.difficulties ?? [];
  const offered: readonly BotDifficulty[] = levels.length
    ? levels
    : [DEFAULT_BOT_DIFFICULTY];
  return offered.map((key) => ({
    key,
    testid: `play-bots-${seat.side}-difficulty-${key}`,
    label: friends
      ? botName(levels.length > 1 ? key : undefined)
      : strength(key),
  }));
}

export function BotSeatChoice(props: {
  readonly seat: FrameSetupSeat;
  readonly friends: boolean;
  readonly choose: (input: GameSessionInput) => void;
}): JSX.Element {
  const id = () => `play-bots-${props.seat.side}-difficulty`;
  const selected = () =>
    props.seat.holder.kind === 'bot'
      ? (props.seat.choices?.difficulty ?? DEFAULT_BOT_DIFFICULTY)
      : 'open';
  const holderName = () =>
    props.seat.holder.kind === 'bot'
      ? botName(props.seat.choices?.difficulty ?? DEFAULT_BOT_DIFFICULTY)
      : props.seat.plainName;
  return (
    <>
      <Phrase purpose="citation" testId={`play-bots-${props.seat.side}-person`}>
        {holderName()}
      </Phrase>
      <Show
        when={props.friends}
        fallback={
          <Choice
            purpose="preference"
            accessibleName={props.seat.sideLabel}
            dataSet={{ testid: id(), value: selected() }}
            value={props.seat.choices?.difficulty ?? DEFAULT_BOT_DIFFICULTY}
            options={botSeatOptions(props.seat, false)}
            change={(difficulty) => {
              if (difficulty !== selected())
                props.choose({
                  operation: 'difficulty',
                  side: props.seat.side,
                  difficulty,
                });
            }}
          />
        }
      >
        <SetupChoice<BotDifficulty | 'open'>
          label={props.seat.sideLabel}
          dataSet={{ testid: id() }}
          value={selected()}
          options={[
            { key: 'open' as const, label: t`Friend`, testid: `${id()}-open` },
            ...botSeatOptions(props.seat, true),
          ]}
          change={(key) => {
            if (key === selected()) return;
            const side = props.seat.side;
            props.choose(
              key === 'open'
                ? { operation: 'open', side }
                : { operation: 'difficulty', side, difficulty: key }
            );
          }}
        />
      </Show>
    </>
  );
}
