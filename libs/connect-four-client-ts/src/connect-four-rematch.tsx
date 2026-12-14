import {
  CONNECT_FOUR_ID,
  type ConnectFour,
  decodeConnectFour,
  dropDisc,
  encodeConnectFour,
  newConnectFour,
  replayConnectFour,
  winningDrops,
} from '@libs/connect-four-shared-ts/connect-four';
import { chooseConnectFourColumn } from '@libs/connect-four-shared-ts/connect-four-bot';
import { connectFourCues } from '@libs/connect-four-shared-ts/connect-four-cues';
import { practiceStart } from '@libs/connect-four-shared-ts/connect-four-practice';
import { t } from '@lingui/core/macro';
import { useTimers } from '@pkgs/clock-client-ts/solid';
import {
  GameActivity,
  Playfield,
  PlaySession,
} from '@pkgs/game-ui-client-ts/game-activity';
import { TurnActions } from '@pkgs/game-ui-client-ts/game-command';
import { Side } from '@pkgs/game-ui-client-ts/participants';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameStudyProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';

import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal } from 'solid-js';
import { ConnectFourBoard } from './connect-four-board';

function useBotReply(
  pending: () => ConnectFour | null,
  place: (before: ConnectFour, column: number) => void
) {
  const timers = useTimers();
  createEffect(pending, (current) => {
    if (!current) return;
    const timer = timers.setTimeout(() => {
      const column = chooseConnectFourColumn(current, 'medium', () => 0);
      if (column !== null) place(current, column);
    }, 420);
    return () => timers.clearTimeout(timer);
  });
}

function usePractice(position: () => string) {
  const port = useGameCuePort();

  const start = createMemo(() => practiceStart(decodeConnectFour(position())));
  const [game, setGame] = createSignal<ConnectFour>(() => start());
  const [hint, setHint] = createSignal<number | null>(null);
  const pending = () => game().result === 0 && game().turn !== start().turn;
  const canPlay = () => game().result === 0 && !pending();
  const changed = () => game().moves.length > start().moves.length;
  function place(before: ConnectFour, column: number) {
    if (before !== game()) return;
    const next = dropDisc(before, column);
    if (!next) return;
    setHint(null);
    setGame(next);
    for (const cue of connectFourCues({
      before: encodeConnectFour(before),
      after: encodeConnectFour(next),
      action: String(column),
      mover: before.turn === start().turn ? 'viewer' : 'opponent',
    }))
      port.play(cue);
    if (next.result !== 0)
      port.play(
        next.result === 3
          ? 'draw'
          : next.result === start().turn
            ? 'win'
            : 'lose'
      );
  }
  useBotReply(() => (pending() ? game() : null), place);
  function reset(undo: boolean) {
    const moves = game().moves;
    const length = Math.max(
      start().moves.length,
      moves.length - (game().turn === start().turn ? 2 : 1)
    );
    setHint(null);
    setGame(undo ? replayConnectFour(moves.slice(0, length)) : start());
  }
  function suggest() {
    if (!canPlay()) return;
    setHint(chooseConnectFourColumn(game(), 'medium', () => 0));
    port.play('puzzle-hint');
  }
  return {
    start,
    game,
    canPlay,
    changed,
    hint,
    suggest,
    reset,
    drop: (column: number) => {
      if (canPlay()) place(game(), column);
    },
  };
}

function status(model: ReturnType<typeof usePractice>): string {
  const game = model.game();
  if (game.result === 3) return t`Draw. The rack is full.`;
  if (game.result !== 0)
    return game.result === model.start().turn
      ? t`You won this line!`
      : t`The bot won. Undo to try a different defense.`;
  if (!model.canPlay()) return t`Bot is thinking…`;
  const hint = model.hint();
  if (hint !== null) {
    if (winningDrops(game).includes(hint))
      return t`Connect four in column ${hint + 1}.`;
    if (winningDrops(game, game.turn === 1 ? 2 : 1).includes(hint))
      return t`Block the threat in column ${hint + 1}.`;
    return t`Try column ${hint + 1}.`;
  }
  return game.turn === 1
    ? t`Your turn · Red circle`
    : t`Your turn · Yellow diamond`;
}

export function ConnectFourRematch(props: GameStudyProps): JSX.Element {
  const model = usePractice(
    () => props.position ?? encodeConnectFour(newConnectFour())
  );

  const startMove = () => model.start().moves.length + 1;
  return (
    <GameActivity
      activity="practice"
      startMove={startMove()}
      review={props.onExit}
    >
      <PlaySession
        task="practice"
        status={<PracticeStatus model={model} />}
        commands={<PracticeActions model={model} />}
      >
        <Playfield source="practice">
          <ConnectFourBoard
            position={encodeConnectFour(model.game())}
            interactive={model.canPlay()}
            testId="rematch-board"
            onDrop={model.drop}
            suggested={model.hint()?.toString()}
          />
        </Playfield>
      </PlaySession>
    </GameActivity>
  );
}

function PracticeActions(props: { model: ReturnType<typeof usePractice> }) {
  return (
    <TurnActions
      scope="practice"
      name={t`Practice controls`}
      operations={[
        {
          id: 'hint',
          intent: 'suggest-move',
          label: t`Hint`,
          testId: 'rematch-hint',
          run: props.model.suggest,
          enabled: props.model.canPlay(),
        },
        {
          id: 'undo',
          intent: 'undo',
          label: t`Undo`,
          testId: 'rematch-undo',
          run: () => props.model.reset(true),
          enabled: props.model.changed(),
        },
        {
          id: 'restart',
          intent: 'restart',
          label: t`Restart`,
          testId: 'rematch-restart',
          run: () => props.model.reset(false),
          enabled: props.model.changed(),
        },
      ]}
    />
  );
}

function PracticeStatus(props: { model: ReturnType<typeof usePractice> }) {
  return (
    <Section purpose="turn">
      <Side
        player={{
          gameId: CONNECT_FOUR_ID,
          side: props.model.start().turn === 1 ? 'white' : 'black',
        }}
      />
      <Narrative purpose="instruction">{status(props.model)}</Narrative>
    </Section>
  );
}
