import {
  type ComparisonRow,
  compareFeatures,
  compareGame,
  compareJourney,
  rankOpportunities,
  scoreboard,
  VERDICT_MEANING,
  VERDICTS,
} from './comparison';
import { CHOICES, decisionFor, gapRows } from './decisions';
import { landscape } from './discovery';
import { dueDates } from './freshness';
import type { Evidence, Knowledge } from './knowledge-model';
import { featureCoverage, procedureLines } from './knowledge-query';
import {
  bullets,
  competitorPage,
  fragmentOf,
  imageOf,
  type Page,
  page,
  recordLink,
  screaming,
  table,
} from './markdown-text';
import { compareText } from './ordering';

function oursCell(row: ComparisonRow, from: 'root' | 'folder'): string {
  if (row.ours === null) return 'not audited';
  const id = `ours.${row.ours.feature}${row.ours.game === null ? '' : `.${row.ours.game}`}`;
  const target = from === 'root' ? 'OURS.md' : '../OURS.md';
  const rating =
    row.ours.quality === null ? '' : ` ${String(row.ours.quality.rating)}/5`;
  return `[${row.ours.status}${rating}](${target}#${fragmentOf(id)})`;
}

function bestCell(row: ComparisonRow, from: 'root' | 'folder'): string {
  if (row.best === null) return '';
  const { quality } = row.best.observation;
  return `${recordLink(row.best.observation.id, from)}${quality === null ? '' : ` ${String(quality.rating)}/5`}`;
}

function comparisonTable(
  rows: readonly ComparisonRow[],
  from: 'root' | 'folder'
): string {
  return table(
    ['Feature', 'Verdict', 'Ours', 'Best rival seen', 'Rivals on record'],
    rows.map((row) => [
      `${row.feature.name}${row.game === null || from === 'folder' ? '' : ` (${row.game})`}`,
      row.verdict,
      oursCell(row, from),
      bestCell(row, from),
      String(row.standings.length),
    ])
  );
}

function audienceText(count: number | null): string {
  return count === null
    ? ''
    : String(count).replaceAll(/\B(?=(?:\d{3})+$)/g, ',');
}

function registryPage(knowledge: Knowledge): Page {
  const rivals = [...knowledge.competitors].sort(
    (a, b) =>
      b.priority.popularity - a.priority.popularity ||
      b.priority.relevance - a.priority.relevance ||
      compareText(a.id, b.id)
  );
  return page('RIVALS.md', 'Rival registry', [
    '[Index](INDEX.md)',
    'Most used first. Audience is US App Store ratings, Android downloads and the Tranco rank of the website, where known. The rank of Discord, LinkedIn and the New York Times covers the whole site.',
    table(
      [
        'Rival',
        'Games',
        'Store ratings',
        'Android downloads',
        'Site rank',
        'Relevance',
        'Quality',
        'Popularity',
        'Innovation',
        'Observations',
        'Flows',
        'Evidence',
        'Access',
      ],
      rivals.map((entry) => [
        `[${entry.name}](${competitorPage(entry.id, 'root')})`,
        entry.games.join(', '),
        audienceText(entry.audience.storeRatings),
        audienceText(entry.audience.androidDownloads),
        audienceText(entry.audience.siteRank),
        String(entry.priority.relevance),
        String(entry.priority.quality),
        String(entry.priority.popularity),
        String(entry.priority.innovation),
        String(entry.observations.length),
        String(entry.flows.length),
        String(entry.evidence.length),
        entry.access.automation,
      ])
    ),
    '## Coverage by game',
    table(
      ['Game', 'Registered', 'Studied', 'Undecided store candidates'],
      landscape(knowledge).map((entry) => [
        entry.game,
        String(entry.registered),
        String(entry.studied),
        entry.undecided
          .slice(0, 4)
          .map((candidate) => `[${candidate.name}](${candidate.url})`)
          .join(', '),
      ])
    ),
  ]);
}

function featurePage(knowledge: Knowledge): Page {
  const rows = compareFeatures(knowledge);
  return page('FEATURES.md', 'Feature catalog', [
    '[Index](INDEX.md)',
    bullets(
      VERDICTS.map((verdict) => `**${verdict}**: ${VERDICT_MEANING[verdict]}`)
    ),
    ...knowledge.taxonomy.families.flatMap((family) => [
      `## ${family.name}\n\n${family.question}`,
      comparisonTable(
        rows.filter((row) => row.feature.family === family.id),
        'root'
      ),
    ]),
  ]);
}

