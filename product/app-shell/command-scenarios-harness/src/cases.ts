import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type {
  Change,
  Row,
  Trace,
} from '@product/command-contents-harness/database';
import { REFUSALS, rowsOf } from '@product/command-contents-harness/database';
import type { Device } from '@product/command-contents-harness/people';
import type { Answer } from '@product/command-contents-harness/phones';
import {
  commandNamed,
  fieldsIn,
} from '@product/product-server-harness/commands';
import type { Verdict } from '@product/product-server-harness/product-server';
import {
  APPLIED,
  toldAs,
} from '@product/product-server-harness/product-server';
import type { Envelope } from '@product/product-server-harness/requests';
import type { Decision } from '@product/product-server-harness/rights';
import { decisionOn } from '@product/product-server-harness/rights';
import { effectsIn } from './housekeeping';
import type { Moment } from './moments';
import { isAlone } from './moments';
import type { World } from './world';

export type CommandInvariant = SystemInvariant<World>;
export type Evidence = string | null;
export type Breach = Trace | null;
type Check = Pick<CommandInvariant, 'check'>;

const LONGEST_EVIDENCE = 600;

export function reportTo(claim: string, breach: Breach): void {
  if (breach !== null)
    throw new BrokenContract(
      `${claim}: ${breach.place}`,
      breach.text.slice(0, LONGEST_EVIDENCE)
    );
}

export function firstOf(found: readonly Trace[] | null): Breach {
  const traces = found ?? [];
  const [first] = traces;
  return first === undefined
    ? null
    : { place: first.place, text: traces.map(({ text }) => text).join('\n') };
}

export function atEveryMoment(
  claim: string,
  breachIn: (moment: Moment, world: World) => Breach
): Check {
  const judged = new WeakMap<World, number>();
  return {
    check: ({ surface: world }) => {
      const { moments } = world;
      const from = judged.get(world) ?? 0;
      judged.set(world, moments.length);
      for (const moment of moments.slice(from))
        reportTo(claim, breachIn(moment, world));
    },
  };
}

export function inTheEnd(
  claim: string,
  breachIn: (world: World) => Breach
): Check {
  return {
    check: ({ surface: world }) => reportTo(claim, breachIn(world)),
  };
}

export type Case = {
  readonly moment: Moment;
  readonly device: Device;
  readonly envelope: Envelope;
  readonly isModified: boolean;
  readonly isValid: boolean;
  readonly isLeaving: boolean;
  readonly answer: Answer;
  readonly verdict: Verdict | null;
  readonly isApplied: boolean;
  readonly told: string;
  readonly decision: Decision;
};

function isValid({ name, args }: Envelope): boolean {
  return commandNamed(name).isValid(JSON.parse(args));
}

export function casesIn(moment: Moment): readonly Case[] {
  const { before, after, fromMs, untilMs, goneBefore, goneAfter } = moment;
  const together = !isAlone(moment);
  return moment.reactions.flatMap(({ delivery, answer, verdicts }) => {
    const { device, signIn, isModified, envelopes } = delivery;
    const isGone = goneBefore.has(device.person);
    const proofAgesMs =
      signIn === null ? [] : [fromMs - signIn.atMs, untilMs - signIn.atMs];
    return envelopes.map((envelope) => {
      const verdict = verdicts.get(envelope.id) ?? null;
      const { name: command, args } = envelope;
      return {
        moment,
        device,
        envelope,
        isModified,
        isValid: isValid(envelope),
        isLeaving: goneAfter.has(device.person) && !isGone,
        answer,
        verdict,
        isApplied: verdict?.status === APPLIED,
        told: toldAs(verdict, answer),
        decision: decisionOn({
          nowMs: fromMs,
          before,
          ...(together ? { after } : {}),
          device,
          command,
          args: fieldsIn(args),
          isGone,
          proofAgesMs,
        }),
      };
    });
  });
}

function kindOf({ before, after }: Change): string {
  if (after === null) return 'removed';
  return before === null ? 'added' : 'changed';
}

