const JOURNEYS = {
  classic: [
    'opening',
    'keyboard-wall-cancellation',
    'place-a-wall',
    'refuse-a-crossing-wall',
    'keep-a-path-open',
    'pawn-identity-and-keyboard',
    'precise-coordinates',
    'rotate-wall-preview',
    'reach-opposite-edge',
    'watching',
    'no-walls-left',
    'won',
    'lost',
  ],
  hill: [
    'opening',
    'keyboard-wall-cancellation',
    'four-player-round',
    'recover-wall-placement',
    'precise-coordinates',
    'precise-wall-preview',
    'pass-and-continue',
    'reach-the-hill',
    'waiting-for-others',
    'won',
    'lost',
  ],
} as const;

const VARIANTS = ['classic', 'hill'] as const;
const WIDTHS = [390, 768, 1440] as const;

export const QUORIDOR_STATES_PER_SWEEP = 6;

type Variant = keyof typeof JOURNEYS;
type Width = (typeof WIDTHS)[number];

export function quoridorJourneys(variant: Variant) {
  return JOURNEYS[variant];
}

function parts(journeys: readonly string[]): string[][] {
  const count = Math.ceil(journeys.length / QUORIDOR_STATES_PER_SWEEP);
  const size = Math.ceil(journeys.length / count);
  return Array.from({ length: count }, (_, part) =>
    journeys.slice(part * size, (part + 1) * size)
  );
}

function sweepParts(variant: Variant, width: Width, repeat: number) {
  const again = repeat > 1 ? ` repeat ${repeat}` : '';
  return parts(JOURNEYS[variant]).map((journeys, part) => ({
    title: `storybook integration: quoridor overhaul ${variant} ${width} dark part ${part + 1}${again}`,
    variant,
    width,
    repeat,
    journeys,
  }));
}

function variantSweeps(variant: Variant) {
  return WIDTHS.flatMap((width) =>
    (width === 390 ? [1, 2, 3] : [1]).flatMap((repeat) =>
      sweepParts(variant, width, repeat)
    )
  );
}

export function quoridorSweeps() {
  return VARIANTS.flatMap(variantSweeps);
}