function gamePages(knowledge: Knowledge): Page[] {
  return knowledge.taxonomy.games.map((game) => {
    const rows = compareGame(knowledge, game.id);
    const rivals = knowledge.competitors.filter((entry) =>
      entry.games.includes(game.id)
    );
    const flows = [
      ...knowledge.ours.flows,
      ...rivals.flatMap((entry) => entry.flows),
    ].filter((flow) => flow.game === game.id);
    const behind = rows.filter((row) => row.score > 0);
    return page(`games/${screaming(game.id)}`, game.name, [
      `[Index](../INDEX.md) · rivals: ${rivals.map((entry) => `[${entry.name}](${competitorPage(entry.id, 'folder')})`).join(', ') || 'none large enough yet'}`,
      '## Largest gaps',
      comparisonTable(
        [...behind]
          .sort(
            (a, b) =>
              b.score - a.score || compareText(a.feature.id, b.feature.id)
          )
          .slice(0, 12),
        'folder'
      ),
      '## Every feature',
      comparisonTable(rows, 'folder'),
      '## Flows',
      bullets(
        flows.map(
          (flow) =>
            `${recordLink(flow.id, 'folder')} ${flow.title} (${String(flow.steps.length)} steps)`
        )
      ),
    ]);
  });
}

function journeyPage(knowledge: Knowledge): Page {
  return page('JOURNEYS.md', 'Journeys side by side', [
    '[Index](INDEX.md)',
    'Step counts are the recorded steps of each flow. They show the shape of a journey and are not a stopwatch.',
    ...knowledge.taxonomy.journeys.flatMap((journey) => [
      `## ${journey.name}\n\n${journey.objective}`,
      table(
        ['Who', 'Flow', 'Game', 'Steps', 'Works', 'Friction'],
        compareJourney(knowledge, journey.id).map((row) => [
          row.owner === 'ours' ? '**ours**' : row.owner,
          recordLink(row.flow.id, 'root'),
          row.flow.game ?? '',
          String(row.presses),
          row.flow.strengths[0] ?? '',
          row.flow.friction[0] ?? '',
        ])
      ),
    ]),
  ]);
}

function screenPage(knowledge: Knowledge): Page {
  const all: Evidence[] = [
    ...knowledge.ours.evidence,
    ...knowledge.competitors.flatMap((entry) => entry.evidence),
  ];
  return page('SCREENS.md', 'Screen gallery', [
    '[Index](INDEX.md)',
    'Every screenshot on record, most used rivals first. Pictures of rival products belong to their owners and are kept here for comparison and commentary.',
    ...knowledge.taxonomy.screens.flatMap((screen) => {
      const shown = all.filter((entry) => entry.screen === screen.id);
      const visible = shown.filter(
        (entry) => entry.image !== null && !entry.image.path.endsWith('.mp4')
      );
      return [
        `## ${screen.name}`,
        visible
          .map(
            (entry) =>
              `${imageOf(entry, 'root')}\n\n${recordLink(entry.id, 'root')} ${entry.title}`
          )
          .join('\n\n') || '_No image is kept here._',
      ];
    }),
  ]);
}

function gapPage(knowledge: Knowledge): Page {
  const every = compareFeatures(knowledge);
  const ordered = (wanted: (row: ComparisonRow) => boolean): string =>
    comparisonTable(
      every
        .filter(wanted)
        .sort(
          (a, b) =>
            b.score - a.score ||
            b.feature.weight - a.feature.weight ||
            compareText(a.feature.id, b.feature.id) ||
            compareText(a.game ?? '', b.game ?? '')
        ),
      'root'
    );
  return page('GAPS.md', 'Gaps and advantages', [
    '[Index](INDEX.md)',
    'Ordered by feature weight, severity and how many rivals offer it. A gap is a prompt to think, not an instruction to copy.',
    `## Missing\n\n${ordered((row) => row.verdict === 'missing')}`,
    `## Incomplete\n\n${ordered((row) => row.verdict === 'incomplete')}`,
    `## Behind on quality\n\n${ordered((row) => row.verdict === 'behind')}`,
    `## Ours is ahead\n\n${ordered((row) => row.verdict === 'ahead')}`,
    `## Seen only in ours\n\n${ordered((row) => row.verdict === 'unmatched')}`,
  ]);
}

function decisionPage(knowledge: Knowledge): Page {
  const decided = gapRows(knowledge).flatMap((row) => {
    const decision = decisionFor(knowledge, row);
    return decision === null ? [] : [{ row, decision }];
  });
  return page('DECISIONS.md', 'What we do about each gap', [
    '[Index](INDEX.md)',
    'Every gap has one decision, most valuable gap first. Validation fails when a gap has none, and when a closed gap still has one.',
    ...(['fix', 'fixed', 'leave'] as const).map((choice) =>
      [
        `## ${choice}`,
        CHOICES[choice],
        table(
          ['Feature', 'Verdict', 'Ours', 'Why', 'Pull requests', 'Look again'],
          decided
            .filter((entry) => entry.decision.choice === choice)
            .map(({ row, decision }) => [
              `${row.feature.name}${row.game === null ? '' : ` (${row.game})`}`,
              row.verdict,
              oursCell(row, 'root'),
              decision.reason,
              decision.pullRequests.map((id) => `#${String(id)}`).join(', '),
              decision.revisit ?? '',
            ])
        ),
      ].join('\n\n')
    ),
  ]);
}

