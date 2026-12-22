import * as z from 'zod';
import { SLUG } from './knowledge-primitives';

const slug = z.string().regex(SLUG);
const target = {
  role: z
    .enum([
      'button',
      'link',
      'tab',
      'textbox',
      'checkbox',
      'radio',
      'menuitem',
      'option',
      'combobox',
      'heading',
      'img',
      'switch',
    ])
    .optional(),
  name: z.string().optional(),
  text: z.string().optional(),
  selector: z.string().optional(),
  exact: z.boolean().optional(),
  nth: z.number().int().min(0).optional(),
};
const common = {
  actor: slug.optional(),
  optional: z.boolean().optional(),
};
const fraction = z.number().min(0).max(1);
const point = z.strictObject({ x: fraction, y: fraction });

export const stepSchema = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('goto'), url: z.string(), ...common }),
  z.strictObject({ do: z.literal('click'), ...target, ...common }),
  z.strictObject({
    do: z.literal('fill'),
    value: z.string(),
    ...target,
    ...common,
  }),
  z.strictObject({
    do: z.literal('select'),
    value: z.string(),
    ...target,
    ...common,
  }),
  z.strictObject({ do: z.literal('press'), key: z.string(), ...common }),
  z.strictObject({
    do: z.literal('tap-at'),
    selector: z.string(),
    at: point,
    ...common,
  }),
  z.strictObject({
    do: z.literal('drag'),
    selector: z.string(),
    path: z.array(point).min(2).max(40),
    ...common,
  }),
  z.strictObject({
    do: z.literal('scroll'),
    pixels: z.number().int(),
    ...common,
  }),
  z.strictObject({
    do: z.literal('wait'),
    ms: z.number().int().max(20_000),
    ...common,
  }),
  z.strictObject({ do: z.literal('wait-for'), ...target, ...common }),
  z.strictObject({
    do: z.literal('remember'),
    as: slug,
    from: z.enum(['url', 'value', 'text']),
    ...target,
    ...common,
  }),
  z.strictObject({
    do: z.literal('capture'),
    id: slug,
    title: z.string().min(2).max(160),
    screen: slug,
    describes: z.string().min(12).max(900),
    limitations: z.array(z.string().min(12)).optional(),
    ...common,
  }),
]);

export const VIEWPORTS = {
  desktop: { width: 1280, height: 800, platform: 'web-desktop' },
  tablet: { width: 820, height: 1180, platform: 'web-tablet' },
  phone: { width: 390, height: 844, platform: 'web-mobile' },
} as const;

export const manifestSchema = z.strictObject({
  competitor: slug,
  mask: z.array(z.string()),
  volatile: z.array(z.string().min(3)).optional(),
  journeys: z.array(
    z.strictObject({
      id: slug,
      title: z.string().min(2).max(160),
      game: slug.nullable(),
      features: z.array(slug),
      viewport: z.enum(['desktop', 'tablet', 'phone']),
      actors: z.array(slug).min(1).max(4),
      steps: z.array(stepSchema).min(1).max(80),
    })
  ),
});

export type Step = z.infer<typeof stepSchema>;
export type Manifest = z.infer<typeof manifestSchema>;
export type Journey = Manifest['journeys'][number];

export type StagedCapture = {
  readonly id: string;
  readonly step: string;
  readonly title: string;
  readonly screen: string;
  readonly describes: string;
  readonly limitations: readonly string[];
  readonly url: string;
  readonly capturedAt: string;
  readonly actor: string;
  readonly game: string | null;
  readonly platform: 'web-desktop' | 'web-tablet' | 'web-mobile';
  readonly viewport: { readonly width: number; readonly height: number };
  readonly landmarks: readonly string[];
  readonly sha256: string;
  readonly dhash: string;
  readonly file: string;
};

export const stagedCaptureSchema: z.ZodType<StagedCapture> = z.strictObject({
  id: z.string(),
  step: z.string(),
  title: z.string(),
  screen: slug,
  describes: z.string(),
  limitations: z.array(z.string()),
  url: z.string(),
  capturedAt: z.string(),
  actor: slug,
  game: slug.nullable(),
  platform: z.enum(['web-desktop', 'web-tablet', 'web-mobile']),
  viewport: z.strictObject({ width: z.number(), height: z.number() }),
  landmarks: z.array(z.string()),
  sha256: z.string(),
  dhash: z.string(),
  file: z.string(),
});

export type JourneyOutcome =
  | { readonly status: 'done'; readonly captures: readonly StagedCapture[] }
  | {
      readonly status: 'failed' | 'refused';
      readonly captures: readonly StagedCapture[];
      readonly detail: string;
    };

export function manifestProblems(manifest: Manifest): string[] {
  const problems: string[] = [];
  const journeys = new Set<string>();
  for (const journey of manifest.journeys) {
    const at = `${manifest.competitor}/${journey.id}`;
    if (journeys.has(journey.id)) problems.push(`${at}: duplicate journey`);
    journeys.add(journey.id);
    const captures = journey.steps.flatMap((step) =>
      step.do === 'capture' ? [step.id] : []
    );
    if (captures.length === 0) problems.push(`${at}: captures nothing`);
    if (new Set(captures).size !== captures.length)
      problems.push(`${at}: duplicate capture id`);
    for (const step of journey.steps) {
      if (step.actor !== undefined && !journey.actors.includes(step.actor))
        problems.push(`${at}: unknown actor ${step.actor}`);
    }
  }
  return problems;
}

export function orphanedCaptures(
  owner: {
    readonly id: string;
    readonly evidence: readonly {
      readonly id: string;
      readonly manifestStep: string | null;
    }[];
  },
  manifest: Manifest | undefined
): string[] {
  const steps = new Set(
    manifest?.journeys.flatMap((journey) =>
      journey.steps.flatMap((step) =>
        step.do === 'capture' ? [`${journey.id}.${step.id}`] : []
      )
    )
  );
  return owner.evidence
    .filter((entry) => entry.manifestStep !== null)
    .filter((entry) => !steps.has(entry.manifestStep ?? ''))
    .map((entry) => `${entry.id}: no manifest step can repeat this capture`);
}
