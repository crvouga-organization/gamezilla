import { assert } from '@platform/assert-shared/singleton';
import type { Message } from '@platform/message-shared/message';
import type {
  LiveRoomPorts,
  LiveRoomRuntime,
} from '@platform/room-shared/runtime';
import { ROOM_ERROR_TYPE, type RoomState } from '@platform/room-shared/types';
import {
  MatchReaction,
  REACTION_INTERVAL_MS,
  REACTION_LIMIT,
  type ReactionBudget,
  type ReactionId,
  type ReactionStore,
  ReactToMatch,
  SIGN_OFF_MS,
} from '@product/game-matchmaking-shared/match-reactions';
import { matchRoomGame } from '@product/game-matchmaking-shared/match-room';
import { stayedPeople } from '@product/game-matchmaking-shared/match-turn-limit';

type Ports = LiveRoomPorts & { readonly reactionStore?: ReactionStore };
type Runtime = LiveRoomRuntime<RoomState, Message, string>;

class MatchReactionTable {
  private players: readonly string[] = [];
  private turn: string | null = null;
  private started = false;
  private signOffUntil = 0;
  private readonly signedOff = new Set<string>();
  private readonly budgets = new Map<string, ReactionBudget>();

  update(state: RoomState, now: number): void {
    assert.defined(state, 'reactions need the authoritative match state');
    const game = matchRoomGame(state);
    if (game === null) {
      this.started = false;
      return;
    }
    this.players = stayedPeople({ ...game, stand_ins: game.stand_ins ?? null });
    if (game.outcome !== 'ongoing') {
      if (this.started && game.outcome !== 'aborted')
        this.signOffUntil = now + SIGN_OFF_MS;
      this.started = false;
      return;
    }
    this.started = true;
    this.turn = game.execution === undefined ? game.turn : null;
  }

  private signOff(player: string, now: number): boolean {
    if (now >= this.signOffUntil || this.signedOff.has(player)) return false;
    this.signedOff.add(player);
    return true;
  }

  private async take(
    player: string,
    now: number,
    store: ReactionStore | undefined
  ): Promise<boolean> {
    if (!this.players.includes(player)) return false;
    if (!this.started) return this.signOff(player, now);
    if (this.turn !== null && this.turn !== player) return false;
    const budget = this.budgets.get(player) ??
      (await store?.read(player)) ?? { count: 0, next: 0 };
    if (budget.count >= REACTION_LIMIT || now < budget.next) {
      this.budgets.set(player, budget);
      return false;
    }
    const next = { count: budget.count + 1, next: now + REACTION_INTERVAL_MS };
    await store?.save(player, next);
    this.budgets.set(player, next);
    return true;
  }

  async react(ports: Ports, player: string, id: ReactionId): Promise<null> {
    try {
      if (await this.take(player, ports.clock.now(), ports.reactionStore))
        ports.broadcast(MatchReaction({ from: player, id }), this.players);
    } catch {
      this.budgets.set(player, { count: REACTION_LIMIT, next: 0 });
    }
    return null;
  }
}

const tables = new WeakMap<Ports['broadcast'], MatchReactionTable>();

export function matchReactionRuntime(
  ports: Ports,
  simulation?: Runtime
): Runtime {
  assert.defined(ports.broadcast, 'match reactions require a room audience');
  const table = tables.get(ports.broadcast) ?? new MatchReactionTable();
  tables.set(ports.broadcast, table);
  return {
    ...simulation,
    stateChanged(state) {
      table.update(state, ports.clock.now());
      simulation?.stateChanged(state);
    },
    dispose() {
      simulation?.dispose();
    },
    receiveSignal(command, identity, actor) {
      if (command.payload.type === ReactToMatch.type) {
        if (identity !== actor.id || !ReactToMatch.is(command.payload))
          return null;
        return table.react(ports, identity, command.payload.payload);
      }
      return simulation === undefined
        ? {
            type: ROOM_ERROR_TYPE.invalidCommand,
            reason: 'unknown match signal',
          }
        : simulation.receiveSignal(command, identity, actor);
    },
  };
}
