import { isOffered, rankOpportunities } from './comparison';
import type { Knowledge } from './knowledge-model';

export type KnownIssue = {
  readonly number: number;
  readonly state: 'open' | 'closed';
  readonly body: string;
};

export type PlannedIssue = {
  readonly id: string;
  readonly title: string;
  readonly body: string;
};

export type IssuePlan = {
  readonly create: readonly PlannedIssue[];
  readonly held: readonly { readonly id: string; readonly reason: string }[];
};

type Opportunity = Knowledge['opportunities']['opportunities'][number];

export function issueMarker(id: string): string {
  return `<!-- competitive-opportunity:${id} -->`;
}

function verifiedSupport(knowledge: Knowledge, entry: Opportunity): string[] {
  const settled = new Set([
    ...knowledge.competitors.flatMap((competitor) => [
      ...competitor.observations
        .filter(
          (observation) =>
            isOffered(observation) || observation.verification === 'verified'
        )
        .map((observation) => observation.id),
      ...competitor.flows
        .filter((flow) => flow.verification === 'verified')
        .map((flow) => flow.id),
    ]),
    ...knowledge.ours.flows
      .filter((flow) => flow.verification === 'verified')
      .map((flow) => flow.id),
    ...knowledge.ours.evidence.map((evidence) => evidence.id),
  ]);
  return entry.evidence.filter((id) => settled.has(id));
}

function issueBody(entry: Opportunity, support: readonly string[]): string {
  return [
    entry.problem,
    '',
    `**Principle.** ${entry.principle}`,
    '',
    `**Recommendation.** ${entry.recommendation}`,
    '',
    `**Avoid.** ${entry.avoid}`,
    '',
    `Games: ${entry.games === 'all' ? 'all' : entry.games.join(', ')}`,
    `Features: ${entry.features.join(', ')}`,
    `Impact ${String(entry.impact)}, confidence ${String(entry.confidence)}, effort ${String(entry.effort)} (1 to 5)`,
    '',
    'Evidence:',
    ...support.map((id) => `- \`${id}\``),
    '',
    `Read the records with \`bun run competitive query --feature ${entry.features[0] ?? ''}\`. The overview is in docs/competitive-intelligence/INDEX.md. Confirm the problem in the current product before changing it.`,
    '',
    issueMarker(entry.id),
  ].join('\n');
}

function holdReason(
  opportunity: Opportunity,
  support: readonly string[],
  limits: Knowledge['policy']['issues']
): string | null {
  if (opportunity.status !== 'proposed')
    return `status is ${opportunity.status}`;
  if (
    opportunity.impact < limits.minimumImpact ||
    opportunity.confidence < limits.minimumConfidence
  )
    return 'impact or confidence is below the policy';
  return support.length < limits.minimumEvidence
    ? `${String(support.length)} verified records, ${String(limits.minimumEvidence)} needed`
    : null;
}

export function planIssues(
  knowledge: Knowledge,
  known: readonly KnownIssue[]
): IssuePlan {
  const limits = knowledge.policy.issues;
  const create: PlannedIssue[] = [];
  const held: { id: string; reason: string }[] = [];
  const open = known.filter(
    (issue) =>
      issue.state === 'open' && issue.body.includes('competitive-opportunity:')
  ).length;
  for (const { opportunity } of rankOpportunities(knowledge)) {
    const { id, title } = opportunity;
    const existing = known.find((issue) =>
      issue.body.includes(issueMarker(id))
    );
    const support = verifiedSupport(knowledge, opportunity);
    const reason =
      existing === undefined
        ? holdReason(opportunity, support, limits)
        : `issue #${String(existing.number)} is ${existing.state}`;
    if (reason !== null) held.push({ id, reason });
    else if (open + create.length >= limits.maximumOpen)
      held.push({ id, reason: 'the limit of open issues is reached' });
    else create.push({ id, title, body: issueBody(opportunity, support) });
  }
  return { create, held };
}
