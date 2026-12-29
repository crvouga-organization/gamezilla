import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  FRAME_NO_NEXT,
  FRAME_NO_PLAY,
} from '@product/game-session-client/game-frame-empty';
import type {
  FramePlaySeat,
  FrameRecord,
  FrameSeatChoices,
  FrameSetup,
  FrameSetupSeat,
  FrameStatus,
} from '@product/game-session-client/game-frame-view-types';
import type { GameSessionScreenViewProps } from '@product/game-session-client/game-session-screen-view';
import { PlayBotsScreenView } from '@product/game-session-client/play-bots-screen-view';
import { PlayFriendScreenView } from '@product/game-session-client/play-friend-screen-view';
import { GameVisit, VisitSession } from '@product/space-ui-client/testing';
import { createMemo, Show } from 'solid-js';

export function playSeat(
  side: GameSide,
  name: string,
  over: Partial<FramePlaySeat> = {}
): FramePlaySeat {
  return {
    side,
    sideLabel: `${name}'s side`,
    holder: { kind: 'person', person: `${name}-id` },
    plainName: name,
    participant: { gameId: 'race', side: 'white' as const },
    clock: null,
    stat: null,
    state: null,
    standIn: false,
    committed: false,
    choosing: false,
    facts: [],
    deciding: false,
    reclaim: false,
    ...over,
  };
}

export const HOST_CHOICES: FrameSeatChoices = {
  localPlayers: true,
  bots: true,
  difficulties: [],
  difficulty: undefined,
  invitees: [
    { person: 'avery-id', plainName: 'avery', disabled: true },
    { person: 'jordan-id', plainName: 'jordan', disabled: false },
  ],
};

export function setupSeat(
  side: GameSide,
  holder: FrameSetupSeat['holder'],
  plainName: string,
  over: Partial<FrameSetupSeat> = {}
): FrameSetupSeat {
  return {
    side,
    sideLabel: side === 'white' ? 'First side' : 'Second side',
    holder,
    plainName,
    participant: { gameId: 'race', side },
    clock: null,
    host: false,
    visiting: false,
    own: false,
    ready: false,
    invitation: null,
    canSit: false,
    canLeave: false,
    choices: null,
    ...over,
  };
}

export function hostSetup(over: Partial<FrameSetup> = {}): FrameSetup {
  return {
    viewerNotice: null,
    takeSeat: null,
    seats: [
      setupSeat('white', { kind: 'person', person: 'avery-id' }, 'avery', {
        host: true,
        own: true,
        ready: true,
        canLeave: true,
        choices: HOST_CHOICES,
      }),
      setupSeat('black', { kind: 'bot', level: 'medium' }, 'Bot (medium)', {
        ready: true,
        choices: {
          ...HOST_CHOICES,
          difficulties: ['easy', 'medium', 'hard'],
          difficulty: 'medium',
        },
      }),
    ],
    options: null,
    start: {
      reason: null,
      hostStarts: false,
      readiness: { ready: true, blocked: false },
      canStart: true,
    },
    ...over,
  };
}

export function status(over: Partial<FrameStatus> = {}): FrameStatus {
  return {
    lineup: 'First side: avery. Second side: jordan.',
    description: 'First side to move.',
    plainTurn: true,
    actor: 'viewer',
    ready: false,
    sending: false,
    minutes: 0,
    increment: 0,
    ...over,
  };
}

export function record(
  moves: readonly string[],
  over: Partial<FrameRecord> = {}
): FrameRecord {
  return {
    earlier: [],
    selection: 'live',
    turns: true,
    moves,
    perTurn: 2,
    movers: [],
    displayedPly: moves.length,
    error: '',
    history: true,
    ...over,
  };
}

const resolved = async (): Promise<void> => undefined;

export function frameProps(
  over: Partial<GameSessionScreenViewProps> = {}
): GameSessionScreenViewProps {
  return {
    title: 'Counting race',
    phase: 'active',
    viewerSide: 'white',
    watchers: 0,
    connection: 'online',
    error: '',
    stopped: false,
    status: status(),
    canCreate: true,
    sides: ['white', 'black'],
    opponents: null,
    setup: null,
    table: {
      shape: 'strip',
      near: playSeat('white', 'avery', { deciding: true }),
      others: [playSeat('black', 'jordan')],
    },
    play: { ...FRAME_NO_PLAY, canOfferDraw: true, canResign: true },
    result: null,
    next: FRAME_NO_NEXT,
    record: record(['1', '2', '3']),
    board: <Observation testId="story-board" subject="result" />,
    quickStart: true,
    onChoose: resolved,
    onReady: resolved,
    onStartBots: resolved,
    onChallenge: resolved,
    onRandomSetup: resolved,
    onChooseSetup: resolved,
    onBack: () => undefined,
    onSeek: () => undefined,
    onReturnLive: () => undefined,
    onSelectRecord: () => undefined,
    onOpenHistory: () => undefined,
    ...over,
  };
}

