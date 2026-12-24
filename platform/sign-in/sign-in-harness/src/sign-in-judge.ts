import {
  AUTH_EMAIL_LINK_TTL_MS,
  AUTH_PENDING_LINK_TTL_MS,
  AUTH_SESSION_TTL_MS,
} from '@platform/sign-in-inhouse-shared/auth-constants';
import type { Act, ActKind, Method, Snapshot } from './sign-in-record';
import { accountOn, methodsOf } from './sign-in-record';

export type SignInRule =
  | 'only-proven-accounts-open'
  | 'methods-join-with-proof'
  | 'method-keeps-its-account'
  | 'methods-are-kept'
  | 'one-method-per-provider'
  | 'last-method-stays'
  | 'accounts-are-whole'
  | 'ended-stays-ended'
  | 'sign-in-lapses'
  | 'sign-in-lasts'
  | 'sign-out-is-kept'
  | 'signed-out-everywhere'
  | 'connecting-replaces'
  | 'ending-at-apple'
  | 'repeated-notice'
  | 'link-works-once'
  | 'link-in-time'
  | 'question-in-time'
  | 'link-reaches-its-mailbox'
  | 'trouble-fails-plainly'
  | 'answers-follow-the-rules';

type Breach = {
  readonly claim: string | null;
  readonly evidence: string;
};

export type Facts = {
  readonly tokens: Set<string>;
  readonly startedAt: Map<string, number>;
  readonly signedOut: Set<string>;
  readonly mailedAt: Map<string, number>;
  readonly mailsUsed: Set<string>;
  readonly askedAt: Map<string, number>;
  readonly forwarding: Map<string, boolean>;
  readonly broken: Map<SignInRule, Breach>;
};

export type Performed = { readonly act: Act; readonly worked: boolean };

export type Turn = {
  readonly before: Snapshot;
  readonly after: Snapshot;
  readonly acts: readonly Performed[];
  readonly facts: Facts;
};

type Judge = (turn: Turn) => string | Breach | null;

function accountsUsed(
  { before, after }: Turn,
  device: string | null
): readonly string[] {
  return [accountOn(before, device), accountOn(after, device)].flatMap(
    (account) => (account === null ? [] : [account])
  );
}

function someAct(
  { acts }: Turn,
  kinds: readonly ActKind[],
  matches: (act: Act) => boolean
): boolean {
  return acts.some(({ act }) => kinds.includes(act.kind) && matches(act));
}

function owners(turn: Turn, key: string): readonly string[] {
  const { before, after, acts } = turn;
  const provider = key.slice(0, key.indexOf('|'));
  return [
    ...[before, after].flatMap(({ methods }) => {
      const method = methods.get(key);
      return method === undefined ? [] : [method.account];
    }),
    ...acts
      .filter(({ act }) => act.kind === 'remove' && act.provider === provider)
      .flatMap(({ act }) => accountsUsed(turn, act.device)),
  ];
}

function mayLeave(turn: Turn, method: Method): boolean {
  const usedBy = ({ device }: Act) =>
    accountsUsed(turn, device).includes(method.account);
  return (
    someAct(
      turn,
      ['remove'],
      (act) => act.provider === method.provider && usedBy(act)
    ) ||
    someAct(turn, ['erase'], usedBy) ||
    someAct(
      turn,
      ['apple-account-deleted'],
      ({ proves }) => proves === method.key
    )
  );
}

function holdersOf(
  { acts, after }: Turn,
  device: string,
  token: string
): readonly string[] {
  return acts.reduce<readonly string[]>(
    (holders) => {
      const thief = holders.at(-1);
      const from = acts.find(
        ({ act }) => act.kind === 'steal' && act.device === thief
      )?.act.from;
      return from === undefined ||
        from === null ||
        after.held.get(from) !== token
        ? holders
        : [...holders, from];
    },
    [device]
  );
}

function proved(turn: Turn, device: string, account: string): boolean {
  return turn.acts.some(({ act }) => {
    if (act.device !== device) return false;
    if (act.kind === 'connect' && accountOn(turn.before, device) === account)
      return true;
    const key = act.kind === 'separate' ? act.joins : act.proves;
    return key !== null && owners(turn, key).includes(account);
  });
}

