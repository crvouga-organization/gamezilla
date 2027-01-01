import { afterEach, expect, mock, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { TaskSession } from '@platform/ui-semantic-client/testing';
import { MatchmakingPlayView } from '@product/game-matchmaking-client/matchmaking-screen-view';
import { storyArgs } from '@product/game-matchmaking-client/matchmaking-screen-view.example';
import { MultiplayerSeat } from '@product/game-matchmaking-client/multiplayer-seat';
import { useReportOpponent } from '@product/game-matchmaking-client/use-report-opponent';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  OPPONENT_REPORT_LIMIT,
  OPPONENT_REPORT_TOO_EARLY,
  OPPONENT_REPORT_UNAVAILABLE,
} from '@product/game-matchmaking-shared/match-result-mutations';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { FINISHED, GAME } from './matchmaking-screen-fixture';
import {
  frameFixture,
  MATCH,
  renderMatchFrame,
  VIEWER,
} from './multiplayer-presentation-fixture';

afterEach(cleanup);

const RESULT: MultiplayerGame = {
  ...MATCH,
  id: 'played-match-37',
  outcome: 'draw',
  turn: '',
};

function reportClient(refusal?: string) {
  const sent: { name: string; args: unknown }[] = [];
  const client: MutationClient = {
    query: async () => [],
    drain: async () => {},
    mutate: async (mutation, args) => {
      sent.push({ name: mutation.name, args });
      if (refusal)
        return {
          ok: false,
          failures: [
            { code: refusal, rule: mutation.name, message: 'private detail' },
          ],
        };
      return { ok: true, mutationId: 'received' };
    },
  };
  return { client, sent };
}

type Options = {
  spectator?: boolean;
  offline?: boolean;
  refusal?: string;
  missingId?: boolean;
};

function mountSeat(initial: MultiplayerGame, options: Options) {
  const [game, setGame] = createSignal(initial);
  const [online, setOnline] = createSignal(!options.offline);
  const myId = options.spectator ? 'watcher' : 'alice';
  const safety = mock(async () => {});
  const { client, sent } = reportClient(options.refusal);
  const { clock, timers } = createHarnessClock();
  function Match() {
    const args = storyArgs();
    const report = useReportOpponent(() =>
      options.missingId ? undefined : game().id
    );
    const playing = initial.outcome === 'ongoing';
    return (
      <MatchmakingPlayView
        match={{
          ...args,
          stage: playing ? 'playing' : 'finished',
          game: playing ? GAME : FINISHED,
          get online() {
            return online();
          },
          commands: { ...args.commands, report },
          board: () => (
            <MultiplayerSeat
              onSafety={safety}
              game={game()}
              position={game().fen}
              seatName="Bob"
              side="black"
              own={false}
              near={false}
              viewer={{ ...VIEWER, myId, participant: !options.spectator }}
            />
          ),
        }}
      />
    );
  }
  renderMatchFrame(frameFixture(), () => (
    <ClockProvider clock={clock} timers={timers}>
      <MutationClientContext value={client}>
        <TaskSession>
          <Match />
        </TaskSession>
      </MutationClientContext>
    </ClockProvider>
  ));
  return { safety, sent, setGame, setOnline };
}

async function selectCheating(initial: MultiplayerGame, options: Options = {}) {
  const match = mountSeat(initial, options);
  screen.getByTestId('player-safety-bob').click();
  flush();
  (await screen.findByText('Suspected cheating')).click();
  flush();
  return { ...match, submit: screen.getByTestId('player-safety-submit') };
}

test('an ongoing match directs the player to Report on the result without filing a profile report', async () => {
  const { safety, sent, submit } = await selectCheating(MATCH);
  expect(submit).toBeDisabled();
  expect(screen.getByRole('dialog')).toHaveTextContent(/result.*Report/);
  submit.click();
  expect(sent).toEqual([]);
  expect(safety).not.toHaveBeenCalled();
});