function opportunityPage(knowledge: Knowledge): Page {
  return page('OPPORTUNITIES.md', 'Prioritised opportunities', [
    '[Index](INDEX.md)',
    'These are recommendations, kept apart from observed facts. Priority is impact times confidence, divided by effort.',
    ...rankOpportunities(knowledge).map(({ opportunity, priority }) =>
      [
        `## ${opportunity.title}`,
        `Priority ${String(priority)} · ${opportunity.kind} · impact ${String(opportunity.impact)} · confidence ${String(opportunity.confidence)} · effort ${String(opportunity.effort)} · ${opportunity.status} · games: ${opportunity.games === 'all' ? 'all' : opportunity.games.join(', ')}`,
        `**Problem.** ${opportunity.problem}`,
        `**Principle.** ${opportunity.principle}`,
        `**Recommendation.** ${opportunity.recommendation}`,
        `**Avoid.** ${opportunity.avoid}`,
        ...(opportunity.assumptions.length === 0
          ? []
          : [`**Unproven.** ${opportunity.assumptions.join(' ')}`]),
        `Evidence: ${opportunity.evidence.map((id) => recordLink(id, 'root')).join(', ')}`,
      ].join('\n\n')
    ),
  ]);
}

function tally(values: readonly string[]): string[][] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1] || compareText(a[0], b[0]))
    .map(([name, count]) => [name, String(count)]);
}

function answeredTable(knowledge: Knowledge): string {
  return table(
    ['Rival', 'Applicable', 'Observed', 'Explained by a gap', 'Open', 'Images'],
    knowledge.competitors.map((entry) => {
      const coverage = featureCoverage(knowledge.taxonomy, entry);
      return [
        `[${entry.name}](${competitorPage(entry.id, 'root')})`,
        String(coverage.applicable),
        String(coverage.observed),
        String(coverage.explained),
        String(coverage.open.length),
        String(entry.evidence.filter((item) => item.image !== null).length),
      ];
    })
  );
}

function coveragePage(knowledge: Knowledge): Page {
  const observations = knowledge.competitors.flatMap(
    (entry) => entry.observations
  );
  const gaps = knowledge.competitors.flatMap((entry) =>
    entry.gaps.map((gap) => ({ gap, competitor: entry }))
  );
  const months = tally(
    dueDates(knowledge).map((entry) => entry.due.slice(0, 7))
  ).sort((a, b) => compareText(a[0] ?? '', b[0] ?? ''));
  return page('COVERAGE.md', 'Coverage and freshness', [
    '[Index](INDEX.md)',
    '## Features answered by rival\n\nA feature is answered by an observation, or explained by a gap that says why it is not known. Anything else is open research.',
    answeredTable(knowledge),
    '## Verification\n\nA record that is not verified is not proof of anything about the rival.',
    table(
      ['Status', 'Observations'],
      tally(observations.map((entry) => entry.verification))
    ),
    '## Availability',
    table(
      ['Availability', 'Observations'],
      tally(observations.map((entry) => entry.availability))
    ),
    '## Records due for review\n\nDates follow the freshness policy. `bun run competitive status` lists what is due today.',
    table(['Month', 'Records'], months),
    '## Not accessible or not explored',
    table(
      ['Rival', 'Subject', 'Reason', 'Detail'],
      gaps.map(({ gap, competitor }) => [
        `[${competitor.name}](${competitorPage(competitor.id, 'root')}#${fragmentOf(gap.id)})`,
        gap.subject,
        gap.reason,
        gap.detail,
      ])
    ),
    '## Features without a rival record',
    bullets(
      compareFeatures(knowledge)
        .filter((row) => row.standings.length === 0)
        .map((row) => row.feature.name)
    ),
    '## Research runs',
    table(
      ['Run', 'Scope', 'Done', 'Failed', 'Skipped'],
      knowledge.runs.map((run) => [
        run.id,
        run.scope,
        ...(['done', 'failed', 'skipped'] as const).map((status) =>
          String(run.units.filter((unit) => unit.status === status).length)
        ),
      ])
    ),
  ]);
}