const onlyProvenAccountsOpen: Judge = (turn) => {
  const { before, after } = turn;
  for (const [device, token] of after.held) {
    const account = token === null ? undefined : after.open.get(token);
    if (token === null || account === undefined || before.open.has(token))
      continue;
    if (
      !holdersOf(turn, device, token).some((one) => proved(turn, one, account))
    )
      return `${device} got into ${account} without proving it`;
  }
  return null;
};

function matchesVerifiedMethod(turn: Turn, method: Method): boolean {
  if (!method.verified || method.hidden || method.email === null) return false;
  return [turn.before, turn.after]
    .flatMap((snapshot) => methodsOf(snapshot, method.account))
    .some(
      (other) =>
        other.key !== method.key &&
        other.verified &&
        !other.hidden &&
        other.email === method.email
    );
}

function mayFound({ kind, joins, proves }: Act, { key }: Method): boolean {
  return proves === key || (kind === 'separate' && joins === key);
}

function joinedWithProof(turn: Turn, act: Act, method: Method): boolean {
  if (act.proves === method.key)
    return (
      matchesVerifiedMethod(turn, method) ||
      (act.kind === 'connect' &&
        accountOn(turn.before, act.device) === method.account)
    );
  return (
    act.joins === method.key &&
    act.kind !== 'separate' &&
    act.proves !== null &&
    owners(turn, act.proves).includes(method.account)
  );
}

const methodsJoinWithProof: Judge = (turn) => {
  const { before, after, acts } = turn;
  const founded = new Set(before.accounts);
  for (const method of after.methods.values()) {
    if (before.methods.get(method.key)?.account === method.account) continue;
    if (acts.some(({ act }) => joinedWithProof(turn, act, method))) continue;
    if (
      founded.has(method.account) ||
      !acts.some(({ act }) => mayFound(act, method))
    )
      return `${method.key} joined ${method.account}`;
    founded.add(method.account);
  }
  return null;
};

const methodKeepsItsAccount: Judge = (turn) => {
  for (const method of turn.before.methods.values()) {
    const now = turn.after.methods.get(method.key);
    if (now === undefined || now.account === method.account) continue;
    if (!mayLeave(turn, method))
      return `${method.key} moved from ${method.account} to ${now.account}`;
  }
  return null;
};

const methodsAreKept: Judge = (turn) => {
  for (const method of turn.before.methods.values())
    if (!turn.after.methods.has(method.key) && !mayLeave(turn, method))
      return `${method.key} left ${method.account}`;
  return null;
};

const oneMethodPerProvider: Judge = ({ after }) => {
  const seen = new Set<string>();
  for (const { provider, account } of after.methods.values()) {
    const place = `${account} at ${provider}`;
    if (seen.has(place)) return `${place} has two sign-in methods`;
    seen.add(place);
  }
  return null;
};

const lastMethodStays: Judge = (turn) => {
  for (const { account } of turn.before.methods.values()) {
    if (methodsOf(turn.after, account).length > 0) continue;
    const gone = someAct(
      turn,
      ['erase', 'apple-account-deleted'],
      ({ device, proves }) =>
        accountsUsed(turn, device).includes(account) ||
        (proves !== null && owners(turn, proves).includes(account))
    );
    if (!gone) return `${account} has no sign-in method left`;
  }
  return null;
};

const accountsAreWhole: Judge = ({ before, after }) => {
  for (const { key, account } of after.methods.values())
    if (!after.accounts.has(account))
      return {
        claim: 'Every sign-in method belongs to an account that exists.',
        evidence: `${key} belongs to ${account}, which does not exist`,
      };
  for (const account of after.stored.values()) {
    if (!after.accounts.has(account))
      return {
        claim: 'Every sign-in belongs to an account that exists.',
        evidence: `one belongs to ${account}, which does not exist`,
      };
    if (methodsOf(after, account).length === 0)
      return {
        claim: 'Every stored sign-in has a way back into its account.',
        evidence: `session for ${account}, who has no way to sign in`,
      };
  }
  for (const account of after.accounts)
    if (!before.accounts.has(account) && methodsOf(after, account).length === 0)
      return {
        claim: 'Every new account has a sign-in method.',
        evidence: `${account} has none`,
      };
  return null;
};

const endedStaysEnded: Judge = ({ before, after, facts }) => {
  for (const [token, account] of after.open)
    if (facts.startedAt.has(token) && !before.open.has(token))
      return `a sign-in to ${account} that had ended works again`;
  return null;
};

