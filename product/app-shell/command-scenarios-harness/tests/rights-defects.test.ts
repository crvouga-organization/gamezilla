import { afterAll, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import { createRng } from '@platform/test-runtime-shared/rng';
import type { Device } from '@product/command-contents-harness/people';
import { MODERATOR } from '@product/command-contents-harness/people';
import { everyStanding } from '../src/actions';
import { recipeFor } from '../src/arguments';
import type { Command } from '../src/commands';
import { COMMANDS, commandNamed, fieldsIn } from '../src/commands';
import { RIGHTS_INVARIANTS } from '../src/invariants';
import { argumentsFrom } from '../src/recipes';
import type { Decision } from '../src/rights';
import { decisionOn, RIGHTS, rightFor } from '../src/rights';
import { START_MS } from '../src/starting-point';
import { RIGHTS_TARGET as TARGET } from '../src/targets';
import type { World } from '../src/world';
import { signInOf } from '../src/world';
import type { Rights } from './broken-rights';
import { withRights } from './broken-rights';
import { RIGHTS_DEFECTS } from './rights-defects';

const EFFECT = 'commands.only-the-entitled-have-an-effect';
const REASON = 'commands.the-refused-hear-why';
const TURNED_AWAY = 'commands.the-entitled-are-not-turned-away';
const OLD_SIGN_IN = 'commands.private-requests-need-a-recent-proof';
const NOTHING = 'nothing';

const CHECK_THE_RIGHT_THEMSELVES: ReadonlySet<string> = new Set(
  [
    'acceptFriendRequest',
    'blockUser',
    'cancelFriendRequest',
    'confirmAccountDeletion',
    'declineFriendRequest',
    'removeFriend',
    'publishAccessRules',
    'requestPersonalDataExport',
    'reviewReport',
    'savePuzzleFeedSettings',
    'sendFriendRequest',
    'shareCancellationFeedback',
    'startPuzzleImport',
    'stopPuzzleImport',
    'unblockUser',
    'uploadCatalogueSource',
  ].map((name) => commandNamed(name).name)
);

const MOST_DRAWS = 80;

type Sender = 'allowed' | 'refused' | 'signed in long ago';
type Steps = Readonly<Record<Sender, ScenarioStep | null>>;
type Wrong = {
  readonly right: string;
  readonly by: Sender;
  readonly breaks: readonly string[];
};
type Draw = {
  readonly device: Device;
  readonly decision: Decision;
  readonly step: ScenarioStep;
};

const senders = await TARGET.open(exampleSetup('senders', { leaver: null }));
afterAll(() => senders[Symbol.asyncDispose]());

function drawn(world: World, command: Command, nth: number): Draw {
  const { name } = command;
  const rng = createRng(`${name} ${String(nth)}`);
  const device = everyStanding(world, command, rng);
  const recipe = recipeFor(command, rng);
  let made = 0;
  const args = argumentsFrom(
    {
      contents: world.memory.contents,
      known: world.point.known,
      nextNumber: () => {
        made += 1;
        return made;
      },
    },
    device,
    recipe
  );
  const signIn = signInOf(world, device);
  const decision = decisionOn({
    nowMs: START_MS,
    before: world.memory.contents,
    device,
    command: name,
    args: fieldsIn(JSON.stringify(args)),
    isGone: false,
    proofAgesMs: signIn === null ? [] : [START_MS - signIn.atMs],
  });
  const step = { action: name, args: [device.name, recipe] };
  return { device, decision, step };
}

async function stepsFor(command: Command): Promise<Steps> {
  const { crowd, needsRecentProof } = rightFor(command.name);
  const isForTheTeam = crowd === 'the team';
  const draws = await senders.read((world) =>
    Array.from({ length: MOST_DRAWS }, (_, nth) => drawn(world, command, nth))
  );
  const first = (
    rule: Decision['rule'],
    answer: Decision['answer'],
    isWanted: (device: Device) => boolean
  ): ScenarioStep | null =>
    draws.find(
      ({ device, decision }) =>
        decision.rule === rule && decision.answer === answer && isWanted(device)
    )?.step ?? null;
  const isOrdinary = ({ person }: Device): boolean =>
    isForTheTeam || person !== MODERATOR;
  return {
    allowed:
      needsRecentProof === true
        ? { action: 'asksAfterSigningIn', args: ['ada', command.name, 0] }
        : first('role', 'yes', isOrdinary),
    refused: first(
      'right',
      'no',
      ({ hasAccount }) => !isForTheTeam || hasAccount
    ),
    'signed in long ago': first('proof', 'no', isOrdinary),
  };
}

function neighbourOf(command: string): string {
  const { name, crowd } = rightFor(command);
  const [other] = Object.entries(RIGHTS).filter(
    ([right, one]) => right !== name && one.crowd === crowd
  );
  return other === undefined ? 'friends:use' : other[0];
}

function wrongRightsFor(command: string): readonly Wrong[] {
  const { crowd, needsRecentProof } = rightFor(command);
  const isCheckedAgain = CHECK_THE_RIGHT_THEMSELVES.has(command);
  const tooStrict: Wrong = {
    right: 'admin:access',
    by: 'allowed',
    breaks: [TURNED_AWAY],
  };
  const tooLax = (right: string): Wrong => ({
    right,
    by: 'refused',
    breaks: isCheckedAgain ? [NOTHING] : [EFFECT, REASON],
  });
  const withoutProof = (right: string): Wrong => ({
    right,
    by: 'signed in long ago',
    breaks: [OLD_SIGN_IN],
  });
  if (crowd === 'everybody') return [tooStrict];
  const another: Wrong = {
    right: neighbourOf(command),
    by: 'refused',
    breaks: [EFFECT, REASON],
  };
  if (crowd === 'the team')
    return [tooLax('public'), tooLax('billing:manage'), another];
  return [
    tooStrict,
    tooLax('public'),
    another,
    ...(needsRecentProof === true
      ? [withoutProof('public'), withoutProof('billing:manage')]
      : []),
  ];
}

async function lawBrokenBy(
  rights: Rights,
  steps: readonly (ScenarioStep | null)[]
): Promise<string> {
  const { failure } = await withRights(rights, () =>
    replayScenario(
      TARGET,
      {
        target: TARGET.id,
        fidelity: 'in-process',
        seed: 1,
        input: { leaver: null },
        network: null,
        steps: steps.filter((step) => step !== null),
        decisions: null,
      },
      null
    )
  );
  return failure === null ? NOTHING : (failure.invariant ?? failure.message);
}

test.each([...COMMANDS].map(([name, command]) => [name, command] as const))(
  'a wrong right for %s breaks the law about rights',
  async (name, command) => {
    const steps = await stepsFor(command);
    expect(await lawBrokenBy({}, Object.values(steps))).toBe(NOTHING);
    const unexpected: string[] = [];
    for (const { right, by, breaks } of wrongRightsFor(name)) {
      const step = present(steps[by], `somebody ${by} who sends ${name}`);
      const broken = await lawBrokenBy({ [name]: right }, [step]);
      if (!breaks.includes(broken))
        unexpected.push(
          `${right} instead of ${rightFor(name).name}, sent by somebody ${by}, breaks ${broken} instead of ${breaks.join(' or ')}`
        );
    }
    expect(unexpected).toEqual([]);
  }
);

test('every contract about rights has a controlled defect', () => {
  expect(new Set(RIGHTS_DEFECTS.map(({ breaks }) => breaks))).toEqual(
    new Set(RIGHTS_INVARIANTS.map(({ id }) => id))
  );
});

test('a future sign-in must leave its refusal on the right device after recovery', async () => {
  const { faulty, correct, breaks } = present(
    RIGHTS_DEFECTS.find(
      (defect) => defect.breaks === 'commands.refusals-reach-the-sender'
    ),
    'the misdirected refusal'
  );
  const broken = await replayScenario(
    faulty,
    {
      target: faulty.id,
      fidelity: 'in-process',
      seed: 314,
      input: null,
      network: null,
      decisions: null,
      steps: [
        {
          action: 'asksWithASignInFromTheFuture',
          args: ['ada', 'requestPersonalDataExport', -1],
        },
      ],
    },
    null
  );
  expect(broken.failure).toMatchObject({ invariant: breaks, phase: 'settle' });
  const repaired = await replayScenario(correct, broken.scenario, null);
  expect(repaired.failure).toBeNull();
  expect(repaired.features).toContain('fired:asksWithASignInFromTheFuture');
  expect(repaired.checks[breaks]).toBe(1);
});

knownDefectSuite(RIGHTS_DEFECTS, {
  ...DEFECT_SEARCH,
  scenariosPerBatch: 10,
  minimizingReplays: 20,
});
