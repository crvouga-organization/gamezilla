import type {
  Layer,
  Obligation,
  SpecKind,
} from '@platform/conformance-shared/evidence';
import { generateCases } from '@platform/dmn-shared/cases';
import type { DmnDecision } from '@platform/dmn-shared/model';
import { parseDmn } from '@platform/dmn-shared/model';
import { objectiveId } from '@platform/openslo-shared/check';
import type { AlertPolicy } from '@platform/openslo-shared/model';
import { parseOpenSlo } from '@platform/openslo-shared/parse';

export type RequiredEvidence = {
  readonly id: string;
  readonly layer: Layer;
  readonly cases?: readonly string[];
  readonly outputs?: readonly string[];
  readonly byCapability?: ReadonlyMap<string, readonly string[]>;
};

const app = 'application decision';
const client = 'client gating';
const server = 'server enforcement';
const matched = [
  'chess',
  'Connect Four',
  'Battleship',
  'Classic Quoridor',
  'Word Tiles',
  'Pong',
  'Light Cycles Duel',
  'secret pick',
].map((game) => `server enforcement in ${game}`);
const rated = ['chess', 'counting race', 'solo count'].map(
  (game) => `server enforcement of the rated result in ${game}`
);

const observersByDecision: Readonly<Record<string, readonly string[]>> = {
  'assistant-observation': ['semantic observation'],
  'daily-bug-report-limit': [app, server],
  'daily-online-game-limit': [app, server],
  'daily-puzzle-hint-limit': [app, server],
  'daily-puzzle-play-limit': [app, server],
  'daily-matched-game-limit': [app, ...matched],
  'matched-game-watch-access': [app, client, ...matched],
  'unfinished-game-limit': [app, client, ...matched],
  'daily-puzzle-limit': [app, client, server, ...rated],
  access: [app, client, server],
  'game-session-access': [app, client, server],
  'profile-appearance': [app, client, server],
  'puzzle-management-access': [app, client, server],
  'puzzle-content-access': [app, client, server],
  'hosting-limit': [app, client, server],
  'space-roles': [app, client, server],
  'observatory-access': [app, server],
  'test-billing-provider-access': [app, server],
  'privacy-access': [app, server],
  'friend-request-reach': [app, server],
  'friend-request-roles': [app, server],
  'profile-audience': [app, server],
  'space-invite-reach': [app, server],
};
export function observerProblem(id: string): string | null {
  return Object.hasOwn(observersByDecision, id) &&
    observersByDecision[id]?.length
    ? null
    : `Declare required observers for decision ${id}`;
}

function observers(id: string) {
  const list = observersByDecision[id];
  const problem = observerProblem(id);
  if (problem || !list) throw new Error(problem ?? id);
  return list;
}

function comparisons(d: DmnDecision): RequiredEvidence[] {
  const vectors = generateCases(d);
  const byCapability = new Map<string, string[]>();
  for (const vector of vectors) {
    const capability = vector.input['what they want to do'];
    if (typeof capability !== 'string') continue;
    const ids = byCapability.get(capability) ?? [];
    ids.push(vector.id);
    byCapability.set(capability, ids);
  }
  const cases = vectors.map((v) => v.id);
  return observers(d.id).map((observer) => {
    const outputs = d.outputs
      .map((o) => o.name)
      .filter((field) => {
        if (
          observer !== app &&
          [
            'profile-audience',
            'space-roles',
            'friend-request-roles',
            'friend-request-reach',
            'space-invite-reach',
          ].includes(d.id)
        )
          return field === 'answer';
        if (!observer.startsWith(server)) return true;
        if (
          [
            'access',
            'observatory-access',
            'privacy-access',
            'test-billing-provider-access',
          ].includes(d.id)
        )
          return field === 'answer';
        return field !== 'offer';
      });
    return {
      id: `agree:${d.id}:${observer}`,
      layer: 'implementation',
      cases,
      outputs,
      byCapability,
    };
  });
}

function serviceObjectives(
  source: string,
  policies: readonly AlertPolicy[],
  layer: Layer
) {
  const result: RequiredEvidence[] = [];
  const parsed = parseOpenSlo(source);
  if (!parsed.ok) throw new Error(parsed.issues.join('\n'));
  for (const slo of parsed.doc.slos) {
    for (const objective of slo.objectives)
      result.push({
        id: objectiveId(slo.name, objective.displayName),
        layer,
      });
    if (layer !== 'release') continue;
    for (const policy of policies) {
      if (policy.labels['slo']?.includes(slo.name))
        result.push({ id: `alert:${slo.name}:${policy.name}`, layer });
    }
  }
  return result;
}

export function requiredEvidence(
  spec: { readonly kind: SpecKind; readonly live: boolean },
  source: string,
  policies: readonly AlertPolicy[]
): RequiredEvidence[] {
  if (spec.kind !== 'objectives' && spec.kind !== 'decisions') return [];
  const layer = spec.live ? 'release' : 'implementation';
  const result: RequiredEvidence[] = [
    { id: 'valid', layer: 'specification' },
    { id: 'bound', layer },
  ];
  if (spec.kind === 'decisions') {
    const parsed = parseDmn(source);
    if (!parsed.ok) throw new Error(parsed.issues.join('\n'));
    for (const d of parsed.definitions.decisions) {
      result.push(
        { id: `complete:${d.id}`, layer: 'specification' },
        { id: `consistent:${d.id}`, layer: 'specification' },
        ...comparisons(d)
      );
    }
  } else {
    result.push(...serviceObjectives(source, policies, layer));
  }
  return result;
}

function difference(
  expected: readonly string[],
  observed: readonly string[] | undefined
): string | null {
  const seen = new Set(observed);
  const missing = expected.filter((id) => !seen.has(id));
  if (missing.length)
    return `missing ${String(missing.length)} including ${missing[0]}`;
  if (seen.size !== expected.length || observed?.length !== expected.length)
    return 'unexpected or repeated values';
  return null;
}

export function comparisonProblem(
  expected: RequiredEvidence,
  actual: Obligation,
  capability?: string
): string | null {
  if (!expected.cases || !expected.outputs) return null;
  const outputs = difference(expected.outputs, actual.outputs);
  if (outputs) return `observed outputs: ${outputs}`;
  if (capability && expected.byCapability?.size) {
    const ids = expected.byCapability.get(capability);
    if (!ids?.length) return 'no generated inputs for this capability';
    const seen = new Set(actual.cases);
    const absent = ids.filter((id) => !seen.has(id));
    return absent.length
      ? `missing ${String(absent.length)} comparisons including ${absent[0]}`
      : null;
  }
  return difference(expected.cases, actual.cases);
}
