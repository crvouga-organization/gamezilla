import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { Begun } from './belief';
import type { Device } from './cast';
import { mayBeInside, memberHere } from './journey-model';
import type { Answer, JourneyWorld, Outcome } from './journey-world';
import { isDisturbed, worldOf } from './journey-world';

const MOMENT_MS = 1_000;
const MOST_DIALOGS = 3;
const OPEN_DIALOG = 'aria-modal="true"';
const ACROSS_THE_NOTICE = [
  { xRatio: 0.2, yRatio: 0.5 },
  { xRatio: 0.9, yRatio: 0.5 },
] as const;

type Errand = {
  readonly device: Device;
  readonly doing: string;
  readonly offered: boolean;
  readonly effects: readonly Begun[];
  readonly gesture: () => Promise<void>;
  readonly done?: () => void;
};

export const DEPENDS_ON_THE_MACHINE: Readonly<Record<string, string>> = {
  MainThreadFreezeError:
    'how long a page is blocked depends on the machine, and UI Quality measures it under controlled conditions',
  LayoutStabilityError:
    'how much a page shifts while it loads depends on how fast it loads, and UI Quality measures it under controlled conditions',
};

export function isAboutTheMachine(error: unknown): boolean {
  return (
    error instanceof Error && Object.hasOwn(DEPENDS_ON_THE_MACHINE, error.name)
  );
}

export class Refusal extends Error {
  constructor(
    message: string,
    readonly excused = false
  ) {
    super(message);
  }
}

async function closeOldDialogs(
  s: ProductHarness,
  device: Device
): Promise<void> {
  const ui = await actorUi(s, device);
  for (let closed = 0; closed < MOST_DIALOGS; closed += 1) {
    const page = await ui.snapshotHtml();
    if (page?.includes(OPEN_DIALOG) !== true) return;
    await ui.key('escape');
    await s.session.waitForIdle();
  }
}

async function swipeNoticeAway(
  s: ProductHarness,
  device: Device
): Promise<void> {
  const notice = (await actorUi(s, device)).get(Handles.signedOutNotice);
  if (!(await notice.isVisible())) return;
  await notice.drag(...ACROSS_THE_NOTICE);
  await notice.expect.hidden();
}

export async function clearTheScreen(
  s: ProductHarness,
  device: Device
): Promise<void> {
  await closeOldDialogs(s, device);
  await swipeNoticeAway(s, device);
}

async function attempt(gesture: () => Promise<void>): Promise<{
  readonly answer: Answer;
  readonly problem: string | null;
  readonly excused: boolean;
}> {
  try {
    await gesture();
    return { answer: 'accepted', problem: null, excused: false };
  } catch (error) {
    if (isAboutTheMachine(error)) throw error;
    return {
      answer: error instanceof Refusal ? 'refused' : 'unknown',
      problem: error instanceof Error ? error.message : String(error),
      excused: error instanceof Refusal && error.excused,
    };
  }
}

export async function seeWhereItIs(
  s: ProductHarness,
  { model }: JourneyWorld,
  device: Device
): Promise<void> {
  const link = await readSpaceLink(s, device);
  const space = model.spaces.find((one) => one.link === link) ?? null;
  const member = memberHere(model, device);
  const inside =
    space !== null && member !== null && mayBeInside(space, member);
  model.devices[device].at = inside ? space : null;
  if (inside && member === space.host) space.hostDevices.add(device);
}

function decide({ effects, answer }: Outcome): void {
  for (const effect of effects)
    if (answer === 'accepted') effect.finish();
    else if (answer === 'refused') effect.refuse();
    else effect.decide();
}

export function decideOutcomes(world: JourneyWorld): void {
  const { hands } = world;
  const isWaiting = ({ device }: Outcome) => isDisturbed(world, device);
  const decidable = hands.undecided.filter((one) => !isWaiting(one));
  hands.undecided = hands.undecided.filter(isWaiting);
  for (const outcome of decidable) decide(outcome);
}

export function mayForgetUnsent(
  { hands }: JourneyWorld,
  devices: readonly Device[]
): void {
  hands.undecided = hands.undecided.map((outcome) =>
    outcome.answer === 'accepted' && devices.includes(outcome.device)
      ? { ...outcome, answer: 'unknown' }
      : outcome
  );
}

export async function takeTurn(
  s: ProductHarness,
  command: string,
  work: () => Promise<void>
): Promise<void> {
  const world = worldOf(s);
  const { hands } = world;
  hands.waiting += 1;
  const run = hands.turn.then(async () => {
    hands.command = command;
    try {
      await work();
    } finally {
      hands.waiting -= 1;
    }
    if (hands.waiting > 0) return;
    await s.session.advanceTime(MOMENT_MS);
    decideOutcomes(world);
  });
  hands.turn = run.catch(() => undefined);
  await run;
}

export async function carryOut(
  s: ProductHarness,
  { device, doing, offered, effects, gesture, done }: Errand
): Promise<void> {
  const world = worldOf(s);
  const calm = !isDisturbed(world, device);
  if (world.model.devices[device].app === 'open')
    await clearTheScreen(s, device);
  const { answer, problem, excused } = await attempt(gesture);
  const outcome: Outcome = { device, effects, answer };
  if (answer === 'refused') decide(outcome);
  else world.hands.undecided.push(outcome);
  if (problem === null) {
    done?.();
    return;
  }
  try {
    const ui = await actorUi(s, device);
    const html = (await ui.snapshotHtml()) ?? '';
    const ids = [
      ...html.matchAll(/data-testid="([^"]+)"/g),
    ].map((match) => match[1]);
    const screens = [
      ...html.matchAll(/data-screen="([^"]+)"/g),
    ].map((match) => match[1]);
    await Bun.write(
      `/var/tmp/issue-3912-${device}.json`,
      JSON.stringify(
        {
          doing,
          problem,
          screens,
          ids: [...new Set(ids)],
          navBack: (html.match(/data-testid="nav-back"/g) ?? []).length,
          tabProfile: await ui.get(Handles.tabProfile).isVisible(),
          navBackVisible: await ui.get(Handles.navBack).isVisible(),
          accountSignIn: await ui.get(Handles.accountSignIn).isVisible(),
        },
        null,
        2
      )
    );
    await Bun.write(`/var/tmp/issue-3912-${device}.html`, html);
  } catch (dumpError) {
    await Bun.write(
      `/var/tmp/issue-3912-${device}-dump-error.txt`,
      String(dumpError)
    );
  }
  if (world.model.devices[device].app === 'open')
    await seeWhereItIs(s, world, device);
  const { command } = world.hands;
  if (calm && offered && !excused)
    world.trouble.push({ device, command, doing, message: problem });
}
