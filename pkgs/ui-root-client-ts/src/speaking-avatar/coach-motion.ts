import { duration } from '@pkgs/ui-root-shared-ts/motion';
import type { CoachMood } from './index';

const SETTLED: Keyframe = { transform: 'none', easing: 'ease-in-out' };
const REACTIONS = {
  calm: ['translateY(5%) scaleY(.94)', 'translateY(-2%)'],
  kind: ['rotate(-6deg) translateY(3%)', 'rotate(2deg)'],
  curious: ['translate(3%, -4%) rotate(8deg)', 'rotate(6deg)'],
  thinking: ['rotate(-6deg) translateY(-2%)', 'rotate(-4deg)'],
  pleased: [
    'translateY(5%) scaleY(.92)',
    'translateY(-8%) rotate(-4deg)',
    'translateY(2%)',
  ],
  delighted: [
    'scale(1.06, .88)',
    'translateY(-12%) rotate(-8deg)',
    'scale(1.04, .94)',
    'translateY(-6%) rotate(5deg)',
  ],
  surprised: ['translateY(-8%) scale(1.08)', 'translateY(3%) scale(.98)'],
  concerned: ['rotate(-7deg)', 'rotate(4deg)', 'rotate(-3deg)'],
  alarmed: [
    'translate(-5%, -6%) rotate(-8deg)',
    'rotate(4deg)',
    'rotate(-2deg)',
  ],
} satisfies Record<CoachMood, string[]>;

export function reactToLine(face: HTMLElement, mood: CoachMood) {
  const gestures = REACTIONS[mood].map((transform) => ({
    ...SETTLED,
    transform,
  }));
  const time = mood === 'delighted' ? duration.celebrate : duration.wobble;
  const motion = face.animate([SETTLED, ...gestures, SETTLED], time);
  void motion.finished.catch(() => undefined);
  return () => motion.cancel();
}

const CLOSED = '1 .28';
const ROUND = '.66 1.35';
const WIDE = '1.09 .93';
const OPEN = '.96 1.34';

function vowelAndPauseFrames(text: string) {
  const shapes = [CLOSED];
  for (const [beat] of text.toLowerCase().matchAll(/[aeiouy]+|[,.!?]+/g)) {
    if (/^[,.!?]/.test(beat)) shapes.push(CLOSED);
    else if (/^[ou]/.test(beat)) shapes.push(ROUND, CLOSED);
    else if (/^[ei]/.test(beat)) shapes.push(WIDE, CLOSED);
    else shapes.push(OPEN, CLOSED);
  }
  return shapes.map((scale) => ({ scale }));
}

export function articulateLine(
  mouth: HTMLElement,
  line: string,
  length: number | null
) {
  if (!length || !Number.isFinite(length) || length <= 0) return undefined;
  const motion = mouth.animate(vowelAndPauseFrames(line), length);
  void motion.finished.catch(() => undefined);
  return () => motion.cancel();
}
