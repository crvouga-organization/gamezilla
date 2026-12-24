import { simulationRoomCourt } from '@product/game-session-harness/simulation-room-fixture';
import { pongPositionCodec } from '@product/pong-shared/pong-game';
import { present } from '@platform/assert-shared/present';
import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type { PongNetwork } from './pong-network-system';

const BASIS = {
  scope: 'both players, the spectator and the room',
  basis: 'product/games/pong/specs/pong-shared-control.feature',
  needs: ['virtualTime'],
  trust: 'proven',
  severity: 'high',
} as const;

function checkPlay({ interruption, errors }: PongNetwork): void {
  if (errors.length > 0)
    throw new BrokenContract('the court failed to render', errors.join(', '));
  if (interruption !== null) {
    const { before, offline, paused, id } = interruption;
    if (
      before !== offline ||
      paused.length !== 2 ||
      paused.some((value) => value !== (id !== 'carol'))
    )
      throw new BrokenContract(
        'only losing a player pauses play, and a disconnected screen stays still',
        JSON.stringify(interruption)
      );
  }
}

function checkScores({ history }: PongNetwork): void {
  for (const [owner, states] of history)
    for (const [index, state] of states.entries()) {
      if (index === 0) continue;
      const prior = present(states[index - 1], 'the preceding court');
      if (
        state.score.left < prior.score.left ||
        state.score.right < prior.score.right
      )
        throw new BrokenContract(
          'a score went backwards',
          JSON.stringify([
            owner,
            index,
            state.score,
            prior.score,
            prior.ball,
            state.ball,
          ])
        );
    }
}

export const PONG_NETWORK_INVARIANTS: readonly SystemInvariant<PongNetwork>[] =
  [
    {
      ...BASIS,
      id: 'pong-room.interruptions',
      contract:
        'Scores never decrease. A missing player pauses the court, a missing spectator does not, and disconnected devices keep their last view.',
      domain: 'multiplayer',
      guarantee: 'safety',
      timing: 'step',
      evidence:
        'the interrupted device, both pause indicators and the score history',
      check: ({ surface, timeline }) => {
        const command = timeline.at(-1);
        if (
          command?.action === 'interruptPongConnection' &&
          surface.interruption?.id !== command.args[0]
        )
          throw new BrokenContract(
            'a lost connection was not observed',
            JSON.stringify(command.args)
          );
        checkPlay(surface);
        checkScores(surface);
      },
    },
    {
      ...BASIS,
      id: 'pong-room.recovery',
      contract:
        'After recovery everyone sees the same paused court and both chosen paddle positions. Unauthorized and late inputs stay refused.',
      domain: 'recovery',
      guarantee: 'recovery',
      timing: 'settled',
      evidence:
        'the room position, input acknowledgements and each displayed court',
      check: async ({ surface: { kit, views }, timeline }) => {
        const committed = await kit.server.readCommittedState();
        const authority = present(
          simulationRoomCourt(committed),
          'the recovered court'
        );
        const state = pongPositionCodec.decode(authority.position);
        if (
          state?.paddles.left.y !== 240 ||
          state.paddles.right.y !== 560 ||
          views.size !== 3 ||
          [...views.values()].some(
            (view) =>
              view.stale || !view.paused || view.position !== authority.position
          )
        )
          throw new BrokenContract(
            'the recovered court does not match the controls',
            JSON.stringify([...views])
          );
        if (
          (authority.execution.acknowledged['white'] ?? 0) >= 9000 ||
          (timeline.some(({ action }) => action === 'challengePongInput') &&
            present(
              kit.clients.get('carol'),
              'the spectator'
            ).lastRejection() === null)
        )
          throw new BrokenContract(
            'a forged or late input was not refused',
            JSON.stringify(authority.execution.acknowledged)
          );
      },
    },
  ];
