import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const file =
  'platform/testing/exploratory-testing-shared/src/bounded-exploration.ts';
const test = 'tests/determinism.property.test.ts';
const search =
  'platform/testing/deterministic-scenario-shared/src/fault-exploration.ts';
const network =
  'platform/testing/deterministic-scenario-shared/src/network-exploration.ts';
const races = 'tests/fault-races.test.ts';
const probes =
  'platform/testing/exploratory-testing-shared/src/exploratory-campaign.ts';
const walks =
  'platform/testing/exploratory-testing-shared/src/exploratory-scenarios.ts';
const schedules =
  'platform/testing/exploratory-testing-shared/src/schedule-exploration.ts';
const suites =
  'platform/testing/exploratory-testing-shared/src/exploratory-suite.ts';
const deadlineTest = 'tests/deadline-exploration.test.ts';
const armed = 'tests/armed-fault.test.ts';
const mutants: readonly Mutant[] = [
  {
    file: suites,
    test: 'tests/proven-rules.test.ts',
    id: 'accept-a-rule-that-cannot-fail',
    find: '.filter((id) => !proven.has(id))',
    replace: '.filter(() => false)',
    evidence: /\(fail\) a rule that no planted defect breaks/,
  },
  {
    file: suites,
    test: 'tests/scenario-sweep.test.ts',
    id: 'accept-a-listed-command-that-no-longer-exists',
    find: 'if (!scenario.steps.every(target.accepts)) refuse(target, scenario);',
    replace: '',
    evidence: /\(fail\) a listed command that no longer exists proves nothing/,
  },
  {
    file: suites,
    test: 'tests/scenario-sweep.test.ts',
    id: 'accept-a-listed-command-that-nobody-carried-out',
    find: 'if (commands.skipped > 0) refuse(target, scenario);',
    replace: '',
    evidence: /\(fail\) a listed command nobody could carry out proves nothing/,
  },
  {
    file: suites,
    test: 'tests/scenario-sweep.test.ts',
    id: 'end-a-sweep-with-the-first-scenario-that-passes',
    find: 'if (found === null) continue;',
    replace: 'if (found === null) break;',
    evidence: /\(fail\) a sweep names every listed scenario/,
  },
  {
    file: network,
    test: races,
    id: 'credit-settlement-send',
    find: 'if (!span || message < span.from || message >= span.to) return false;',
    replace: '',
    evidence: /\(fail\) a send shifted into settlement/,
  },
  {
    file: 'platform/testing/exploratory-testing-shared/src/strategies.ts',
    test: 'tests/fault-walk.test.ts',
    id: 'skip-delivery-probe',
    find: 'if (network && deliveryChanges(network, base).length)',
    replace: 'if (false)',
    evidence: /\(fail\) a network profile needs a targeted delivery/,
  },
  {
    file: search,
    test: deadlineTest,
    id: 'skip-retry-interruption',
    find: 'if (!outcome.failure) follow.interrupt(outcome, change, deadline);',
    replace: '',
    evidence: /\(fail\) a second fault can interrupt/,
  },
  {
    file: search,
    test: deadlineTest,
    id: 'credit-missing-deadline',
    find: 'reachedDeadline(outcome, { ...during, at })',
    replace: 'true',
    evidence: /\(fail\) a retry without the original deadline/,
  },
  {
    file: 'platform/testing/deterministic-scenario-shared/src/outcome.ts',
    test: 'tests/fault-walk.test.ts',
    id: 'credit-unchecked-recovery',
    find: 'recovery.every((id) => (outcome.checks[id] ?? 0) > 0)',
    replace: 'true',
    evidence: /\(fail\) a confirmed sweep cannot borrow recovery/,
  },
  {
    file: search,
    test: deadlineTest,
    id: 'credit-another-phase',
    find: 'site.phase === phase &&',
    replace: '',
    evidence: /\(fail\) a different phase cannot confirm/,
  },
  {
    file: search,
    test: deadlineTest,
    id: 'ignore-post-fault-timers',
    find: 'if (search.deadlines) {',
    replace: 'if (false) {',
    evidence: /\(fail\) a retry deadline exists only/,
  },
  {
    file: 'platform/testing/deterministic-scenario-shared/src/outcome.ts',
    test: deadlineTest,
    id: 'skip-exact-deadline',
    find: '[delay, delay - 1, delay + 1]',
    replace: '[delay - 1, delay + 1]',
    evidence: /\(fail\) deadline branches straddle/,
  },
  {
    file: 'platform/testing/deterministic-scenario-shared/src/outcome.ts',
    test: 'tests/schedule-exploration.test.ts',
    id: 'spend-budget-on-early-races',
    find: 'const work = spread(steps, rng);',
    replace: 'const work = steps;',
    evidence: /\(fail\) a late bid is reachable/,
  },
  {
    file: schedules,
    test: 'tests/schedule-exploration.test.ts',
    id: 'postpone-paired-races',
    find: 'turn % 3 === 0 && doubles.pending()',
    replace: 'false',
    evidence: /\(fail\) two races can combine/,
  },
  {
    file: schedules,
    test: 'tests/exploratory-campaign.test.ts',
    id: 'discard-reordered-histories',
    find: 'if (picks.length > 0) search.observe?.(outcome);',
    replace: '',
    evidence: /\(fail\).* > a successful reordering/,
  },
  {
    file: walks,
    test: armed,
    id: 'leave-armed-faults-waiting',
    find: 'const meeting = draw % 2 === 0 ? towardsArmed(session, aim) : [];',
    replace: 'const meeting: string[] = [];',
    evidence: /\(fail\) stateful leads an armed fault/,
  },
  {
    file: walks,
    test: armed,
    id: 'leave-armed-faults-waiting-between-faults',
    find: 'const meeting = mayMeet ? towardsArmed(session, aim) : [];',
    replace: 'const meeting: string[] = [];',
    evidence: /\(fail\) faults leads an armed fault/,
  },
  {
    file: 'platform/testing/deterministic-scenario-shared/src/system-target.ts',
    test: armed,
    id: 'forget-a-waiting-fault',
    find: 'return since.length > 0 && !since.flat().some(({ fired }) => fired);',
    replace: 'return false;',
    evidence: /\(fail\) broad leads an armed fault/,
  },
  {
    file: walks,
    test: 'tests/exploration-corpus.test.ts',
    id: 'lose-prefix-decisions',
    find: 'return plan.base.decisions;',
    replace: 'return null;',
    evidence: /\(fail\) extending a lost acknowledgement/,
  },
  {
    file: walks,
    test: 'tests/exploration-corpus.test.ts',
    id: 'inherit-settlement-decisions',
    find: 'if (prefix > 0 && base?.decisions) session.resumeSampling();',
    replace: '',
    evidence: /\(fail\) extending a lost acknowledgement/,
  },
  {
    file: probes,
    test: 'tests/fault-walk.test.ts',
    id: 'replay-unrelated-tail',
    find: 'const timeline = base.timeline.slice(0, steps);',
    replace: 'const timeline = base.timeline;',
    evidence: /\(fail\) a short fault probe/,
  },
  {
    file: probes,
    test: 'tests/fault-walk.test.ts',
    id: 'ignore-late-fault-sites',
    find: 'return report.candidates === 0 ? exploreFaults(search) : report;',
    replace: 'return report;',
    evidence: /\(fail\) a probe uses the full walk/,
  },
  {
    file,
    test,
    id: 'allow-zero-probe-steps',
    find: 'assert.positiveInteger(budget.faultProbeSteps,',
    replace: 'assert.nonNegativeInteger(budget.faultProbeSteps,',
    evidence: /\(fail\) bounded exploration rejects 0 batches/,
  },
  {
    file: 'platform/testing/exploratory-testing-shared/src/confirm.ts',
    test: 'tests/exploratory-campaign.test.ts',
    id: 'forget-the-recorded-execution',
    find: 'let reference = args.original;',
    replace: 'let reference = undefined;',
    evidence: /\(fail\) two consistent replays/,
  },
  {
    file: search,
    test: races,
    id: 'isolate-faults-from-races',
    find: 'if (search.races) {',
    replace: 'if (false) {',
    evidence: /\(fail\) a retry accepted after closing/,
  },
  {
    file: search,
    test: races,
    id: 'credit-race-without-injection',
    find: 'fired: applied && retained(outcome, base, change)',
    replace: 'fired: applied',
    evidence: /\(fail\) a race that loses the original injection/,
  },
  {
    file: search,
    test: 'tests/fault-exploration.test.ts',
    id: 'credit-skipped-operation',
    find: 'if (intended) worked = accepted;',
    replace: 'if (intended) worked = true;',
    evidence: /\(fail\) a later hit cannot stand in/,
  },
  {
    file: network,
    test: races,
    id: 'deliver-all-copies-at-once',
    find: 'if (late > mean) delays.push([mean, late]);',
    replace: '',
    evidence: /\(fail\) a delayed duplicate can arrive/,
  },
  ...['budget.batches', 'budget.scenariosPerBatch', 'target.maxSteps'].map(
    (field) => ({
      file,
      test,
      id: `allow-zero-${field}`,
      find: `assert.positiveInteger(\n    ${field},`,
      replace: `assert.nonNegativeInteger(\n    ${field},`,
      evidence: /\(fail\) bounded exploration rejects 0 batches/,
    })
  ),
  {
    file,
    test,
    id: 'credit-unchecked-property',
    find: 'if ((tally.checks[id] ?? 0) === 0)',
    replace: 'if ((tally.checks[id] ?? 0) < 0)',
    evidence: /\(fail\) a blocked action cannot earn credit/,
  },
  {
    file,
    test: 'tests/fault-walk.test.ts',
    id: 'credit-fault-without-sweep',
    find: 'for (const fault of unswept)',
    replace: 'for (const fault of unswept.slice(0, 0))',
    evidence: /\(fail\) a fault fired during a walk/,
  },
  {
    file,
    test: 'tests/fault-walk.test.ts',
    id: 'credit-fault-without-work',
    find: 'for (const fault of withoutWork)',
    replace: 'for (const fault of withoutWork.slice(0, 0))',
    evidence: /\(fail\) a fault at the end of one run/,
  },
  {
    file: 'platform/testing/exploratory-testing-shared/src/minimize.ts',
    test,
    id: 'accept-unrelated-failure',
    find: 'if (outcome.failure?.fingerprint !== search.fingerprint)',
    replace: 'if (outcome.failure === null)',
    evidence: /\(fail\) minimization cannot substitute a different exception/,
  },
];

export const campaign = {
  poolId: 'exploratory-testing-shared-ts',
  entry: import.meta,
  mutants,
} satisfies ScriptedCampaign;
runMutations(campaign);
