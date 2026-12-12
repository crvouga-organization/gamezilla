import { GameSetupMode } from '@libs/spaces-client-ts/game-setup-mode';
import { t } from '@lingui/core/macro';
import { GameActionButton } from '@pkgs/game-ui-client-ts/game-action-button';
import {
  GameLobbyDock,
  GameModeCard,
  GameOpponentCard,
} from '@pkgs/game-ui-client-ts/game-lobby';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { BotDifficulty } from '@pkgs/turn-game-shared-ts/game-rules';
import { Avatar } from '@pkgs/ui-root-client-ts/avatar';
import { ChipGroup } from '@pkgs/ui-root-client-ts/chip-group';
import { Notice } from '@pkgs/ui-root-client-ts/notice';
import { Text } from '@pkgs/ui-root-client-ts/text';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { FrameLobbyPage } from './game-frame-shell';
import type { FramePlaceProps } from './game-session-screen-view';

function EntryDock(
  props: FramePlaceProps & { level: BotDifficulty | undefined }
): JSX.Element {
  const setUp = () => props.onChoose({ operation: 'create', mode: 'vs-bot' });
  return (
    <GameLobbyDock>
      <Show
        when={props.quickStart}
        fallback={
          <GameActionButton
            title={<Trans>Set up bot game</Trans>}
            variant="solid"
            size="lg"
            operation={setUp}
            dataSet={{ testid: 'game-session-create' }}
          />
        }
      >
        <GameActionButton
          title={<Trans>Start game</Trans>}
          variant="solid"
          size="lg"
          operation={() => props.onStartBots(props.level)}
          dataSet={{ testid: 'game-session-start' }}
        />
        <GameActionButton
          title={<Trans>Change options</Trans>}
          size="lg"
          operation={setUp}
          dataSet={{ testid: 'game-session-create' }}
        />
      </Show>
    </GameLobbyDock>
  );
}

/**
 * Play Bots before any game, and for a new game once one is over. Opening
 * it creates nothing, so leaving it leaves nothing behind: Start game
 * creates the game with a bot in every other seat, makes its creator ready
 * and starts it, in one press. Someone who may not start a game is told
 * the host does.
 */
export function PlayBotsEntryPlace(props: FramePlaceProps): JSX.Element {
  const [level, setLevel] = createSignal<BotDifficulty>('medium');
  const levels = () => props.entry?.levels ?? [];
  const selected = () => (levels().includes(level()) ? level() : levels()[0]);
  return (
    <FrameLobbyPage
      {...props}
      screenId="vs-bot"
      dock={
        <Show when={props.canCreate}>
          <EntryDock {...props} level={selected()} />
        </Show>
      }
    >
      <GameSetupMode />
      <GameModeCard
        eyebrow={
          <>
            <Trans>Play against bots</Trans>
            {'\u00a0· '}
            <Text variant="inherit" testId="play-bots-unrated">
              <Trans>Unrated</Trans>
            </Text>
          </>
        }
        title={props.title}
        summary={props.goal}
        dataSet={{ testid: 'play-bots-mode' }}
      />
      <Show when={props.canCreate}>
        <GameOpponentCard
          avatar={<Avatar kind="bot" size="lg" />}
          name={<Trans>Opponent</Trans>}
          line={
            props.quickStart
              ? t`Ready when you are!`
              : t`Set up your side first, then we play.`
          }
          dataSet={{ testid: 'play-bots-opponent' }}
        >
          <Show when={props.quickStart && selected()}>
            {(value) => (
              <ChipGroup
                label={<Trans>Difficulty</Trans>}
                selected={value()}
                onSelect={(key) => setLevel(key)}
                options={levels().map((key) => ({
                  key,
                  label:
                    key === 'easy'
                      ? t`Easy`
                      : key === 'medium'
                        ? t`Medium`
                        : t`Hard`,
                }))}
              />
            )}
          </Show>
        </GameOpponentCard>
      </Show>
      <Show when={!props.canCreate}>
        <Notice>
          <Trans>Waiting for the host to start a game.</Trans>
        </Notice>
      </Show>
      {props.otherGame}
    </FrameLobbyPage>
  );
}
