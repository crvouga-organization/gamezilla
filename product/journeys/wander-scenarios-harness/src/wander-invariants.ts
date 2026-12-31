import { present } from '@platform/assert-shared/present';
import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type { Device } from '@product/journey-scenarios-harness/cast';
import { DEVICES } from '@product/journey-scenarios-harness/cast';
import {
  KNOWN_TO_THE_SERVER,
  strangerOn,
} from '@product/journey-scenarios-harness/journey-invariants';
import { worldOf } from '@product/journey-scenarios-harness/journey-world';
import type { Look } from '@product/journey-scenarios-harness/outages';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  deviceMemberIdOf,
  serverKnowsDeviceAs,
  unmetGuestOn,
} from '@product/test-world-harness/identity';
import { productInvariants } from '@product/test-world-harness/product-invariants';
import type { FailedRead } from './page-reading';
import { kindOf } from './page-reading';
import { WANDER_SYSTEM } from './wander-system';
import type { Offence } from './wander-world';
import {
  failuresOutOfTheBlue,
  LEAVES_UNASKED,
  lookAgain,
  openDevices,
  pageOn,
  TAPS_ARE_ANSWERED,
  wanderOf,
} from './wander-world';

const CALLED_OFF_WITHIN_MS = 5_000;
const READ_WITHIN_MS = 15_000;
const LOADING_ENDS = 'app.loading-ends';
const TRYING_AGAIN_HELPS = 'app.trying-again-helps';
const TEXT_IS_READABLE = 'app.text-is-readable';
const FAILURES_ARE_EXPLAINED = 'app.failures-are-explained';

type Rule = Omit<
  SystemInvariant<ProductHarness>,
  'needs' | 'trust' | 'check' | 'domain'
> &
  Partial<Pick<SystemInvariant<ProductHarness>, 'domain'>>;

function judge(rule: string, offences: readonly Offence[]): void {
  const offence = offences.find((one) => one.rule === rule);
  if (offence !== undefined)
    throw new BrokenContract(offence.what, offence.shown);
}

function pageRule(
  rule: Rule,
  look: (s: ProductHarness) => Promise<void> = () => Promise.resolve()
): SystemInvariant<ProductHarness> {
  return {
    domain: 'ui',
    ...rule,
    needs: [],
    trust: 'proven',
    check: async ({ surface }) => {
      await look(surface);
      judge(rule.id, wanderOf(surface).offences);
    },
  };
}

async function readEveryPage(s: ProductHarness): Promise<void> {
  for (const device of openDevices(s)) {
    const { screen, rawValues } = await pageOn(s, device);
    const [raw] = rawValues;
    if (raw !== undefined)
      wanderOf(s).offences.push({
        rule: TEXT_IS_READABLE,
        what: `${screen} shows a raw value`,
        shown: `${device} reads "${raw}"`,
      });
  }
}

async function listenForFailures(s: ProductHarness): Promise<void> {
  for (const device of openDevices(s)) {
    const [failure] = await failuresOutOfTheBlue(s, device);
    if (failure === undefined) continue;
    const { screen, path } = await pageOn(s, device);
    wanderOf(s).offences.push({
      rule: FAILURES_ARE_EXPLAINED,
      what: `${screen} says only "${kindOf(failure)}"`,
      shown: `${device} at ${path}, which nothing disturbs`,
    });
  }
}

const basis = 'product/journeys/specs/critical-journeys.feature';

