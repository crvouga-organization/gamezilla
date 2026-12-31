import type { Act, ActKind, Snapshot } from './sign-in-record';
import { accountOn } from './sign-in-record';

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
  | 'recovery-code-works-once'
  | 'recovering-shuts-out'
  | 'link-reaches-its-mailbox'
  | 'trouble-fails-plainly'
  | 'answers-follow-the-rules';

export type Breach = {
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
  readonly codes: Map<string, string>;
  readonly deadCodes: Set<string>;
  readonly broken: Map<SignInRule, Breach>;
};

export type Performed = { readonly act: Act; readonly worked: boolean };

export type Turn = {
  readonly before: Snapshot;
  readonly after: Snapshot;
  readonly acts: readonly Performed[];
  readonly facts: Facts;
};

export type Judge = (turn: Turn) => string | Breach | null;

export function accountsUsed(
  { before, after }: Turn,
  device: string | null
): readonly string[] {
  return [accountOn(before, device), accountOn(after, device)].flatMap(
    (account) => (account === null ? [] : [account])
  );
}

export function someAct(
  { acts }: Turn,
  kinds: readonly ActKind[],
  matches: (act: Act) => boolean
): boolean {
  return acts.some(({ act }) => kinds.includes(act.kind) && matches(act));
}

export function recoveredBy(
  { facts }: Turn,
  { kind, code }: Act
): string | null {
  return kind !== 'recover' || code === null
    ? null
    : (facts.codes.get(code) ?? null);
}

export function owners(turn: Turn, key: string): readonly string[] {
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
