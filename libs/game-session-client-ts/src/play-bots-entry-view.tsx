import {
  GameSetupMode,
  useSetupGameName,
} from '@libs/spaces-client-ts/game-setup-mode';
import { t } from '@lingui/core/macro';
import {
  GameActivity,
  Playfield,
  PlaySession,
} from '@pkgs/game-ui-client-ts/game-activity';
import { GameCommand } from '@pkgs/game-ui-client-ts/game-command';
import { PreparationStep } from '@pkgs/game-ui-client-ts/game-menu-screen';
import { PlayConditions } from '@pkgs/game-ui-client-ts/game-subject';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { BotDifficulty } from '@pkgs/turn-game-shared-ts/game-rules';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { FrameLobbyPage, FrameNoticesView } from './game-frame-shell';
import type { FramePlaceProps } from './game-session-screen-view';

function EntryCommands(props: {
  readonly level: BotDifficulty | undefined;
  readonly session: FramePlaceProps;
}): JSX.Element {
  const device = useSpaceSessionStatus();
  return (
    <>
      <GameCommand
        intent="start"
        label={<Trans>Start game</Trans>}
        disabled={
          device?.checking === true ||
          device?.readOnly === true ||
          (!props.session.quickStart &&
            (!props.session.previewComplete ||
              props.session.connection === 'needed'))
        }
        run={() => props.session.onStartBots(props.level)}
        dataSet={{ testid: 'game-session-start' }}
      />
      <Show when={!props.session.quickStart}>
        <GameCommand
          intent="randomize"
          label={<Trans>Shuffle</Trans>}
          run={props.session.onRandomSetup}
          dataSet={{ testid: 'game-session-setup-random' }}
        />
      </Show>
      <GameCommand
        intent="change-options"
        label={<Trans>Change options</Trans>}
        run={() =>
          props.session.onChoose({
            operation: 'create',
            mode: 'vs-bot',
            ...(props.level === undefined || props.level === 'medium'
              ? {}
              : { difficulty: props.level }),
          })
        }
        dataSet={{ testid: 'game-session-create' }}
      />
    </>
  );
}

function entryConnection(session: FramePlaceProps) {
  return session.connection === 'needed' &&
    session.quickStart &&
    session.canCreate
    ? 'offline-local'
    : session.connection;
}

function useBotSettings(props: { readonly session: FramePlaceProps }) {
  const [level, setLevel] = createSignal<BotDifficulty>('medium');
  const levels = () => props.session.entry?.levels ?? [];
  const selected = () => (levels().includes(level()) ? level() : levels()[0]);
  const difficulty = () => (
    <Show when={selected()}>
      {(value) => (
        <Choice
          purpose="preference"
          label={<Trans>Difficulty</Trans>}
          value={value()}
          change={setLevel}
          options={levels().map((key) => ({
            key,
            label:
              key === 'easy' ? t`Easy` : key === 'medium' ? t`Medium` : t`Hard`,
          }))}
        />
      )}
    </Show>
  );
  const commands = () => (
    <EntryCommands session={props.session} level={selected()} />
  );
  return { difficulty, commands };
}

function BotBoardSetup(props: {
  session: FramePlaceProps;
  difficulty: JSX.Element;
  commands: JSX.Element;
}): JSX.Element {
  return (
    <GameActivity
      activity="play"
      mode="vs-bot"
      name={props.session.title}
      facts={
        <Phrase purpose="citation" testId="play-bots-mode">
          <Trans>Play against bots</Trans>
        </Phrase>
      }
    >
      <PlaySession
        task="preparation"
        phase={props.session.phase}
        notices={
          <>
            <FrameNoticesView
              beforeGame
              connection={props.session.connection}
              error={props.session.error}
            />
            {props.session.otherGame}
          </>
        }
        status={props.difficulty}
        commands={props.commands}
      >
        <Playfield source="practice">{props.session.setupBoard}</Playfield>
      </PlaySession>
    </GameActivity>
  );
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
  const gameName = useSetupGameName();
  const { difficulty, commands } = useBotSettings(props);
  return (
    <Show
      when={props.session.canCreate && !props.session.quickStart}
      fallback={
        <FrameLobbyPage
          status={props.session.status}
          error={props.session.error}
          phase={props.session.phase}
          connection={entryConnection(props.session)}
          screenId="vs-bot"
          dock={
            <Show when={props.session.canCreate}>
              <PreparationStep task="practice">{commands()}</PreparationStep>
            </Show>
          }
        >
          <PlayConditions
            play="bots"
            phase="entry"
            name={gameName ?? props.session.title}
          />
          <GameSetupMode />
          <Show when={props.session.canCreate}>{difficulty()}</Show>
          <Show when={!props.session.canCreate}>
            <Alert severity="neutral">
              <Trans>Waiting for the host to start a game.</Trans>
            </Alert>
          </Show>
          {props.session.otherGame}
        </FrameLobbyPage>
      }
    >
      <BotBoardSetup
        session={props.session}
        difficulty={difficulty()}
        commands={commands()}
      />
    </Show>
  );
}