const signInLapses: Judge = ({ after, facts }) => {
  for (const [token, account] of after.open) {
    const startedAt = facts.startedAt.get(token) ?? after.atMs;
    if (after.atMs - startedAt >= AUTH_SESSION_TTL_MS)
      return `a sign-in to ${account} still works after ${String(after.atMs - startedAt)} ms`;
  }
  return null;
};

function mayEnd(turn: Turn, token: string, account: string): boolean {
  const { before, after, facts } = turn;
  const startedAt = facts.startedAt.get(token) ?? before.atMs;
  if (after.atMs - startedAt >= AUTH_SESSION_TTL_MS) return true;
  if (facts.signedOut.has(token)) return true;
  const holds = ({ device }: Act) =>
    device !== null && before.held.get(device) === token;
  return (
    someAct(turn, ['sign-out', 'connect'], holds) ||
    someAct(turn, ['prove'], (act) => act.mail !== null && holds(act)) ||
    someAct(turn, ['sign-out-everywhere', 'erase'], ({ device }) =>
      accountsUsed(turn, device).includes(account)
    ) ||
    someAct(
      turn,
      ['consent-ended', 'apple-account-deleted'],
      ({ proves }) => proves !== null && owners(turn, proves).includes(account)
    )
  );
}

const signInLasts: Judge = (turn) => {
  if (someAct(turn, ['repeated-notice'], () => true)) return null;
  for (const [token, account] of turn.before.open)
    if (!turn.after.open.has(token) && !mayEnd(turn, token, account))
      return `a sign-in to ${account} ended although nobody ended it`;
  return null;
};

const signOutIsKept: Judge = ({ before, after, acts }) => {
  for (const { act } of acts) {
    if (act.kind !== 'sign-out' || act.device === null) continue;
    const token = before.held.get(act.device) ?? null;
    if (token === null || !after.open.has(token)) continue;
    if (!after.retiring.has(token))
      return `${act.device} signed out, but the sign-in works and nobody ends it`;
  }
  return null;
};

const signedOutEverywhere: Judge = ({ before, after, acts }) => {
  for (const { act, worked } of acts) {
    if (act.kind !== 'sign-out-everywhere' || !worked) continue;
    const account = accountOn(before, act.device);
    for (const [hash, owner] of before.stored)
      if (owner === account && after.stored.get(hash) === account)
        return `a sign-in to ${account} outlived signing out everywhere`;
  }
  return null;
};

function replacedBy(
  { before, after }: Turn,
  { device, kind }: Act
): string | null {
  if (kind !== 'connect' || device === null) return null;
  const old = before.held.get(device) ?? null;
  const now = after.held.get(device) ?? null;
  return now === null || old === now || !after.open.has(now) ? null : old;
}

const connectingReplaces: Judge = (turn) => {
  for (const { act } of turn.acts) {
    const old = replacedBy(turn, act);
    if (old !== null && turn.after.open.has(old))
      return `the sign-in that ${String(act.device)} replaced still works`;
  }
  return null;
};

function endedAtApple({ before }: Turn, { kind, proves }: Act): string | null {
  const owner = proves === null ? undefined : before.methods.get(proves);
  if (owner === undefined) return null;
  const isLast = methodsOf(before, owner.account).length === 1;
  const ends =
    kind === 'consent-ended' || (kind === 'apple-account-deleted' && isLast);
  return ends ? owner.account : null;
}

const endingAtApple: Judge = (turn) => {
  for (const { act, worked } of turn.acts) {
    const account = worked ? endedAtApple(turn, act) : null;
    if (account === null) continue;
    for (const [token, owner] of turn.before.open)
      if (owner === account && turn.after.open.has(token))
        return `a sign-in to ${account} outlived what its owner did at Apple`;
  }
  return null;
};

const repeatedNotice: Judge = ({ before, after, acts }) => {
  if (acts.length !== 1 || acts[0]?.act.kind !== 'repeated-notice') return null;
  for (const [token, account] of before.open)
    if (!after.open.has(token))
      return `a notice that came again ended a sign-in to ${account}`;
  for (const key of before.methods.keys())
    if (!after.methods.has(key))
      return `a notice that came again removed ${key}`;
  return null;
};

const linkWorksOnce: Judge = ({ acts, facts }) => {
  const used = new Set(facts.mailsUsed);
  for (const { act, worked } of acts) {
    if (act.mail === null || !worked) continue;
    if (used.has(act.mail)) return `${String(act.device)} used a used link`;
    used.add(act.mail);
  }
  return null;
};