export const toldOf = (effects: readonly Change[]): string =>
  effects.map((change) => `${kindOf(change)} in ${change.table}`).join(', ');

export const effectsOfOne = (moment: Moment): readonly Change[] =>
  isAlone(moment) ? effectsIn(moment) : [];

const commandIn = ({ envelope }: Case): string => envelope.name;

export function firstProblem(
  moment: Moment,
  problemIn: (found: Case) => Evidence,
  placeOf: (found: Case) => string = commandIn
): Breach {
  for (const found of casesIn(moment)) {
    const problem = problemIn(found);
    if (problem !== null)
      return {
        place: placeOf(found),
        text: `${found.envelope.name} by ${found.device.name}: ${problem}`,
      };
  }
  return null;
}

function receiptRows({ moment, envelope }: Case, table: string) {
  return [...(moment.after.get(table)?.values() ?? [])].filter(
    (row) => row['mutation_id'] === envelope.id && row['deleted_at'] === null
  );
}

export function receiptProblem(found: Case): Evidence {
  const { envelope, verdict } = found;
  if (verdict === null) return null;
  const receipts = receiptRows(found, 'sync_engine_mutations_applied');
  const [receipt] = receipts;
  if (receipts.length !== 1 || receipt === undefined)
    return `answered ${verdict.status} with ${String(receipts.length)} receipts`;
  if (
    receipt['status'] !== verdict.status ||
    receipt['client_id'] !== envelope.clientId ||
    String(receipt['seq']) !== String(envelope.seq)
  )
    return 'the stored status, device or sequence differs from the answer';
  return refusalProblem(found, verdict);
}

function refusalProblem(found: Case, verdict: Verdict): Evidence {
  const refusals = receiptRows(found, REFUSALS);
  if (verdict.status === 'applied')
    return refusals.length === 0 ? null : 'an applied command has a refusal';
  const [refusal] = refusals;
  return refusals.length === 1 &&
    refusal?.['code'] === verdict.code &&
    refusal['message'] === verdict.message
    ? null
    : 'the stored refusal differs from the answer';
}

function issueWithNotice(
  rows: readonly Row[],
  clientId: string,
  verdict: Verdict
): Evidence {
  const [notice] = rows;
  if (rows.length !== 1 || !notice)
    return `found ${String(rows.length)} refusal notices`;
  if (notice['client_id'] !== clientId)
    return `notice for ${String(notice['client_id'])} instead of ${clientId}`;
  if (String(notice['acknowledged']) !== '0')
    return 'already marked as acknowledged';
  return notice['code'] === verdict.code &&
    notice['message'] === verdict.message
    ? null
    : 'the refusal notice gives a different reason';
}

function missingNotice({ moments, memory, stage, gone }: World): Breach {
  const refusals =
    memory.ending.refusals ?? rowsOf(stage.place.database, REFUSALS);
  const byCommand = Map.groupBy(
    [...refusals.values()].filter((row) => row['deleted_at'] === null),
    (row) => row['mutation_id']
  );
  for (const moment of moments) {
    if (moment.kind !== 'saves') continue;
    const problem = firstProblem(moment, ({ envelope, device, verdict }) =>
      verdict?.status === 'rejected' && !gone.has(device.person)
        ? issueWithNotice(
            byCommand.get(envelope.id) ?? [],
            envelope.clientId,
            verdict
          )
        : null
    );
    if (problem) return problem;
  }
  return null;
}

export const REFUSAL_NOTICES: CommandInvariant = {
  id: 'commands.refusals-reach-the-sender',
  domain: 'auth',
  timing: 'settled',
  needs: ['virtualTime'],
  contract:
    'After background work, each refused command still has one unacknowledged notice with the original reason on the device that sent it.',
  guarantee: 'safety',
  scope: 'refused commands from people whose accounts still exist',
  severity: 'high',
  evidence: 'the original verdict and the notice stored for the sending device',
  basis: 'platform/sync-engine/specs/note-refused-edits.feature',
  trust: 'proven',
  ...inTheEnd('a refusal notice was lost or misdirected', missingNotice),
};
