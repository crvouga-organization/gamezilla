import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const file = 'product/play/game-simulation-shared/src/simulation-inputs.ts';
const test = 'tests/simulation-inputs.property.test.ts';
const replay = /\(fail\) reordered duplicate deliveries/;
const timing = /\(fail\) invalid timing and corrupt restores/;
const capacity = /\(fail\) superseded controls immediately release capacity/;

const mutants: readonly Mutant[] = [
  {
    id: 'invert-sequence-priority',
    file,
    test,
    evidence: replay,
    find: 'return a.sequence - b.sequence;',
    replace: 'return b.sequence - a.sequence;',
  },
  {
    id: 'accept-already-committed-sequence',
    file,
    test,
    evidence: replay,
    find: 'input.sequence <= (this.acknowledged.get(input.playerId) ?? 0)',
    replace: 'false',
  },
  {
    id: 'alias-incoming-packet',
    file,
    test,
    evidence: replay,
    find: 'this.pending.push(structuredClone(input))',
    replace: 'this.pending.push(input)',
  },
  {
    id: 'admit-input-after-tick-commits',
    file,
    test,
    evidence: timing,
    find: 'input.tick <= committedTick',
    replace: 'input.tick < committedTick',
  },
  {
    id: 'admit-one-extra-future-tick',
    file,
    test,
    evidence: timing,
    find: 'input.tick - committedTick > this.options.maxInputLeadTicks',
    replace: 'input.tick - committedTick > this.options.maxInputLeadTicks + 1',
  },
  {
    id: 'overfill-command-queue',
    file,
    test,
    evidence: capacity,
    find: 'this.pending.length >= this.options.maxQueuedInputs',
    replace: 'this.pending.length > this.options.maxQueuedInputs',
  },
  {
    id: 'retain-superseded-input',
    file,
    test,
    evidence: capacity,
    find: 'input.tick > tick &&',
    replace: 'input.tick > tick ||',
  },
];

export const campaign = {
  poolId: 'game-simulation-shared-ts',
  entry: import.meta,
  mutants,
} satisfies ScriptedCampaign;
runMutations(campaign);
