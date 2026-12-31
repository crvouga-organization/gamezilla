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

const source = 'product/play/game-simulation-shared/src';
const STRIDE = {
  file: `${source}/simulation-playhead.ts`,
  test: 'tests/simulation-stride.test.ts',
};
const STREAM = {
  file: `${source}/simulation-playback.ts`,
  test: 'tests/position-stream.test.ts',
};

const evenPictures: readonly Mutant[] = [
  {
    ...STRIDE,
    id: 'hurry-after-the-playhead',
    evidence: /\(fail\) a playhead that moved away is caught up with gently/,
    find: 'const SLIDE = 0.1;',
    replace: 'const SLIDE = 0.25;',
  },
  {
    ...STRIDE,
    id: 'take-a-late-picture-for-another-display',
    evidence: /\(fail\) a picture drawn a little early or late/,
    find: 'const SAME_RATE_TICKS = 0.025;',
    replace: 'const SAME_RATE_TICKS = 0.001;',
  },
  {
    ...STRIDE,
    id: 'follow-every-wobble-of-the-playhead',
    evidence: /\(fail\) every picture of a 60 Hz display/,
    find: 'const HELD_WITHIN_TICKS = 0.75;',
    replace: 'const HELD_WITHIN_TICKS = 0.3;',
  },
  {
    ...STREAM,
    id: 'plan-a-picture-back-in-time',
    evidence: /\(fail\) news that arrives late never plans a picture back/,
    find: 'const FARTHEST_PICTURES_AHEAD = 6;',
    replace: 'const FARTHEST_PICTURES_AHEAD = 1;',
  },
  {
    ...STREAM,
    id: 'wait-for-a-clock-that-was-set-back',
    evidence: /\(fail\) a clock that was set back is followed/,
    find: 'return last > now + FARTHEST_PICTURES_AHEAD * pictureEveryMs(beat);',
    replace: 'return last > now + Infinity * pictureEveryMs(beat);',
  },
  {
    ...STREAM,
    id: 'leave-the-planned-picture-as-it-was',
    evidence: /\(fail\) news changes the picture that is still to be seen/,
    find: 'return isStillToBeSeen ? seenAt : nextSeenAt(beat, seenAt, now);',
    replace: 'return nextSeenAt(beat, seenAt, now + Number(isStillToBeSeen));',
  },
  {
    ...STREAM,
    id: 'lose-a-position-nobody-took',
    evidence: /\(fail\) a position nobody took yet is offered again/,
    find: 'if (!publish(next)) return wake.setIn(RETRY_MS);',
    replace: 'if (!publish(next)) wake.setIn(RETRY_MS);',
  },
  {
    file: `${source}/simulation-dispatch.ts`,
    test: 'tests/simulation-dispatch.test.ts',
    id: 'wait-for-a-late-worker',
    evidence: /\(fail\) the picture moves on at every refresh/,
    find: 'return isPictureLate(beat, madeFor, seenAt);',
    replace: 'return isPictureLate(beat, madeFor, madeFor);',
  },
];

const BEAT = {
  file: 'platform/std/clock-shared/src/display-beat.ts',
  test: '../../../platform/std/clock-shared/tests/display-beat.test.ts',
};

const steadyBeat: readonly Mutant[] = [
  {
    ...BEAT,
    id: 'believe-every-told-refresh-time',
    evidence: /\(fail\) refreshes told in whole milliseconds/,
    find: 'expected + off * PULL',
    replace: 'frameAt',
  },
  {
    ...BEAT,
    id: 'let-the-beat-jump',
    evidence: /\(fail\) a better guess of when refreshes happen/,
    find: 'return this.offsetMs + off * PULL;',
    replace: 'return offsetMs;',
  },
  {
    ...BEAT,
    id: 'take-a-left-out-refresh-for-a-slower-display',
    evidence: /\(fail\) a page that leaves out every third refresh/,
    find: 'Math.max(1, Math.round(gapMs / this.everyMs))',
    replace: '1',
  },
];

export const campaign = {
  poolId: 'game-simulation-shared-ts',
  entry: import.meta,
  mutants: [...mutants, ...evenPictures, ...steadyBeat],
} satisfies ScriptedCampaign;
runMutations(campaign);