export function setupProps(
  over: Partial<GameSessionScreenViewProps> = {}
): GameSessionScreenViewProps {
  return frameProps({
    phase: 'configuring',
    status: status({ description: 'Ready to start.', actor: 'none' }),
    setup: hostSetup(),
    play: { ...FRAME_NO_PLAY, canCancel: true },
    record: record([]),
    ...over,
  });
}

const SCREEN_VIEWS = {
  'vs-human': PlayFriendScreenView,
  'vs-bot': PlayBotsScreenView,
};

type Scenario = {
  readonly session: () => GameSessionScreenViewProps;
  readonly mode: keyof typeof SCREEN_VIEWS;
};

export function FrameScenario(input: Scenario) {
  const View = SCREEN_VIEWS[input.mode];
  const state = createMemo(input.session);
  return (
    <View
      onSeek={state().onSeek}
      onReturnLive={state().onReturnLive}
      onSelectRecord={state().onSelectRecord}
      onOpenHistory={state().onOpenHistory}
      onReviewing={state().onReviewing}
      title={state().title}
      goal={state().goal}
      onShare={state().onShare}
      entry={state().entry}
      ruleReminder={state().ruleReminder}
      otherGame={state().otherGame}
      denial={state().denial}
      gameKey={state().gameKey}
      phase={state().phase}
      viewerSide={state().viewerSide}
      watchers={state().watchers}
      connection={state().connection}
      error={state().error}
      stopped={state().stopped}
      onReopen={state().onReopen}
      status={state().status}
      canCreate={state().canCreate}
      quickStart={state().quickStart}
      sides={state().sides}
      opponents={state().opponents}
      setup={state().setup}
      waiting={state().waiting}
      table={state().table}
      play={state().play}
      playSetup={state().playSetup}
      result={state().result}
      next={state().next}
      record={state().record}
      companion={state().companion}
      companionReview={state().companionReview}
      board={state().board}
      canFlip={state().canFlip}
      setupBoard={state().setupBoard}
      playfield={state().playfield}
      boardState={state().boardState}
      people={state().people}
      onChoose={state().onChoose}
      onReady={state().onReady}
      onStartBots={state().onStartBots}
      onChallenge={state().onChallenge}
      onRandomSetup={state().onRandomSetup}
      onChooseSetup={state().onChooseSetup}
      onBack={state().onBack}
      onLearn={state().onLearn}
      confirm={state().confirm}
    />
  );
}

type FrameSpace =
  | boolean
  | 'mirror'
  | {
      readonly access: 'active' | 'mirror';
      readonly paused?: () => boolean;
      readonly frame?: FramePort;
      readonly bar?: boolean;
    };

export function mountFrame(
  props: () => GameSessionScreenViewProps,
  width: 390 | 1440 = 390,
  mode: keyof typeof SCREEN_VIEWS = 'vs-human',
  inSpace: FrameSpace = false
) {
  const time = createHarnessClock();
  const access =
    typeof inSpace === 'object'
      ? inSpace.access
      : inSpace === 'mirror'
        ? 'mirror'
        : 'active';
  const paused = typeof inSpace === 'object' ? inSpace.paused : undefined;
  const frame = typeof inSpace === 'object' ? inSpace.frame : undefined;
  const bar = typeof inSpace === 'object' && inSpace.bar === true;

  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers} frame={frame}>
      <TaskContext viewport={{ width, height: width === 390 ? 844 : 900 }}>
        <Show
          when={inSpace !== false}
          fallback={<FrameScenario session={props} mode={mode} />}
        >
          <VisitSession access={access} paused={paused?.() === true}>
            <Show
              when={bar}
              fallback={<FrameScenario session={props} mode={mode} />}
            >
              <GameVisit back={() => undefined}>
                <FrameScenario session={props} mode={mode} />
              </GameVisit>
            </Show>
          </VisitSession>
        </Show>
      </TaskContext>
    </ClockProvider>
  ));
  return Object.assign(view, { clock: time.clock });
}
