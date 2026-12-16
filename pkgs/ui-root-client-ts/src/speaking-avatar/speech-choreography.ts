import { easing } from '@pkgs/ui-root-shared-ts/motion';

export type CompanionMood =
  | 'calm'
  | 'pleased'
  | 'delighted'
  | 'kind'
  | 'curious'
  | 'thinking'
  | 'surprised'
  | 'concerned'
  | 'alarmed';

type MouthShape =
  | 'rest'
  | 'closed'
  | 'narrow'
  | 'mid'
  | 'wide'
  | 'round'
  | 'open';

type WeightedToken = {
  readonly shape: MouthShape;
  readonly weight: number;
  readonly kind: 'speech' | 'pause';
};

const REST_SHAPE = { sx: 1, sy: 0.36, ty: 0 } as const;

const MOUTH_SHAPES: Readonly<
  Record<
    MouthShape,
    { readonly sx: number; readonly sy: number; readonly ty: number }
  >
> = {
  rest: REST_SHAPE,
  closed: { sx: 0.96, sy: 0.35, ty: 0 },
  narrow: { sx: 0.88, sy: 0.56, ty: 1 },
  mid: { sx: 0.95, sy: 0.78, ty: 1 },
  wide: { sx: 1.13, sy: 0.94, ty: 0 },
  round: { sx: 0.68, sy: 1.24, ty: 2 },
  open: { sx: 0.98, sy: 1.34, ty: 2 },
};

const STANDARD_EASE = easing.standard;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function classifyCluster(cluster: string): WeightedToken {
  if (/^[.!?]+$/.test(cluster))
    return { shape: 'rest', weight: 4, kind: 'pause' };
  if (/^[,:;—–]+$/.test(cluster))
    return { shape: 'rest', weight: 2.5, kind: 'pause' };
  if (/^\s+$/.test(cluster))
    return { shape: 'rest', weight: 0.35, kind: 'pause' };
  if (/^[mbp]+$/i.test(cluster))
    return { shape: 'closed', weight: 0.55, kind: 'speech' };
  if (/^[fv]+$/i.test(cluster))
    return { shape: 'narrow', weight: 0.6, kind: 'speech' };
  if (/^[a]+$/i.test(cluster))
    return { shape: 'open', weight: 1.35, kind: 'speech' };
  if (/^[ouw]+$/i.test(cluster))
    return { shape: 'round', weight: 1.25, kind: 'speech' };
  if (/^[eiy]+$/i.test(cluster))
    return { shape: 'wide', weight: 1.1, kind: 'speech' };
  return { shape: 'mid', weight: 0.45, kind: 'speech' };
}

export function tokenizeSpeechPhonetics(
  text: string
): readonly WeightedToken[] {
  const tokens: WeightedToken[] = [];
  const pattern =
    /[.!?]+|[,:;—–]+|\s+|[mbp]+|[fv]+|[a]+|[ouw]+|[eiy]+|[^a-z\s.,:;!?—–]+|[bcdfghjklmnpqrstvwxyz]+/gi;
  for (const [match] of text.matchAll(pattern)) {
    tokens.push(classifyCluster(match));
  }
  return tokens;
}

function sampleEnvelope(
  envelope: readonly number[] | null | undefined,
  offset: number
): number | null {
  if (!envelope || envelope.length === 0) return null;
  const index = Math.min(
    envelope.length - 1,
    Math.max(0, Math.round(offset * (envelope.length - 1)))
  );
  return envelope[index] ?? null;
}

