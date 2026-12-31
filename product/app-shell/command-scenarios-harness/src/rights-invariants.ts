import type { Verdict } from '@product/product-server-harness/product-server';
import { rightFor } from '@product/product-server-harness/rights';
import type { Case, CommandInvariant, Evidence } from './cases';
import {
  atEveryMoment,
  effectsOfOne,
  firstProblem,
  REFUSAL_NOTICES,
  toldOf,
} from './cases';
import { isAlone } from './moments';

const RIGHTS = {
  timing: 'step',
  domain: 'auth',
  needs: ['virtualTime'],
} as const;

const isRefusedFor = (
  verdict: Verdict | null,
  codes: readonly string[]
): boolean =>
  verdict !== null &&
  verdict.status === 'rejected' &&
  verdict.code !== null &&
  codes.includes(verdict.code);

export const OTHERS_DECIDE: ReadonlyMap<
  string,
  { readonly right: string; readonly reason: string }
> = new Map([
  [
    'addSpaceUser',
    {
      right: 'spaces:invite-user',
      reason:
        'The other person decides in the privacy settings who may add them to a space.',
    },
  ],
]);

function isUpToSomebodyElse(command: string, told: string): boolean {
  const exception = OTHERS_DECIDE.get(command);
  return exception !== undefined && told.includes(exception.right);
}

const isForbidden = ({ moment, decision }: Case): boolean =>
  moment.kind === 'saves' && decision.answer === 'no';

function takenAnyway({ moment, isApplied, told, decision }: Case): Evidence {
  const { who, rule } = decision;
  const effects = effectsOfOne(moment);
  const isTaken = (isApplied && rule !== 'role') || effects.length > 0;
  return isTaken
    ? `${who} may do this, but it was ${told}: ${toldOf(effects) || 'no change'}`
    : null;
}

const effectWithoutTheRight = (found: Case): Evidence =>
  isForbidden(found) && found.decision.rule !== 'proof'
    ? takenAnyway(found)
    : null;

const effectWithoutProof = (found: Case): Evidence =>
  isForbidden(found) && found.decision.rule === 'proof'
    ? takenAnyway(found)
    : null;

function wrongReason(found: Case): Evidence {
  const { envelope, verdict, answer, decision, told } = found;
  const { rule, who, refusals } = decision;
  if (!isForbidden(found) || rule === 'role' || answer.status >= 500)
    return null;
  if (rule === 'account')
    return answer.status === 401
      ? null
      : `${who} may do this, but the answer was ${told}`;
  const { name } = rightFor(envelope.name);
  const isTold = isRefusedFor(verdict, refusals) && told.includes(name);
  return isTold || !found.isValid
    ? null
    : `the answer should say ${refusals.join(' or ')} for ${name}, but was ${told}`;
}

const isDecidedByTheState = ({ moment, envelope, isLeaving }: Case): boolean =>
  !isAlone(moment) &&
  (isLeaving || rightFor(envelope.name).crowd === 'everybody');

function turnedAway(found: Case): Evidence {
  const { moment, envelope, verdict, answer, decision, told } = found;
  if (moment.kind !== 'saves' || decision.answer !== 'yes' || found.isModified)
    return null;
  if (isUpToSomebodyElse(envelope.name, told) || isDecidedByTheState(found))
    return null;
  return (answer.status === 401 && !found.isLeaving) ||
    isRefusedFor(verdict, decision.refusals)
    ? `this person may do this, but was told ${told}`
    : null;
}

export const RIGHTS_INVARIANTS: readonly CommandInvariant[] = [
  REFUSAL_NOTICES,
  {
    ...RIGHTS,
    id: 'commands.only-the-entitled-have-an-effect',
    contract:
      'Somebody without the right that a command needs, or who is not the person the thing belongs to, changes nothing by sending it.',
    guarantee: 'safety',
    scope: 'every command, sent by every kind of person',
    severity: 'critical',
    evidence: 'who sent the command, who may send it and what changed',
    basis: 'product/billing/specs/access.dmn',
    trust: 'proven',
    ...atEveryMoment('somebody without the right has an effect', (moment) =>
      firstProblem(moment, effectWithoutTheRight)
    ),
  },
  {
    ...RIGHTS,
    id: 'commands.private-requests-need-a-recent-proof',
    contract:
      'Deleting the account and asking for a copy of all personal data need a sign-in that is less than ten minutes old.',
    guarantee: 'safety',
    scope: 'account deletion and personal data export',
    severity: 'critical',
    evidence: 'the answer and what changed',
    basis: 'product/profile/specs/privacy-access.dmn',
    trust: 'proven',
    ...atEveryMoment('an old sign-in was enough', (moment) =>
      firstProblem(moment, effectWithoutProof)
    ),
  },
  {
    ...RIGHTS,
    id: 'commands.the-refused-hear-why',
    contract:
      'Whoever lacks the right hears the reason that the decision table gives: an account is needed, this person may not do it, or the sign-in is too old.',
    guarantee: 'safety',
    scope: 'every command that needs a right',
    severity: 'medium',
    evidence: 'the expected reason and the answer',
    basis: 'product/billing/specs/access.dmn',
    trust: 'proven',
    ...atEveryMoment('the refusal gives another reason', (moment) =>
      firstProblem(moment, wrongReason)
    ),
  },
  {
    ...RIGHTS,
    id: 'commands.the-entitled-are-not-turned-away',
    contract:
      'Whoever has the right and owns the thing is never told that an account, a right or a new sign-in is missing.',
    guarantee: 'safety',
    scope: 'every command as the app sends it, by a person who may send it',
    severity: 'high',
    evidence: 'the answer to somebody who has the right',
    basis: 'product/billing/specs/access.dmn',
    trust: 'proven',
    ...atEveryMoment('somebody with the right was turned away', (moment) =>
      firstProblem(moment, turnedAway)
    ),
  },
];
