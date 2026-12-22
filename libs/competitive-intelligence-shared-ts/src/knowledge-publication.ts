import { hashDistance, landmarkOverlap } from './capture-signature';
import type { StagedCapture } from './exploration-manifest';
import type { Competitor, Evidence, Observation } from './knowledge-model';
import type { Changes, Policy } from './operations-model';
import { byId } from './ordering';

export type Change = Changes['changes'][number];

export type Publication = {
  readonly evidence: readonly Evidence[];
  readonly changes: readonly Change[];
  readonly images: readonly { readonly from: string; readonly to: string }[];
  readonly added: number;
  readonly confirmed: readonly string[];
  readonly reused: number;
};

type Access = Pick<Competitor, 'id' | 'access' | 'evidence'>;

function imagePath(competitor: string, sha256: string): string {
  return `docs/competitive-intelligence/images/${competitor}-${sha256.slice(0, 16)}.webp`;
}

function exactTwin(
  known: readonly Evidence[],
  staged: StagedCapture
): Evidence['image'] {
  const twin = known.find((entry) => entry.image?.sha256 === staged.sha256);
  return twin?.image ?? null;
}

function toEvidence(
  staged: StagedCapture,
  image: NonNullable<Evidence['image']>
): Evidence {
  return {
    id: staged.id,
    title: staged.title,
    description: staged.describes,
    url: staged.url,
    capturedAt: staged.capturedAt,
    platform: staged.platform,
    viewport: { ...staged.viewport },
    auth: 'anonymous',
    role: staged.actor,
    screen: staged.screen,
    game: staged.game,
    method: 'browser-automation',
    manifestStep: staged.step,
    landmarks: [...staged.landmarks],
    image,
    limitations: [...staged.limitations],
  };
}

export type Comparison = {
  readonly same: boolean;
  readonly distance: number;
  readonly overlap: number;
};

export function compareCaptures(
  before: Evidence,
  after: StagedCapture,
  policy: Policy['capture']
): Comparison {
  const hash = before.image?.dhash ?? null;
  const distance = hash === null ? 64 : hashDistance(hash, after.dhash);
  const overlap = landmarkOverlap(before.landmarks, after.landmarks);
  return {
    distance,
    overlap,
    same:
      overlap >= policy.minLandmarkOverlap &&
      (distance <= policy.maxVisualDistance || overlap >= 0.9),
  };
}

function changeOf(
  competitor: string,
  before: Evidence,
  after: StagedCapture,
  comparison: Comparison
): Change {
  const earlier = new Set(before.landmarks);
  const later = new Set(after.landmarks);
  return {
    id: `${after.id}.${after.capturedAt.slice(0, 10)}`,
    competitor,
    evidence: after.id,
    detectedAt: after.capturedAt,
    previousCapture: before.capturedAt,
    visualDistance: comparison.distance,
    landmarkOverlap: Math.round(comparison.overlap * 100) / 100,
    added: after.landmarks.filter((entry) => !earlier.has(entry)).slice(0, 12),
    removed: before.landmarks.filter((entry) => !later.has(entry)).slice(0, 12),
    dhash: after.dhash,
    landmarks: [...after.landmarks],
    review: 'pending',
    note: '',
  };
}

function confirm(before: Evidence, after: StagedCapture): Evidence {
  const sameDay =
    before.capturedAt.slice(0, 10) === after.capturedAt.slice(0, 10);
  return {
    ...before,
    capturedAt: sameDay ? before.capturedAt : after.capturedAt,
  };
}

function alreadyRecorded(
  known: readonly Change[],
  staged: StagedCapture,
  policy: Policy['capture']
): boolean {
  return known.some(
    (change) =>
      change.evidence === staged.id &&
      landmarkOverlap(change.landmarks, staged.landmarks) >=
        policy.minLandmarkOverlap &&
      hashDistance(change.dhash, staged.dhash) <= policy.maxVisualDistance
  );
}