function mouthTransform(
  shape: MouthShape,
  energy: number | null,
  mood: CompanionMood
): string {
  if (shape === 'rest' || shape === 'closed') {
    const rest = MOUTH_SHAPES[shape];
    return `translateY(${rest.ty}%) scale(${rest.sx}, ${rest.sy})`;
  }
  if (energy !== null && energy < 0.08) {
    return `translateY(${REST_SHAPE.ty}%) scale(${REST_SHAPE.sx}, ${REST_SHAPE.sy})`;
  }
  const base = MOUTH_SHAPES[shape];
  const energyGain = energy === null ? 1 : 0.55 + 0.65 * energy;
  const moodGain =
    mood === 'delighted' ? 1.08 : mood === 'calm' || mood === 'kind' ? 0.92 : 1;
  const sx = clamp(base.sx, 0.58, 1.15);
  const sy = clamp(base.sy * energyGain * moodGain, 0.35, 1.38);
  return `translateY(${base.ty}%) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
}

function dedupeOffsets(frames: Keyframe[]): Keyframe[] {
  const out: Keyframe[] = [];
  let prev = -1;
  for (const frame of frames) {
    const raw = typeof frame.offset === 'number' ? frame.offset : 0;
    const offset = clamp(Number(raw.toFixed(4)), 0, 1);
    if (offset <= prev) continue;
    prev = offset;
    out.push({ ...frame, offset });
  }
  if (out.length === 0 || out.at(-1)?.offset !== 1) {
    out.push({
      offset: 1,
      transform: mouthTransform('rest', null, 'calm'),
      easing: STANDARD_EASE,
    });
  }
  return out;
}

export function mouthKeyframes(
  text: string,
  durationMs: number,
  mood: CompanionMood,
  envelope?: readonly number[] | null
): Keyframe[] {
  const tokens = tokenizeSpeechPhonetics(text);
  const totalWeight = tokens.reduce((sum, token) => sum + token.weight, 0);
  if (totalWeight <= 0 || durationMs <= 0) {
    return [
      { offset: 0, transform: mouthTransform('rest', null, mood) },
      { offset: 1, transform: mouthTransform('rest', null, mood) },
    ];
  }
  const lead = clamp(20 / durationMs, 0.015, 0.08);
  const tail = 0.94;
  const span = Math.max(0.1, tail - lead);
  const frames: Keyframe[] = [
    {
      offset: 0,
      transform: mouthTransform('rest', null, mood),
      easing: STANDARD_EASE,
    },
    {
      offset: lead,
      transform: mouthTransform('rest', null, mood),
      easing: STANDARD_EASE,
    },
  ];
  let cursor = 0;
  for (const token of tokens) {
    const midOffset =
      lead + ((cursor + token.weight * 0.5) / totalWeight) * span;
    const energy = sampleEnvelope(envelope, midOffset);
    frames.push({
      offset: midOffset,
      transform: mouthTransform(token.shape, energy, mood),
      easing: STANDARD_EASE,
    });
    cursor += token.weight;
  }
  frames.push({
    offset: tail,
    transform: mouthTransform('rest', null, mood),
    easing: STANDARD_EASE,
  });
  frames.push({
    offset: 1,
    transform: mouthTransform('rest', null, mood),
    easing: STANDARD_EASE,
  });
  return dedupeOffsets(frames);
}

function moodHeadAccent(mood: CompanionMood): {
  readonly liftY: number;
  readonly tiltDeg: number;
  readonly scale: number;
} {
  switch (mood) {
    case 'delighted':
      return { liftY: -4, tiltDeg: -3, scale: 1.03 };
    case 'pleased':
      return { liftY: -2.5, tiltDeg: 2.5, scale: 1.015 };
    case 'kind':
      return { liftY: 2, tiltDeg: -3.5, scale: 1 };
    case 'curious':
      return { liftY: -1.5, tiltDeg: 4, scale: 1.01 };
    case 'thinking':
      return { liftY: -1, tiltDeg: -3, scale: 1 };
    case 'surprised':
      return { liftY: -3.5, tiltDeg: 2, scale: 1.025 };
    case 'concerned':
      return { liftY: 1.5, tiltDeg: -3, scale: 1 };
    case 'alarmed':
      return { liftY: -2, tiltDeg: 2.5, scale: 1.02 };
    default:
      return { liftY: -1.5, tiltDeg: 1.5, scale: 1 };
  }
}

function findBeatOffset(
  envelope: readonly number[] | null | undefined,
  from: number,
  to: number,
  fallback: number
): number {
  if (!envelope || envelope.length === 0) return fallback;
  const start = Math.floor(from * (envelope.length - 1));
  const end = Math.ceil(to * (envelope.length - 1));
  let bestIndex = start;
  let bestVal = -1;
  for (let i = start; i <= end; i++) {
    const val = envelope[i] ?? 0;
    if (val > bestVal) {
      bestVal = val;
      bestIndex = i;
    }
  }
  return bestVal > 0.15
    ? bestIndex / Math.max(1, envelope.length - 1)
    : fallback;
}

export function headSpeechKeyframes(
  text: string,
  durationMs: number,
  mood: CompanionMood,
  envelope?: readonly number[] | null
): Keyframe[] {
  const accent = moodHeadAccent(mood);
  const question = text.trim().endsWith('?');
  const firstBeat = clamp(
    findBeatOffset(envelope, 0.12, 0.35, 0.22),
    0.1,
    0.38
  );
  const secondBeat = clamp(
    findBeatOffset(envelope, 0.52, 0.78, 0.64),
    firstBeat + 0.16,
    0.82
  );
  const endTilt = question ? 3.5 : accent.tiltDeg * 0.35;
  const endLift = question ? -2 : 0;
  const dir = durationMs > 2200 ? -1 : 1;
  return [
    { offset: 0, transform: 'none', easing: STANDARD_EASE },
    {
      offset: Number(firstBeat.toFixed(4)),
      transform: `translateY(${accent.liftY}%) rotate(${accent.tiltDeg}deg) scale(${accent.scale})`,
      easing: STANDARD_EASE,
    },
    {
      offset: Number((firstBeat + (secondBeat - firstBeat) * 0.5).toFixed(4)),
      transform: 'translateY(0.8%) rotate(0deg) scale(1)',
      easing: STANDARD_EASE,
    },
    {
      offset: Number(secondBeat.toFixed(4)),
      transform: `translateY(${accent.liftY * 0.6}%) rotate(${(accent.tiltDeg * 0.7 * dir).toFixed(2)}deg)`,
      easing: STANDARD_EASE,
    },
    {
      offset: 0.9,
      transform: `translateY(${endLift}%) rotate(${endTilt}deg)`,
      easing: STANDARD_EASE,
    },
    { offset: 1, transform: 'none', easing: STANDARD_EASE },
  ];
}

const REACTIONS: Record<CompanionMood, readonly string[]> = {
  calm: ['translateY(2%) scaleY(.97)', 'translateY(-1%)'],
  kind: ['rotate(-3.5deg) translateY(2%)', 'rotate(1deg)'],
  curious: ['translate(2%, -2%) rotate(4.5deg)', 'rotate(3deg)'],
  thinking: ['rotate(-3.5deg) translateY(-1.5%)', 'rotate(-2deg)'],
  pleased: ['translateY(2.5%) scaleY(.96)', 'translateY(-3.5%) rotate(-2deg)'],
  delighted: [
    'scale(1.03, .95)',
    'translateY(-6%) rotate(-4deg)',
    'translateY(-2.5%) rotate(3deg)',
  ],
  surprised: ['translateY(-4.5%) scale(1.04)', 'translateY(1.5%) scale(.99)'],
  concerned: ['rotate(-3.5deg)', 'rotate(2deg)', 'rotate(-1.5deg)'],
  alarmed: [
    'translate(-2.5%, -3%) rotate(-4deg)',
    'rotate(2.5deg)',
    'rotate(-1deg)',
  ],
};

export function reactionKeyframes(mood: CompanionMood): Keyframe[] {
  const gestures = REACTIONS[mood].map((transform) => ({
    transform,
    easing: STANDARD_EASE,
  }));
  return [
    { transform: 'none', easing: STANDARD_EASE },
    ...gestures,
    { transform: 'none', easing: STANDARD_EASE },
  ];
}

export function crownLightKeyframes(
  text: string,
  durationMs: number,
  envelope?: readonly number[] | null
): Keyframe[] {
  if (durationMs <= 0) return [{ opacity: 0.45 }, { opacity: 0.45 }];
  const tokens = tokenizeSpeechPhonetics(text).filter(
    (t) => t.kind === 'speech'
  );
  const beats = Math.max(2, Math.min(8, tokens.length));
  const frames: Keyframe[] = [
    {
      offset: 0,
      opacity: 0.35,
      transform: 'scale(0.95)',
      easing: STANDARD_EASE,
    },
  ];
  for (let i = 1; i <= beats; i++) {
    const offset = Number((0.1 + (i / (beats + 1)) * 0.78).toFixed(4));
    const energy = sampleEnvelope(envelope, offset);
    const active = energy === null ? i % 2 === 1 : energy > 0.14;
    const opacity = active
      ? energy === null
        ? 0.9
        : 0.45 + 0.55 * energy
      : 0.32;
    const scale = active ? 1.06 : 0.96;
    frames.push({
      offset,
      opacity: Number(opacity.toFixed(3)),
      transform: `scale(${scale})`,
      easing: STANDARD_EASE,
    });
  }
  frames.push({
    offset: 1,
    opacity: 0.35,
    transform: 'scale(0.95)',
    easing: STANDARD_EASE,
  });
  return frames;
}