function tooLate(
  { acts, after }: Turn,
  subject: (act: Act) => string | null,
  {
    startedAt,
    ttlMs,
  }: {
    readonly startedAt: ReadonlyMap<string, number>;
    readonly ttlMs: number;
  }
): string | null {
  for (const { act, worked } of acts) {
    const token = subject(act);
    const atMs = token === null ? undefined : startedAt.get(token);
    if (!worked || atMs === undefined) continue;
    if (after.atMs - atMs >= ttlMs)
      return `${String(act.device)} was let in ${String(after.atMs - atMs)} ms later`;
  }
  return null;
}

const linkInTime: Judge = (turn) =>
  tooLate(turn, ({ mail }) => mail, {
    startedAt: turn.facts.mailedAt,
    ttlMs: AUTH_EMAIL_LINK_TTL_MS,
  });

const questionInTime: Judge = (turn) =>
  tooLate(turn, ({ question }) => question, {
    startedAt: turn.facts.askedAt,
    ttlMs: AUTH_PENDING_LINK_TTL_MS,
  });

const JUDGES: readonly (readonly [SignInRule, Judge])[] = [
  ['only-proven-accounts-open', onlyProvenAccountsOpen],
  ['methods-join-with-proof', methodsJoinWithProof],
  ['method-keeps-its-account', methodKeepsItsAccount],
  ['methods-are-kept', methodsAreKept],
  ['one-method-per-provider', oneMethodPerProvider],
  ['last-method-stays', lastMethodStays],
  ['accounts-are-whole', accountsAreWhole],
  ['ended-stays-ended', endedStaysEnded],
  ['sign-in-lapses', signInLapses],
  ['sign-in-lasts', signInLasts],
  ['sign-out-is-kept', signOutIsKept],
  ['signed-out-everywhere', signedOutEverywhere],
  ['connecting-replaces', connectingReplaces],
  ['ending-at-apple', endingAtApple],
  ['repeated-notice', repeatedNotice],
  ['link-works-once', linkWorksOnce],
  ['link-in-time', linkInTime],
  ['question-in-time', questionInTime],
];

function report(
  { broken }: Facts,
  rule: SignInRule,
  found: string | Breach
): void {
  if (broken.has(rule)) return;
  broken.set(
    rule,
    typeof found === 'string' ? { claim: null, evidence: found } : found
  );
}

function asksToEnd({ act: { kind }, worked }: Performed): boolean {
  return kind === 'sign-out' || (kind === 'sign-out-everywhere' && worked);
}

function rememberActs({ before, after, acts, facts }: Turn): void {
  for (const performed of acts) {
    const { device, mail } = performed.act;
    const token = before.held.get(device ?? '') ?? null;
    if (token !== null && asksToEnd(performed)) facts.signedOut.add(token);
    if (mail !== null && performed.worked) facts.mailsUsed.add(mail);
  }
  for (const token of after.open.keys())
    if (!facts.startedAt.has(token)) facts.startedAt.set(token, after.atMs);
}

export function judge(turn: Turn): void {
  for (const [rule, broken] of JUDGES) {
    const found = broken(turn);
    if (found !== null) report(turn.facts, rule, found);
  }
  rememberActs(turn);
}

type KnownDifference = readonly [
  text: string,
  rule: SignInRule,
  claim: string | null,
];

const KNOWN_DIFFERENCES: readonly KnownDifference[] = [
  ['expected error:provider_failed', 'trouble-fails-plainly', null],
  ['mail left anyway', 'link-reaches-its-mailbox', null],
  ['expected one link in that mailbox', 'link-reaches-its-mailbox', null],
  [
    ', got ',
    'answers-follow-the-rules',
    'An undisturbed request gets the answer that the rules give.',
  ],
  [
    ' address ',
    'answers-follow-the-rules',
    'A sign-in method shows the email address that its provider gave last.',
  ],
  [
    ' owned by ',
    'answers-follow-the-rules',
    'A sign-in method belongs to the account that the rules give it.',
  ],
  [
    ' identity ',
    'answers-follow-the-rules',
    'There are exactly the sign-in methods that the rules give.',
  ],
];

export function reportPrediction(facts: Facts, difference: string): void {
  const known = KNOWN_DIFFERENCES.find(([text]) => difference.includes(text));
  report(facts, known?.[1] ?? 'answers-follow-the-rules', {
    claim: known?.[2] ?? null,
    evidence: difference,
  });
}