test('a participant sends just the specific match and opponent after confirming', async () => {
  const { safety, sent, submit } = await selectCheating(RESULT);
  expect(submit).toHaveAccessibleName('Send match report');
  expect(screen.getByRole('dialog')).toHaveTextContent(
    'Your report includes this match'
  );
  expect(screen.getByRole('dialog')).not.toHaveTextContent(RESULT.id);
  expect(sent).toEqual([]);
  submit.click();
  submit.click();
  await screen.findByText('Report sent');
  expect(sent).toEqual([
    {
      name: 'reportMultiplayerOpponent',
      args: { gameId: RESULT.id, userId: 'bob' },
    },
  ]);
  expect(safety).not.toHaveBeenCalled();
});

test.each([
  ['spectator', RESULT, /Only players/],
  ['aborted match', { ...RESULT, outcome: 'aborted' }, /match was aborted/],
] as const)(
  'cheating reports are unavailable here for this %s',
  async (kind, game, message) => {
    const { safety, sent, submit } = await selectCheating(game, {
      spectator: kind === 'spectator',
    });
    expect(submit).toBeDisabled();
    expect(screen.getByRole('dialog')).toHaveTextContent(message);
    submit.click();
    expect(sent).toEqual([]);
    expect(safety).not.toHaveBeenCalled();
  }
);

test('a disconnected player can still block without submitting a report', async () => {
  const { safety, sent, submit } = await selectCheating(RESULT, {
    offline: true,
  });
  expect(screen.getByRole('dialog')).toHaveTextContent(
    'Reconnect to report this match'
  );
  expect(submit).toBeDisabled();
  screen.getByText('Block only').click();
  flush();
  screen.getByTestId('player-safety-submit').click();
  await waitFor(() => expect(safety).toHaveBeenCalledWith('bob', 'block'));
  expect(sent).toEqual([]);
});

test.each([
  [OPPONENT_REPORT_LIMIT, 'Try again tomorrow'],
  [OPPONENT_REPORT_TOO_EARLY, 'This result is still being saved'],
  [OPPONENT_REPORT_UNAVAILABLE, 'You can’t report this player'],
] as const)(
  '%s never falls through to a general report',
  async (refusal, message) => {
    const { safety, sent, submit } = await selectCheating(RESULT, { refusal });
    submit.click();
    await waitFor(() =>
      expect(screen.getByRole('dialog')).toHaveTextContent(message)
    );
    expect(screen.getByRole('dialog')).not.toHaveTextContent('private detail');
    expect(screen.queryByText('Report sent')).toBeNull();
    expect(sent).toHaveLength(1);
    expect(safety).not.toHaveBeenCalled();
  }
);

test('a rematch against the same player drops the previous confirmation', async () => {
  const { sent, safety, setGame } = await selectCheating(RESULT);
  setGame({ ...RESULT, id: 'another-match' });
  flush();
  expect(screen.queryByTestId('player-safety-submit')).toBeNull();
  expect(sent).toEqual([]);
  expect(safety).not.toHaveBeenCalled();
});

test('reconnecting enables a report but cancelling it never submits anything', async () => {
  const { sent, safety, setOnline, submit } = await selectCheating(RESULT);
  setOnline(false);
  flush();
  expect(submit).toBeDisabled();
  setOnline(true);
  flush();
  expect(submit).toBeEnabled();
  screen.getByTestId('player-safety-cancel').click();
  flush();
  expect(sent).toEqual([]);
  expect(safety).not.toHaveBeenCalled();
});

test('a missing match ID never sends a placeholder', async () => {
  const { safety, sent, submit } = await selectCheating(RESULT, {
    missingId: true,
  });
  submit.click();
  await waitFor(() =>
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'You can’t report this player'
    )
  );
  expect(sent).toEqual([]);
  expect(safety).not.toHaveBeenCalled();
});
