import type { DinosaurParts } from './catalog';

export type Activity =
  | 'walk'
  | 'wave'
  | 'play'
  | 'rest'
  | 'celebrate'
  | 'dance'
  | 'hello'
  | 'pet'
  | 'idle';
export type Encounter = 'asked' | 'playing' | 'declined' | 'ambient';
export type Performance = {
  encounter?: Encounter | undefined;
  other?: DinosaurParts['personality'];
  repeat?: number | undefined;

  action: Activity;
  turn?: number;
  delay?: number;
  facing?: number;
  zoom?: number;
};
export const idle: Performance = { action: 'idle' };
export function isAtDefaultView(cue: Performance): boolean {
  return (cue.zoom ?? 1) === 1 && cue.action === 'idle';
}
const duration: Record<Activity, number> = {
  walk: 3.24,
  wave: 2.18,
  play: 2.67,
  rest: 5,
  celebrate: 2.57,
  dance: 3.48,
  hello: 3.05,
  pet: 1.65,
  idle: 0,
};

type Foot = { lift: number; step: number };
type Vector = readonly [number, number, number, number];

function step(t: number): Foot {
  const x = Math.min(1, Math.max(0, t));
  const weight = x * x * (3 - 2 * x);
  return { lift: 0.205 * Math.sin(x * Math.PI), step: weight * 0.327 };
}
function stride(t: number): Foot {
  const front = step(t);
  const back = step(t - 2);
  return { lift: front.lift + back.lift, step: front.step - back.step };
}
function gait(action: Activity, progress: number): Vector {
  if (action !== 'walk' && action !== 'hello') return [0, 0, 0, 0];
  const cycle = progress * (action === 'hello' ? 1 : 2);
  const count = (cycle - Math.floor(cycle)) * 4;
  const a = stride(count),
    b = stride(count - 1);
  return [a.lift, a.step, b.lift, b.step];
}
function bounce(t: number) {
  const air = Math.max(0, 1 - (2 * t - 1) ** 2);
  return 0.235 * air;
}
function gesture(action: Activity, p: number, weight: number): Vector {
  const beat = p * Math.PI;
  switch (action) {
    case 'hello':
    case 'wave':
      return [weight * (1.18 + 0.34 * Math.sin(beat * 7)), 0, 0, 0];
    case 'dance':
      return [
        weight * (0.75 + 0.67 * Math.sin(beat * 8)),
        weight * (0.75 - 0.67 * Math.sin(beat * 8)),
        weight * 0.121 * Math.sin(beat * 8),
        0,
      ];
    case 'celebrate':
      return [weight * 1.77, weight * 1.77, 0, bounce((p * 3) % 1) * weight];
    case 'play':
      return [
        weight * 1.03,
        weight * 0.83,
        weight * 0.165 * Math.sin(beat * 4),
        bounce(p),
      ];
    case 'pet':
      return [weight * 0.41, weight * 0.42, weight * 0.06, weight * 0.112];
    default:
      return [0, 0, 0, 0];
  }
}
function solo(cue: Performance, age: number) {
  return {
    action: cue.action,
    elapsed: Math.max(0, age - (cue.delay ?? 0)),
    energy: 1,
    turn: cue.action === 'idle' ? (cue.turn ?? 0) * Math.PI : 0,
    nod: 0,
    offset: 0,
    foot: undefined,
  };
}
export function performanceFrame(
  look: DinosaurParts,
  cue: Performance,
  time: number,
  age: number
) {
  const trait = temperaments[look.personality];
  const motion = encounterPose(look.personality, cue, age) ?? solo(cue, age);
  const { action, elapsed: at, energy } = motion;
  const length = duration[action];

  const p = length === 0 ? 0 : Math.min(1, at * length ** -1);
  const weight = Math.min(1, Math.sin(Math.PI * p) * 3.65);
  const asleep = action === 'rest' ? weight : 0;
  const partner = Math.sign(cue.facing ?? 0);
  const spin = action === 'play' ? Math.PI * 2 * p * p * (3 - 2 * p) : 0;
  const step = motion.foot ?? gait(action, p);
  const [l, r, sway, jump] = gesture(action, p, weight);
  const pose: Vector = [l * energy, r * energy, sway * energy, jump * energy];
  const head: Vector = [
    time * trait.tempo + motion.offset,
    asleep,
    weight * trait.tilt * energy + motion.nod,
    cue.zoom ?? 1,
  ];
  return {
    pose,
    step,
    head,
    spin: (partner < 0 ? -spin : spin) + motion.turn,
    partner,
  };
}
export type Frame = ReturnType<typeof performanceFrame>;

