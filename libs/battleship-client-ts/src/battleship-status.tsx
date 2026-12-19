import {
  type BattleshipPosition,
  parseRound,
  strongestShot,
} from '@libs/battleship-shared-ts/battleship-position';
import { t } from '@lingui/core/macro';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { shotSentence, sideName, turnSentence } from './battleship-copy';

function ownTurn(): string {
  return t`Your turn.`;
}
function otherTurn(
  turn: GameSide,
  nameOf: (side: GameSide) => string | null
): string {
  const name = nameOf(turn);
  if (name !== null) return t`${name} to fire.`;
  return turn === 'white' ? t`Blue to fire.` : t`Red to fire.`;
}

export function statusText(
  battle: BattleshipPosition,
  viewer: GameSide | null,
  nameOf: (side: GameSide) => string | null = () => null
): string {
  const { turn, winner } = battle;
  const named = (side: GameSide): string => nameOf(side) ?? sideName(side);
  const action = battle.actions.at(-1);
  const shot = action === undefined ? null : strongestShot(action);
  if (shot === null)
    return turnSentence({ turn, winner, viewer, nameOf: named });

  const shooter: GameSide =
    battle.lastMover ?? (battle.actions.length % 2 === 1 ? 'white' : 'black');
  const actor = shooter === viewer ? null : named(shooter);
  const fired = shotSentence(shot, actor);
  if (winner === null)
    return ongoingStatus(battle, viewer, { fired, actor }, nameOf);
  return `${fired} ${turnSentence({ turn, winner, viewer, nameOf: named })}`;
}

function ongoingStatus(
  battle: BattleshipPosition,
  viewer: GameSide | null,
  { fired, actor }: { fired: string; actor: string | null },
  nameOf: (side: GameSide) => string | null
): string {
  const { turn } = battle;
  const action = battle.actions.at(-1);
  const next =
    viewer === turn
      ? battle.lastMover === turn
        ? t`Go again.`
        : ownTurn()
      : otherTurn(turn, nameOf);
  const round = action ? parseRound(action) : null;
  if (round && round.round !== 'single') {
    const hits = round.shots.filter((s) => s.outcome !== 'miss').length;
    const total = round.shots.length;
    const sunk = round.shots.filter((s) => s.outcome === 'sunk').length;
    const result =
      actor === null
        ? t`You hit ${hits}/${total}`
        : t`${actor} hit ${hits}/${total}`;
    return sunk ? t`${result} · ${sunk} sunk. ${next}` : t`${result}. ${next}`;
  }
  return `${fired} ${next}`;
}