function publishImage(
  competitor: Access,
  staged: StagedCapture,
  twin: Evidence['image']
): NonNullable<Evidence['image']> {
  if (twin !== null) return twin;
  const { sha256, dhash } = staged;
  return competitor.access.images === 'repository'
    ? {
        storage: 'repository',
        path: imagePath(competitor.id, sha256),
        sha256,
        dhash,
      }
    : { storage: 'withheld', sha256, dhash };
}

export function publishCaptures(
  competitor: Access,
  captures: readonly StagedCapture[],
  policy: Policy['capture'],
  recorded: readonly Change[] = []
): Publication {
  const evidence = new Map(competitor.evidence.map((e) => [e.id, e]));
  const changes: Change[] = [];
  const confirmed: string[] = [];
  const images: { from: string; to: string }[] = [];
  const tally = { added: 0, reused: 0 };
  for (const staged of captures) {
    const before = evidence.get(staged.id);
    if (before !== undefined) {
      const comparison = compareCaptures(before, staged, policy);
      if (comparison.same) {
        evidence.set(staged.id, confirm(before, staged));
        confirmed.push(staged.id);
      } else if (!alreadyRecorded(recorded, staged, policy))
        changes.push(changeOf(competitor.id, before, staged, comparison));
      continue;
    }
    const twin = exactTwin([...evidence.values()], staged);
    const image = publishImage(competitor, staged, twin);
    if (twin !== null) tally.reused += 1;
    else if (image.storage === 'repository')
      images.push({ from: staged.file, to: image.path });
    evidence.set(staged.id, toEvidence(staged, image));
    tally.added += 1;
  }
  return {
    evidence: [...evidence.values()].sort(byId),
    changes,
    images,
    confirmed,
    ...tally,
  };
}

export function renewObservations(
  competitor: Pick<Competitor, 'observations' | 'evidence'>,
  confirmed: readonly string[]
): Observation[] {
  const seen = new Set(confirmed);
  const captured = new Map(
    competitor.evidence.map((entry) => [entry.id, entry])
  );
  return competitor.observations.map((entry) => {
    const replayed = entry.evidence.flatMap((id) => {
      const evidence = captured.get(id);
      return evidence === undefined || evidence.manifestStep === null
        ? []
        : [evidence];
    });
    if (replayed.length === 0 || !replayed.every((item) => seen.has(item.id)))
      return entry;
    const latest = replayed
      .map((item) => item.capturedAt.slice(0, 10))
      .sort()
      .at(0);
    return latest === undefined || latest <= entry.observedAt.slice(0, 10)
      ? entry
      : { ...entry, observedAt: latest };
  });
}

export const AWAITING = 'Awaiting a description by someone who viewed it.';

export type OwnerCapture = {
  readonly path: string;
  readonly title: string;
  readonly sha256: string;
  readonly dhash: string | null;
  readonly capturedAt: string;
  readonly viewport: Evidence['viewport'];
};

export function adoptCaptures(
  competitor: Access,
  captures: readonly OwnerCapture[]
): Evidence[] {
  const known = new Set(
    competitor.evidence.flatMap((entry) =>
      entry.image?.storage === 'repository' ? [entry.image.path] : []
    )
  );
  const adopted = captures
    .filter((capture) => !known.has(capture.path))
    .map(
      (capture): Evidence => ({
        id: `${competitor.id}.owner.${capture.title}`,
        title: capture.title.replaceAll('-', ' '),
        description: AWAITING,
        url: '',
        capturedAt: capture.capturedAt,
        platform: 'web-desktop',
        viewport: capture.viewport,
        auth: 'not-recorded',
        role: 'player',
        screen: null,
        game: null,
        method: 'owner-capture',
        manifestStep: null,
        landmarks: [],
        image: {
          storage: 'repository',
          path: capture.path,
          sha256: capture.sha256,
          dhash: capture.dhash,
        },
        limitations: [
          'The exact address was not recorded. The date is when the file was first committed.',
        ],
      })
    );
  return [...competitor.evidence, ...adopted].sort(byId);
}