type Trait = DinosaurParts['personality'];
type Manner = {
  tempo: number;
  tilt: number;
  initiative: number;
  reach: number;
  wait: number;
  energy: number;
  favorite: Activity;
};
export const temperaments: Record<Trait, Manner> = {
  easygoing: {
    tempo: 1,
    tilt: 0.14,
    initiative: 3,
    reach: 0.82,
    wait: 0.42,
    energy: 0.84,
    favorite: 'wave',
  },
  bouncy: {
    tempo: 1.31,
    tilt: 0.18,
    initiative: 5,
    reach: 1,
    wait: 0.16,
    energy: 1.08,
    favorite: 'celebrate',
  },
  curious: {
    tempo: 1.09,
    tilt: 0.29,
    initiative: 6,
    reach: 1.06,
    wait: 0.24,
    energy: 0.85,
    favorite: 'wave',
  },
  proud: {
    tempo: 0.88,
    tilt: -0.15,
    initiative: 4,
    reach: 0.67,
    wait: 0.35,
    energy: 0.94,
    favorite: 'dance',
  },
  shy: {
    tempo: 0.82,
    tilt: -0.19,
    initiative: 1,
    reach: 0.27,
    wait: 1.04,
    energy: 0.46,
    favorite: 'wave',
  },
  sleepy: {
    tempo: 0.61,
    tilt: 0.08,
    initiative: 2,
    reach: 0.43,
    wait: 0.87,
    energy: 0.51,
    favorite: 'rest',
  },
};
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};
function approachStride(t: number, reach: number) {
  const x = clamp(t);
  return [
    Math.sin(Math.PI * x) * 0.144 * reach,
    ease(x) * 0.303 * reach,
  ] as const;
}
function approach(t: number, reach: number) {
  const [lift, step] = approachStride(t * 2, reach);
  const [other, follow] = approachStride(t * 2 - 1, reach);
  return [lift, step, other, follow] as const;
}
function encounterGesture(
  cue: Performance,
  lead: boolean,
  trait: Manner
): Activity {
  const phase = cue.encounter;
  if (!phase || phase === 'declined') return 'idle';
  if (phase === 'asked') return lead ? 'wave' : 'idle';
  if (phase === 'playing') return cue.action;
  if (!lead) return trait.favorite === 'rest' ? 'idle' : 'wave';
  return (cue.turn ?? 0) % 3 === 2 ? 'wave' : trait.favorite;
}
function leadRole(cue: Performance, trait: Manner, other: Manner) {
  const left = (cue.facing ?? 0) > 0;
  if (cue.encounter !== 'ambient') return left;
  if (trait.initiative === other.initiative)
    return left === ((cue.turn ?? 0) % 2 === 0);
  return trait.initiative > other.initiative;
}
type Timing = {
  phase: Performance['encounter'];
  lead: boolean;
  age: number;
  response: number;
  walkOut: number;
};
function travel({ phase, lead, age, response, walkOut }: Timing) {
  const walkIn = (age - response) * 0.94;
  if (phase === 'asked') return lead ? walkIn : 0;
  if (phase === 'declined') return lead ? 1 - age * 0.85 : 0;
  if (phase === 'ambient') return Math.min(walkIn, walkOut);
  if (phase === 'playing') return Math.min(lead ? 1 : age * 1.9, walkOut);
  return 0;
}
function observe(
  { phase, lead, age, walkOut }: Timing,
  trait: Manner,
  side: number
) {
  const attention = phase
    ? ease(age * 1.65) * (phase === 'asked' ? 1 : ease(walkOut))
    : 0;
  const tilt = trait.tilt * (lead ? 1 : -0.72);
  const notice = age - (lead ? 0.12 : 0.84);
  const nod =
    phase === 'declined'
      ? -0.145 * Math.sin(Math.PI * clamp(age * 0.74))
      : tilt * Math.sin(Math.PI * clamp(notice * 0.66));
  const turn =
    side * ((attention - 1) * 0.46 + attention * (lead ? 0.09 : -0.035));
  return { nod, turn };
}
function timing(cue: Performance, trait: Manner, other: Manner, age: number) {
  const phase = cue.encounter;
  const lead = leadRole(cue, trait, other);
  const response = lead ? trait.wait * 0.46 : trait.wait + 0.83;
  const close = phase === 'ambient' ? 4.86 : 3.24;
  return { phase, lead, age, response, walkOut: (close + 1.28 - age) * 0.78 };
}
function elapsed(
  cue: Performance,
  trait: Manner,
  { age, lead, response, phase }: Timing
) {
  if (phase === 'playing' && cue.action !== 'wave') {
    const delay = cue.action === 'dance' ? 0.31 : trait.wait * 0.44;
    return Math.max(0, age - delay);
  }
  const start = response + (lead ? 0.67 : 0.38);
  return Math.max(0, age - start) * (0.88 + trait.tempo * 0.12);
}
export function encounterPose(
  personality: Trait,
  cue: Performance,
  age: number
) {
  if (!cue.other) return;
  const trait = temperaments[personality];
  const beat = timing(cue, trait, temperaments[cue.other], age);
  const side = (cue.facing ?? 0) > 0 ? 1 : -1;
  const fatigue = Math.max(0.55, 1 - 0.12 * (cue.repeat ?? 0));
  return {
    action: encounterGesture(cue, beat.lead, trait),
    elapsed: elapsed(cue, trait, beat),
    ...observe(beat, trait, side),
    energy: trait.energy * fatigue * (beat.phase === 'ambient' ? 0.79 : 1),
    offset: side < 0 ? 1.71 : 0.26,
    foot: approach(travel(beat), trait.reach * fatigue),
  };
}
