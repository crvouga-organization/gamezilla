import { observationDue } from './freshness';
import type {
  Competitor,
  Evidence,
  Flow,
  Knowledge,
  Observation,
} from './knowledge-model';
import {
  bullets,
  imageOf,
  type Page,
  page,
  recordLink,
  screaming,
  table,
} from './markdown-text';

function qualityText(quality: Observation['quality']): string {
  return quality === null ? 'not rated' : `${String(quality.rating)}/5`;
}

function observationBlock(entry: Observation, due: string): string {
  const head = [
    entry.availability,
    `${entry.kind}, ${entry.verification}`,
    qualityText(entry.quality),
    `observed ${entry.observedAt.slice(0, 10)}`,
    `review by ${due}`,
  ].join(' · ');
  return [
    `#### ${entry.id}`,
    head,
    entry.statement,
    ...(entry.quality === null ? [] : [`**Why.** ${entry.quality.reason}`]),
    ...(entry.limitations.length === 0
      ? []
      : [`**Limits.** ${entry.limitations.join(' ')}`]),
    ...(entry.evidence.length === 0
      ? []
      : [
          `Evidence: ${entry.evidence.map((id) => recordLink(id, 'folder')).join(', ')}`,
        ]),
    ...entry.history.map(
      (past) =>
        `Earlier (${past.at.slice(0, 10)}, ${past.availability}): ${past.statement} ${past.reason}`
    ),
  ].join('\n\n');
}

function flowBlock(flow: Flow, from: 'root' | 'folder'): string {
  const section = (name: string, items: readonly string[]): string[] =>
    items.length === 0 ? [] : [`**${name}**\n\n${bullets(items)}`];
  return [
    `### ${flow.id}`,
    `**${flow.title}**`,
    `${flow.journey} · ${flow.game ?? 'any game'} · ${flow.verification} · ${String(flow.steps.length)} steps · ${flow.observedAt.slice(0, 10)}`,
    flow.objective,
    ...section('Before', flow.preconditions),
    ...section('Entry points', flow.entryPoints),
    table(
      ['#', 'Who', 'Action', 'Result', 'Evidence'],
      flow.steps.map((step, index) => [
        String(index + 1),
        step.actor,
        step.action,
        step.result,
        step.evidence.map((id) => recordLink(id, from)).join(' '),
      ])
    ),
    `**Complete when.** ${flow.completion}`,
    ...section('Branches', flow.branches),
    ...section('Recovery', flow.recovery),
    ...section('What works', flow.strengths),
    ...section('Friction', flow.friction),
    ...section('Limits', flow.limitations),
  ].join('\n\n');
}

function evidenceBlock(entry: Evidence, from: 'root' | 'folder'): string {
  const where =
    entry.url === ''
      ? 'address not recorded'
      : entry.url.startsWith('http')
        ? `[source](${entry.url})`
        : `\`${entry.url}\``;
  const size =
    entry.viewport === null
      ? ''
      : ` · ${String(entry.viewport.width)}×${String(entry.viewport.height)}`;
  const image = imageOf(entry, from);
  return [
    `#### ${entry.id}`,
    `**${entry.title}**`,
    `${entry.platform}${size} · ${entry.auth} · ${entry.role} · ${entry.method} · ${entry.capturedAt} · ${where}`,
    entry.description,
    ...(image === '' ? [] : [image]),
    ...(entry.limitations.length === 0
      ? []
      : [`**Limits.** ${entry.limitations.join(' ')}`]),
  ].join('\n\n');
}

function competitorRecord(entry: Competitor, knowledge: Knowledge): Page {
  const { priority, access } = entry;
  return page(`rivals/${screaming(entry.id)}`, entry.name, [
    `[Index](../INDEX.md) · [${entry.url}](${entry.url}) · ${entry.category} · ${entry.platforms.join(', ')} · games: ${entry.games.join(', ') || 'none of ours'}`,
    entry.summary,
    `Relevance ${String(priority.relevance)}, quality ${String(priority.quality)}, popularity ${String(priority.popularity)}, innovation ${String(priority.innovation)} (1 to 5). ${priority.reason}`,
    ...(entry.audience.exception === null
      ? []
      : [`**Kept as an exception.** ${entry.audience.exception}`]),
    `**Access.** ${access.automation}. ${access.note}`,
    `## Strengths\n\n${bullets(entry.strengths)}`,
    `## Weaknesses\n\n${bullets(entry.weaknesses)}`,
    '## Not known',
    ...entry.gaps.map((gap) =>
      [`#### ${gap.id}`, `**${gap.subject}** ${gap.reason}`, gap.detail].join(
        '\n\n'
      )
    ),
    '## Observations',
    ...entry.observations.map((observation) =>
      observationBlock(
        observation,
        observationDue(observation, entry, knowledge)
      )
    ),
    '## Flows',
    ...entry.flows.map((flow) => flowBlock(flow, 'folder')),
    '## Evidence',
    ...entry.evidence.map((evidence) => evidenceBlock(evidence, 'folder')),
  ]);
}

function ourRecord(knowledge: Knowledge): Page {
  const { ours } = knowledge;
  return page('OURS.md', 'Our own product', [
    `[Index](INDEX.md) · audited ${ours.auditedAt.slice(0, 10)} at \`${ours.revision.slice(0, 12)}\``,
    'Each record comes from source code, tests or live captures of the deployed product. Ratings are a critical outside judgement.',
    '## Capabilities',
    ...ours.capabilities.map((entry) =>
      [
        `#### ours.${entry.feature}${entry.game === null ? '' : `.${entry.game}`}`,
        `${entry.status} · ${qualityText(entry.quality)}`,
        entry.statement,
        ...(entry.quality === null ? [] : [`**Why.** ${entry.quality.reason}`]),
        ...(entry.limitations.length === 0
          ? []
          : [`**Limits.** ${entry.limitations.join(' ')}`]),
        `Proof: ${entry.proof
          .map((proof) =>
            proof.kind === 'observed'
              ? recordLink(proof.path, 'root')
              : `[${proof.kind}](../../../../libs/${proof.path})`
          )
          .join(', ')}`,
      ].join('\n\n')
    ),
    '## Flows',
    ...ours.flows.map((flow) => flowBlock(flow, 'root')),
    '## Evidence',
    ...ours.evidence.map((evidence) => evidenceBlock(evidence, 'root')),
  ]);
}

export function recordPages(knowledge: Knowledge): Page[] {
  return [
    ourRecord(knowledge),
    ...knowledge.competitors.map((entry) => competitorRecord(entry, knowledge)),
  ];
}
