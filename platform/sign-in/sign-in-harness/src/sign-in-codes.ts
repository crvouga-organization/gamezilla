import { accountOn } from './sign-in-record';
import type { Facts, Judge, Turn } from './sign-in-turn';
import { recoveredBy } from './sign-in-turn';

export const recoveryCodeWorksOnce: Judge = ({ acts, facts }) => {
  const used = new Set(facts.deadCodes);
  for (const { act, worked } of acts) {
    if (act.kind !== 'recover' || act.code === null || !worked) continue;
    if (used.has(act.code))
      return `${String(act.device)} got in with a code that no longer counts`;
    used.add(act.code);
  }
  return null;
};

export const recoveringShutsOut: Judge = (turn) => {
  const { before, after, acts } = turn;
  for (const { act, worked } of acts) {
    const account = worked ? recoveredBy(turn, act) : null;
    if (account === null) continue;
    for (const [hash, owner] of before.stored)
      if (owner === account && after.stored.get(hash) === account)
        return `a sign-in to ${account} outlived the recovery`;
  }
  return null;
};

function retireCodes({ codes, deadCodes }: Facts, account: string): void {
  for (const [code, owner] of codes) if (owner === account) deadCodes.add(code);
}

function removesPasskey(act: Turn['acts'][number]['act']): boolean {
  return act.kind === 'remove' && act.provider === 'passkey';
}

export function rememberCodes({ before, after, acts, facts }: Turn): void {
  for (const { act, worked } of acts) {
    if (!worked) continue;
    if (act.kind === 'recover' && act.code !== null)
      facts.deadCodes.add(act.code);
    const endsCode = removesPasskey(act);
    const account = accountOn(endsCode ? before : after, act.device);
    if (account === null) continue;
    if (endsCode || act.told !== null) retireCodes(facts, account);
    if (act.told !== null) facts.codes.set(act.told, account);
  }
}

export function recoveryCodesTold({
  facts,
}: {
  readonly facts: Facts;
}): readonly string[] {
  return [...facts.codes.keys()];
}
