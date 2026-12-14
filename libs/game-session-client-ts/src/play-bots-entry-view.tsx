import { GameSetupMode } from '@libs/spaces-client-ts/game-setup-mode';
import { t } from '@lingui/core/macro';
import { GameCommand } from '@pkgs/game-ui-client-ts/game-command';
import { PreparationStep } from '@pkgs/game-ui-client-ts/game-menu-screen';
import {
  PlayConditions,
  PracticeOpponent,
} from '@pkgs/game-ui-client-ts/game-subject';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { BotDifficulty } from '@pkgs/turn-game-shared-ts/game-rules';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { FrameLobbyPage } from './game-frame-shell';
import type { FramePlaceProps } from './game-session-screen-view';

function EntryDock(props: {
  readonly level: BotDifficulty | undefined;
  readonly session: Pick<
    FramePlaceProps,
    'onChoose' | 'quickStart' | 'onStartBots'
  >;
}): JSX.Element {
  const setUp = () =>
    props.session.onChoose({ operation: 'create', mode: 'vs-bot' });
  return (
    <PreparationStep task="practice">
      <Show
        when={props.session.quickStart}
        fallback={
          <GameCommand
            intent="setup-bots"
            label={<Trans>Set up bot game</Trans>}
            run={setUp}
            dataSet={{ testid: 'game-session-create' }}
          />
        }
      >
        <GameCommand
          intent="start"
          label={<Trans>Start game</Trans>}
          run={() => props.session.onStartBots(props.level)}
          dataSet={{ testid: 'game-session-start' }}
        />
        <GameCommand
          intent="change-options"
          label={<Trans>Change options</Trans>}
          run={setUp}
          dataSet={{ testid: 'game-session-create' }}
        />
      </Show>
    </PreparationStep>
  );
}

function entryConnection(session: FramePlaceProps) {
  return session.connection === 'needed' &&
    session.quickStart &&
    session.canCreate
    ? 'offline-local'
    : session.connection;
}

/**
 * Play Bots before any game, and for a new game once one is over. Opening
 * it creates nothing, so leaving it leaves nothing behind: Start game
 * creates the game with a bot in every other seat, makes its creator ready
 * and starts it, in one press. Someone who may not start a game is told
 * the host does.
 */
export function PlayBotsEntryPlace(props: {
  readonly session: FramePlaceProps;
}): JSX.Element {
  const [level, setLevel] = createSignal<BotDifficulty>('medium');
  const levels = () => props.session.entry?.levels ?? [];
  const selected = () => (levels().includes(level()) ? level() : levels()[0]);
  return (
    <FrameLobbyPage
      status={props.session.status}
      error={props.session.error}
      phase={props.session.phase}
      connection={entryConnection(props.session)}
      screenId="vs-bot"
      dock={
        <Show when={props.session.canCreate}>
          <EntryDock session={props.session} level={selected()} />
        </Show>
      }
    >
      <GameSetupMode />
      <PlayConditions
        play="bots"
        phase="entry"
        name={props.session.title}
        goal={props.session.goal}
      />
      <Show when={props.session.canCreate}>
        <Show when={props.session.quickStart && selected()}>
          {(value) => (
            <Choice
              purpose="preference"
              label={<Trans>Difficulty</Trans>}
              value={value()}
              change={setLevel}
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
        <PracticeOpponent
          opponent="team"
          quickStart={props.session.quickStart}
        />
      </Show>
      <Show when={!props.session.canCreate}>
        <Alert severity="neutral">
          <Trans>Waiting for the host to start a game.</Trans>
        </Alert>
      </Show>
      {props.session.otherGame}
    </FrameLobbyPage>
  );
}
