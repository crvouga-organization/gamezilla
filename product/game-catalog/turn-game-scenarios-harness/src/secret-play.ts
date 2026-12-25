import type {
  DealtHandsRules,
  GameCommitments,
  GameRules,
  GameSetups,
  GameSide,
  HandsResolution,
  PlayedPosition,
} from '@platform/turn-game-shared/game-rules';
import { chosen, drawsFrom } from '@product/game-scenarios-harness/draws';

export type Secret = GameSetups | string | null;

export type Situation = {
  readonly position: string;
  readonly secret: Secret;
  readonly actions: readonly string[];
};

export type Result = {
  readonly action: string;
  readonly secret: Secret;
};

export type Performed = PlayedPosition & Result;

const TOGETHER = '|';

export function together(commitments: readonly string[]): string {
  return commitments.join(TOGETHER);
}

export function apart(proposal: string): readonly string[] {
  return proposal.split(TOGETHER);
}

export function dealSecret(
  rules: GameRules,
  position: string,
  pick: number
): Secret {
  const draws = drawsFrom(pick);
  if (rules.hands !== undefined) return rules.hands.deal(position, draws);
  if (rules.setup === undefined) return null;
  return {
    white: rules.setup.random(draws, position),
    black: rules.setup.random(draws, position),
  };
}

function committed(
  hands: DealtHandsRules,
  position: string,
  proposal: string,
  hidden: string
): HandsResolution | null {
  const { commit } = hands;
  const sides = commit?.sides(position) ?? [];
  if (commit === undefined || sides.length === 0) return null;
  const wanted = apart(proposal);
  const commitments: GameCommitments = Object.fromEntries(
    sides.flatMap((side, index) => {
      const answer = commit.accept(
        position,
        side,
        hands.hand(hidden, side),
        wanted[index] ?? ''
      );
      return 'commitment' in answer ? [[side, answer.commitment]] : [];
    })
  );
  return sides.every((side) => commitments[side] !== undefined)
    ? commit.resolve(position, commitments, hidden)
    : { refusal: 'a side has not committed' };
}

function resolved(
  { hands, setup }: GameRules,
  { position, secret }: Situation,
  proposal: string
): Result | null {
  if (setup !== undefined && secret !== null && typeof secret === 'object') {
    const action = setup.resolve(position, proposal, secret);
    return action === null ? null : { action, secret };
  }
  if (hands === undefined || typeof secret !== 'string')
    return { action: proposal, secret };
  const answer =
    committed(hands, position, proposal, secret) ??
    hands.resolve(position, proposal, secret);
  return 'refusal' in answer
    ? null
    : { action: answer.action, secret: answer.hidden };
}

export function performed(
  rules: GameRules,
  situation: Situation,
  proposal: string
): Performed | null {
  const result = resolved(rules, situation, proposal);
  if (result === null) return null;
  const played = rules.play(
    situation.position,
    result.action,
    '',
    situation.actions
  );
  return played === null ? null : { ...played, ...result };
}

export function offersIn(
  rules: GameRules,
  { position, secret }: Situation,
  side: GameSide
): readonly string[] {
  const { hands } = rules;
  if (hands === undefined || typeof secret !== 'string')
    return rules.legal(position);
  const offersTo = (owner: GameSide): readonly string[] =>
    hands.proposals(position, hands.hand(secret, owner));
  const sides = hands.commit?.sides(position) ?? [];
  if (sides.length === 0) return offersTo(side);
  const each = sides.map(offersTo);
  return (each[0] ?? []).map((_, index) =>
    together(each.map((offers) => chosen(offers, index)))
  );
}
