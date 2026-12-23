import type { Side } from './cast';

export const TIES = [
  'strangers',
  'first asked',
  'second asked',
  'friends',
  'first was declined',
  'second was declined',
  'first blocked',
  'second blocked',
  'both blocked',
] as const;
export type Tie = (typeof TIES)[number];

export type TieChoice =
  | 'ask'
  | 'accept'
  | 'decline'
  | 'cancel'
  | 'remove'
  | 'block'
  | 'unblock';

export type TieOperation = {
  readonly by: Side;
  readonly choice: TieChoice;
  readonly declinedToday: boolean;
};

export type TieShown =
  | 'may ask'
  | 'asked'
  | 'was asked'
  | 'friends'
  | 'blocked'
  | 'hidden';

const OTHER: Readonly<Record<Side, Side>> = {
  first: 'second',
  second: 'first',
};

function afterAsking(
  tie: Tie,
  { by, declinedToday }: TieOperation
): readonly Tie[] {
  const other = OTHER[by];
  if (tie === `${other} asked`) return [tie, 'friends'];
  if (tie !== 'strangers' && tie !== `${other} was declined`) return [tie];
  return declinedToday ? [tie, `${by} asked`] : [`${by} asked`];
}

function afterBlocking(tie: Tie, by: Side): Tie {
  return tie === `${OTHER[by]} blocked` || tie === 'both blocked'
    ? 'both blocked'
    : `${by} blocked`;
}

function afterUnblocking(tie: Tie, by: Side): Tie {
  if (tie === 'both blocked') return `${OTHER[by]} blocked`;
  return tie === `${by} blocked` ? 'strangers' : tie;
}

type Rule = (tie: Tie, operation: TieOperation) => readonly Tie[];

const RULES: Readonly<Record<TieChoice, Rule>> = {
  ask: afterAsking,
  accept: (tie, { by }) => [tie === `${OTHER[by]} asked` ? 'friends' : tie],
  decline: (tie, { by }) => [
    tie === `${OTHER[by]} asked` ? `${OTHER[by]} was declined` : tie,
  ],
  cancel: (tie, { by }) => [tie === `${by} asked` ? 'strangers' : tie],
  remove: (tie) => [tie === 'friends' ? 'strangers' : tie],
  block: (tie, { by }) => [afterBlocking(tie, by)],
  unblock: (tie, { by }) => [afterUnblocking(tie, by)],
};

export function tieAfter(tie: Tie, operation: TieOperation): readonly Tie[] {
  return RULES[operation.choice](tie, operation);
}

export function tieShownTo(tie: Tie, side: Side): readonly TieShown[] {
  const other = OTHER[side];
  if (tie === 'friends') return ['friends'];
  if (tie === `${side} asked`) return ['asked'];
  if (tie === `${other} asked`) return ['was asked'];
  if (tie === `${side} blocked` || tie === 'both blocked') return ['blocked'];
  return tie === `${other} blocked` ? ['hidden', 'may ask'] : ['may ask'];
}