function changePage(knowledge: Knowledge): Page {
  const changes = [...knowledge.changes.changes].sort(
    (a, b) => compareText(b.detectedAt, a.detectedAt) || compareText(a.id, b.id)
  );
  return page('CHANGES.md', 'Recent rival changes', [
    '[Index](INDEX.md)',
    'Found by replaying recorded journeys. A pending change needs a person or an agent to decide whether it matters.',
    table(
      [
        'Detected',
        'Capture',
        'Review',
        'Appeared',
        'Disappeared',
        'Records it supports',
        'Note',
      ],
      changes.map((entry) => [
        entry.detectedAt.slice(0, 10),
        recordLink(entry.evidence, 'root'),
        entry.review,
        entry.added.join('; '),
        entry.removed.join('; '),
        knowledge.competitors
          .filter((rival) => rival.id === entry.competitor)
          .flatMap((rival) => rival.observations)
          .filter((record) => record.evidence.includes(entry.evidence))
          .map((record) => recordLink(record.id, 'root'))
          .join(', '),
        entry.note,
      ])
    ),
  ]);
}

function scoreboardTable(knowledge: Knowledge): string {
  return table(
    ['Rival', 'Behind', 'Level', 'Ahead', 'Only ours', 'Unproven'],
    scoreboard(knowledge).map(({ rival, score }) => [
      `[${rival.name}](${competitorPage(rival.id, 'root')})`,
      String(score.behind),
      String(score.level),
      String(score.ahead),
      String(score.onlyOurs),
      String(score.unproven),
    ])
  );
}

function indexPage(knowledge: Knowledge): Page {
  const { competitors, taxonomy } = knowledge;
  const count = (pick: (entry: (typeof competitors)[number]) => number) =>
    String(competitors.reduce((sum, entry) => sum + pick(entry), 0));
  const verdicts = compareFeatures(knowledge).map((row) => row.verdict);
  return page('INDEX.md', 'Competitive intelligence', [
    'What rival products really do, with evidence, compared with our own product. See who beats us with `bun run competitive scoreboard`, then where with `bun run competitive compare chess-com`, then what to build with `bun run competitive compare chess-com --feature rematch`.',
    bullets([
      '[Opportunities](OPPORTUNITIES.md): what to do next, in order',
      '[Gaps and advantages](GAPS.md)',
      '[What we do about each gap](DECISIONS.md)',
      '[Feature catalog](FEATURES.md)',
      '[Journeys side by side](JOURNEYS.md)',
      '[Screen gallery](SCREENS.md)',
      '[Rival registry](RIVALS.md)',
      '[Our own product](OURS.md)',
      '[Recent rival changes](CHANGES.md)',
      '[Coverage and freshness](COVERAGE.md)',
      '[Research procedure](PROCEDURE.md)',
    ]),
    `Games: ${taxonomy.games.map((game) => `[${game.name}](games/${screaming(game.id)})`).join(', ')}`,
    table(
      ['Recorded', 'Count'],
      [
        ['Rivals registered', String(competitors.length)],
        [
          'Rivals studied',
          String(
            competitors.filter((entry) => entry.observations.length > 0).length
          ),
        ],
        ['Observations', count((entry) => entry.observations.length)],
        ['Flows', count((entry) => entry.flows.length)],
        ['Evidence records', count((entry) => entry.evidence.length)],
        ['Known unknowns', count((entry) => entry.gaps.length)],
      ]
    ),
    '## Where ours stands\n\nOne verdict per feature, or per feature and game where our audit went game by game. See the [feature catalog](FEATURES.md) for the meaning of each.',
    table(['Verdict', 'Features'], tally(verdicts)),
    '## Ours against each rival\n\nMost used first. Behind counts features that ours lacks, has in part or does less well. Unproven means one side has no rating or no evidence, so nobody can claim a win.',
    scoreboardTable(knowledge),
    '## First opportunities',
    bullets(
      rankOpportunities(knowledge)
        .slice(0, 8)
        .map(
          ({ opportunity }) =>
            `[${opportunity.title}](OPPORTUNITIES.md#${fragmentOf(opportunity.title)})`
        )
    ),
  ]);
}

export function overviewPages(knowledge: Knowledge): Page[] {
  return [
    indexPage(knowledge),
    registryPage(knowledge),
    featurePage(knowledge),
    ...gamePages(knowledge),
    journeyPage(knowledge),
    screenPage(knowledge),
    gapPage(knowledge),
    decisionPage(knowledge),
    opportunityPage(knowledge),
    coveragePage(knowledge),
    changePage(knowledge),
    page('PROCEDURE.md', 'Research procedure', [
      '[Index](INDEX.md)',
      procedureLines(knowledge.procedure).join('\n'),
      '## Commands',
      '`bun run competitive help` prints every command with its options.',
    ]),
  ];
}