export const WANDER_INVARIANTS: readonly SystemInvariant<ProductHarness>[] = [
  ...productInvariants(WANDER_SYSTEM),
  pageRule({
    id: TAPS_ARE_ANSWERED,
    timing: 'step',
    contract:
      'A control that can be tapped does something people notice, unless it is already chosen.',
    guarantee: 'liveness',
    scope: 'every tap on a device that nothing disturbs',
    severity: 'high',
    evidence: 'the screen, the control and where the device was',
    basis,
  }),
  pageRule(
    {
      id: TEXT_IS_READABLE,
      timing: 'step',
      contract:
        'No screen shows people a missing value, a failed calculation or an object of the code.',
      guarantee: 'safety',
      scope: 'the visible text of every open device, after every step',
      severity: 'medium',
      evidence: 'the screen and the text',
      basis,
    },
    readEveryPage
  ),
  pageRule(
    {
      id: FAILURES_ARE_EXPLAINED,
      timing: 'step',
      contract:
        'When nothing disturbs a device, an action that fails there tells the person why.',
      guarantee: 'safety',
      scope:
        'forms, dialogs and buttons of every open device, after every step',
      severity: 'high',
      evidence: 'the screen and what it says instead',
      basis,
    },
    listenForFailures
  ),
  pageRule({
    id: LEAVES_UNASKED,
    timing: 'step',
    contract:
      'When the app itself takes people to another page, the browser does not ask them whether to leave, unless something else they did is still under way.',
    guarantee: 'safety',
    scope: 'every gesture on a device where nothing was under way before',
    severity: 'high',
    evidence: 'the screen and where the device was',
    basis,
  }),
  pageRule({
    id: LOADING_ENDS,
    timing: 'settled',
    contract:
      'Once the connection works again, every screen stops loading and shows content or a reason.',
    guarantee: 'quiescent',
    scope: 'every open device, after everything had time to settle',
    severity: 'high',
    evidence: 'the screen and what it still waits for',
    basis,
  }),
  pageRule({
    id: TRYING_AGAIN_HELPS,
    timing: 'settled',
    contract:
      'Once everything works again, what could not be loaded is there, at the latest after the person tries again.',
    guarantee: 'quiescent',
    scope:
      'every open device that does not work offline by choice, after everything had time to settle',
    severity: 'high',
    evidence: 'the screen and what it still cannot show',
    basis,
  }),
  pageRule({
    ...KNOWN_TO_THE_SERVER,
    timing: 'settled',
    guarantee: 'quiescent',
  }),
];

export async function observePages(s: ProductHarness): Promise<Observation> {
  const { outages, model } = worldOf(s);
  const screens: Record<string, string> = {};
  for (const device of openDevices(s))
    screens[device] = (await pageOn(s, device)).screen;
  return {
    ...screens,
    closed: DEVICES.filter((device) => model.devices[device].app === 'closed'),
    outages: [...outages.values()].map(({ kind }) => kind),
  };
}

async function comeHome(s: ProductHarness): Promise<void> {
  const away: string[] = [];
  for (const device of openDevices(s)) {
    const { externalPage } = present(s.actors.get(device), device);
    if (!(await externalPage.isOpen())) continue;
    await externalPage.close();
    away.push(device);
  }
  if (away.length > 0) await s.session.advanceTime(CALLED_OFF_WITHIN_MS);
}

async function failedReadsWithinReach(
  s: ProductHarness,
  device: Device
): Promise<readonly FailedRead[]> {
  lookAgain(s);
  const { failedReads, controls, isSyncPaused } = await pageOn(s, device);
  return isSyncPaused
    ? []
    : failedReads.filter(({ retry }) => controls.includes(retry));
}

async function tryAgain(s: ProductHarness, device: Device): Promise<void> {
  const { ui } = present(s.actors.get(device), device);
  const tried = new Set<string>();
  for (const _failure of await failedReadsWithinReach(s, device)) {
    const next = (await failedReadsWithinReach(s, device)).find(
      ({ says }) => !tried.has(says)
    );
    if (next === undefined) break;
    tried.add(next.says);
    await ui.get(next.retry).tap();
  }
  if (tried.size === 0) return;
  await s.session.advanceTime(READ_WITHIN_MS);
  const { screen, path } = await pageOn(s, device);
  for (const { says } of await failedReadsWithinReach(s, device))
    wanderOf(s).offences.push({
      rule: TRYING_AGAIN_HELPS,
      what: `${screen} still says "${kindOf(says)}"`,
      shown: `${device} tried again at ${path} while everything worked`,
    });
}

export const lookAtEveryPage: Look = async (s) => {
  await comeHome(s);
  lookAgain(s);
  for (const device of openDevices(s)) {
    const { screen, waits, path } = await pageOn(s, device);
    const [wait] = waits;
    if (wait !== undefined)
      wanderOf(s).offences.push({
        rule: LOADING_ENDS,
        what: `${screen} keeps waiting for ${kindOf(wait)}`,
        shown: `${device} at ${path} waits for ${waits.join(', ')}`,
      });
    await tryAgain(s, device);
    const memberId = await deviceMemberIdOf(s, device);
    const knownAs = await serverKnowsDeviceAs(s, device);
    const unmetGuest = await unmetGuestOn(s, device);
    const stranger = strangerOn({ device, memberId, knownAs, unmetGuest });
    if (stranger !== null)
      wanderOf(s).offences.push({ rule: KNOWN_TO_THE_SERVER.id, ...stranger });
  }
  return { views: [], gamesLost: [] };
};
