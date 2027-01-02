import type { EvidenceRecord } from '@platform/conformance-shared/evidence';
import { renderLiveJourneyReportHtml } from './live-journey-report-html';
import type { JourneyVideoMetadata } from './live-journey-video';

export type FlowCategoryId =
  | 'sign-up'
  | 'subscribing'
  | 'multiplayer'
  | 'matchmaking'
  | 'other';

export type FlowCategoryMeta = {
  readonly id: FlowCategoryId;
  readonly label: string;
  readonly description: string;
};

export const FLOW_CATEGORIES: readonly FlowCategoryMeta[] = [
  {
    id: 'sign-up',
    label: 'Sign-ups & Auth',
    description: 'Account creation, Google sign-in handshake, and sign-out',
  },
  {
    id: 'subscribing',
    label: 'Subscribing & Billing',
    description:
      'Synthetic test-Stripe checkout, free trial activation, and portal cancellation',
  },
  {
    id: 'multiplayer',
    label: 'Multiplayer',
    description:
      'Live shared spaces, cross-device invites, real-time turns, and offline recovery',
  },
  {
    id: 'matchmaking',
    label: 'Matchmaking',
    description:
      'Live public queues pairing synthetic players across supported multiplayer games',
  },
  {
    id: 'other',
    label: 'Other Critical Journeys & Probes',
    description:
      'Opening performance, solo puzzles, storage, database, and service health',
  },
];

const CORE_CATEGORIES: readonly FlowCategoryId[] = [
  'sign-up',
  'subscribing',
  'multiplayer',
  'matchmaking',
];

const SPOTLIGHT_FEATURES: ReadonlySet<string> = new Set([
  'product/auth/specs/sign-in.feature',
  'product/journeys/specs/subscribe-and-manage.feature',
  'product/journeys/specs/multiplayer-game.feature',
  'product/journeys/specs/join-and-offline.feature',
  'product/journeys/specs/matchmaking-chess.feature',
  'product/journeys/specs/matchmaking-connect-four.feature',
  'product/journeys/specs/matchmaking-quoridor.feature',
  'product/journeys/specs/critical-journeys.feature',
]);

const MAX_SPOTLIGHT_PER_CATEGORY = 2;
const MAX_SUMMARY_BYTES = 900_000;

export type LiveJourneyReportInput = {
  readonly runId: string;
  readonly runAttempt?: string | undefined;
  readonly sha: string;
  readonly repository?: string | undefined;
  readonly environment: string;
  readonly generatedAt: string;
  readonly publicBaseUrl?: string | undefined;
  readonly workflowRunUrl?: string | undefined;
  readonly records: readonly EvidenceRecord[];
  readonly videos: readonly JourneyVideoMetadata[];
};

export type ReportEntry = {
  readonly id: string;
  readonly category: FlowCategoryId;
  readonly featureUri: string;
  readonly scenarioName: string;
  readonly status: 'pass' | 'fail';
  readonly detail?: string | undefined;
  readonly video?: JourneyVideoMetadata | undefined;
  readonly mp4Url?: string | undefined;
  readonly gifUrl?: string | undefined;
};

export type CategorySummary = {
  readonly id: FlowCategoryId;
  readonly label: string;
  readonly description: string;
  readonly passed: number;
  readonly failed: number;
  readonly videos: number;
  readonly status: 'pass' | 'fail' | 'missing';
};

export type LiveJourneyReportManifest = {
  readonly schemaVersion: 1;
  readonly runId: string;
  readonly runAttempt?: string | undefined;
  readonly sha: string;
  readonly repository?: string | undefined;
  readonly environment: string;
  readonly generatedAt: string;
  readonly status: 'pass' | 'fail';
  readonly publicBaseUrl?: string | undefined;
  readonly workflowRunUrl?: string | undefined;
  readonly totals: {
    readonly passed: number;
    readonly failed: number;
    readonly total: number;
    readonly videos: number;
  };
  readonly categories: readonly CategorySummary[];
  readonly entries: readonly ReportEntry[];
};

export type LiveJourneyReport = {
  readonly manifest: LiveJourneyReportManifest;
  readonly html: string;
  readonly markdown: string;
};

const MULTIPLAYER_URI_PATTERNS: readonly RegExp[] = [
  /multiplayer-game\.feature$/,
  /join-and-offline\.feature$/,
  /game-session\.feature$/,
  /\/spaces\/specs\//,
  /\/games\//,
  /-game\.feature$/,
  /-start\.feature$/,
  /-first-trick\.feature$/,
  /quoridor\.feature$/,
];

function classifyCriticalJourneyScenario(
  lowerScenario: string
): FlowCategoryId {
  if (lowerScenario.includes('subscription')) return 'subscribing';
  if (/sign(?:ing)? in|sign out/.test(lowerScenario)) return 'sign-up';
  return 'other';
}

export function classifyFlow(
  featureUri: string,
  scenarioName = ''
): FlowCategoryId {
  const lowerUri = featureUri.toLowerCase();
  if (
    lowerUri.includes('subscribe-and-manage.feature') ||
    lowerUri.includes('/billing/specs/')
  ) {
    return 'subscribing';
  }
  if (lowerUri.includes('critical-journeys.feature')) {
    return classifyCriticalJourneyScenario(scenarioName.toLowerCase());
  }
  if (lowerUri.includes('/auth/specs/')) return 'sign-up';
  if (lowerUri.includes('matchmaking-')) return 'matchmaking';
  if (MULTIPLAYER_URI_PATTERNS.some((pattern) => pattern.test(lowerUri))) {
    return 'multiplayer';
  }
  return 'other';
}

function assetUrl(publicBaseUrl: string | undefined, fileName: string): string {
  if (!publicBaseUrl) return `./${fileName}`;
  return `${publicBaseUrl.replace(/\/+$/, '')}/${fileName}`;
}

function formatDuration(durationMs: number): string {
  const seconds = Math.max(0.1, durationMs / 1000);
  return `${seconds.toFixed(1)}s`;
}

function matchVideo(
  videos: readonly JourneyVideoMetadata[],
  usedSlugs: Set<string>,
  featureUri: string,
  obligationId: string
): JourneyVideoMetadata | undefined {
  const byExactId = videos.find(
    (video) =>
      !usedSlugs.has(video.slug) &&
      (video.testId === obligationId ||
        video.scenarioName === obligationId ||
        `${video.featureUri}:${video.scenarioName}` === obligationId)
  );
  if (byExactId) {
    usedSlugs.add(byExactId.slug);
    return byExactId;
  }
  const byFeatureAndName = videos.find(
    (video) =>
      !usedSlugs.has(video.slug) &&
      video.featureUri === featureUri &&
      (obligationId.includes(video.scenarioName) ||
        video.scenarioName.includes(obligationId))
  );
  if (byFeatureAndName) {
    usedSlugs.add(byFeatureAndName.slug);
    return byFeatureAndName;
  }
  return undefined;
}

function buildEntries(input: LiveJourneyReportInput): readonly ReportEntry[] {
  const entries: ReportEntry[] = [];
  const usedSlugs = new Set<string>();
  for (const record of input.records) {
    for (const obligation of record.obligations) {
      const video = matchVideo(
        input.videos,
        usedSlugs,
        record.specUri,
        obligation.id
      );
      const scenarioName = video?.scenarioName ?? obligation.id;
      entries.push({
        id: `${record.specUri}#${obligation.id}`,
        category: classifyFlow(record.specUri, scenarioName),
        featureUri: record.specUri,
        scenarioName,
        status: obligation.status,
        ...(obligation.detail === undefined
          ? {}
          : { detail: obligation.detail }),
        ...(video === undefined
          ? {}
          : {
              video,
              mp4Url: assetUrl(input.publicBaseUrl, video.mp4File),
              ...(video.gifFile === null
                ? {}
                : { gifUrl: assetUrl(input.publicBaseUrl, video.gifFile) }),
            }),
      });
    }
  }
  for (const video of input.videos) {
    if (usedSlugs.has(video.slug)) continue;
    entries.push({
      id: video.testId,
      category: classifyFlow(video.featureUri, video.scenarioName),
      featureUri: video.featureUri,
      scenarioName: video.scenarioName,
      status: video.status,
      video,
      mp4Url: assetUrl(input.publicBaseUrl, video.mp4File),
      ...(video.gifFile === null
        ? {}
        : { gifUrl: assetUrl(input.publicBaseUrl, video.gifFile) }),
    });
  }
  return entries;
}

function summarizeCategories(
  entries: readonly ReportEntry[]
): readonly CategorySummary[] {
  return FLOW_CATEGORIES.map((meta) => {
    const matching = entries.filter((entry) => entry.category === meta.id);
    const passed = matching.filter((entry) => entry.status === 'pass').length;
    const failed = matching.filter((entry) => entry.status === 'fail').length;
    const videos = matching.filter((entry) => entry.video !== undefined).length;
    const status =
      failed > 0 ? 'fail' : passed > 0 ? 'pass' : ('missing' as const);
    return { ...meta, passed, failed, videos, status };
  });
}

function escapeMarkdown(text: string): string {
  return text.replaceAll('|', '\\|').replaceAll('\n', ' ').trim();
}

function escapeMarkdownAlt(text: string): string {
  return text
    .replaceAll('[', '')
    .replaceAll(']', '')
    .replaceAll('\n', ' ')
    .trim();
}

function statusIcon(status: 'pass' | 'fail' | 'missing'): string {
  if (status === 'pass') return '✅ PASS';
  if (status === 'fail') return '❌ FAIL';
  return '⚪ NOT RUN';
}

function renderVideoBlockMarkdown(entry: ReportEntry): string {
  const icon = entry.status === 'pass' ? '✅' : '❌';
  const duration = entry.video ? formatDuration(entry.video.durationMs) : '';
  const links: string[] = [];
  if (entry.mp4Url)
    links.push(`[▶ Watch full MP4 (${duration})](${entry.mp4Url})`);
  if (entry.gifUrl) links.push(`[GIF](${entry.gifUrl})`);
  const lines = [
    `#### ${icon} ${escapeMarkdown(entry.scenarioName)}`,
    `\`${entry.featureUri}\`${links.length > 0 ? ` — ${links.join(' · ')}` : ''}`,
  ];
  if (entry.gifUrl) {
    lines.push(
      '',
      `![${escapeMarkdownAlt(entry.scenarioName)}](${entry.gifUrl})`
    );
  }
  if (entry.status === 'fail' && entry.detail) {
    lines.push('', '```text', entry.detail.slice(0, 600), '```');
  }
  lines.push('');
  return lines.join('\n');
}

function pickSpotlights(
  entries: readonly ReportEntry[]
): readonly ReportEntry[] {
  const picked: ReportEntry[] = [];
  const seen = new Set<string>();
  for (const category of CORE_CATEGORIES) {
    const candidates = entries.filter(
      (entry) => entry.category === category && entry.video !== undefined
    );
    const prioritized = [
      ...candidates.filter((entry) => SPOTLIGHT_FEATURES.has(entry.featureUri)),
      ...candidates.filter(
        (entry) => !SPOTLIGHT_FEATURES.has(entry.featureUri)
      ),
    ];
    let count = 0;
    for (const entry of prioritized) {
      if (count >= MAX_SPOTLIGHT_PER_CATEGORY || seen.has(entry.id)) continue;
      seen.add(entry.id);
      picked.push(entry);
      count++;
    }
  }
  return picked;
}

function renderScorecardMarkdown(
  manifest: LiveJourneyReportManifest
): string[] {
  const lines = [
    '## Critical Flow Scorecard',
    '',
    '| Critical Flow | Status | Passed | Failed | Videos | Coverage |',
    '| --- | --- | ---: | ---: | ---: | --- |',
  ];
  for (const cat of manifest.categories) {
    lines.push(
      `| **${escapeMarkdown(cat.label)}** | ${statusIcon(cat.status)} | ${String(cat.passed)} | ${String(cat.failed)} | ${String(cat.videos)} | ${escapeMarkdown(cat.description)} |`
    );
  }
  lines.push('');
  return lines;
}

function formatRecordingCell(
  item: ReportEntry,
  spotlightIds: ReadonlySet<string>
): string {
  const watchLinks: string[] = [];
  if (item.mp4Url) {
    const dur = item.video ? ` (${formatDuration(item.video.durationMs)})` : '';
    watchLinks.push(`[▶ MP4${dur}](${item.mp4Url})`);
  }
  if (item.gifUrl) watchLinks.push(`[GIF](${item.gifUrl})`);
  if (watchLinks.length > 0) return watchLinks.join(' · ');
  return spotlightIds.has(item.id) ? 'Shown above' : 'Probe';
}

function renderAllFlowsDetailsMarkdown(
  manifest: LiveJourneyReportManifest,
  spotlightIds: ReadonlySet<string>
): string[] {
  const lines = ['## All Recorded Flows & Checks', ''];
  for (const cat of manifest.categories) {
    const items = manifest.entries.filter((entry) => entry.category === cat.id);
    if (items.length === 0) continue;
    lines.push(
      `### ${cat.label} — ${statusIcon(cat.status)} (${String(cat.passed)} passed, ${String(cat.failed)} failed, ${String(cat.videos)} videos)`,
      '',
      '| Status | Scenario | Feature | Recording |',
      '| --- | --- | --- | --- |'
    );
    for (const item of items) {
      const icon = item.status === 'pass' ? '✅' : '❌';
      const recording = formatRecordingCell(item, spotlightIds);
      lines.push(
        `| ${icon} | ${escapeMarkdown(item.scenarioName)} | \`${item.featureUri}\` | ${recording} |`
      );
    }
    lines.push('');
  }
  return lines;
}

function renderMarkdownSummary(manifest: LiveJourneyReportManifest): string {
  const overall = manifest.status === 'pass' ? '✅ PASS' : '❌ FAIL';
  const lines: string[] = [
    `# Production Critical Flows Report — ${overall}`,
    '',
    [
      `**Environment:** \`${manifest.environment}\``,
      `**Commit:** \`${manifest.sha.slice(0, 12)}\``,
      `**Passed:** ${String(manifest.totals.passed)}/${String(manifest.totals.total)}`,
      `**Videos:** ${String(manifest.totals.videos)}`,
      `**Generated:** ${manifest.generatedAt}`,
    ].join(' · '),
    '',
    manifest.publicBaseUrl
      ? `> 📺 **[Open Full Interactive Video Report (All HTML5 MP4 Players)](${manifest.publicBaseUrl.replace(/\/+$/, '')}/report.html)**`
      : '> 📦 Download the workflow artifact `live-journey-report` and open `report.html` to view all full-resolution MP4 recordings.',
    '',
    ...renderScorecardMarkdown(manifest),
  ];

  const failures = manifest.entries.filter((entry) => entry.status === 'fail');
  if (failures.length > 0) {
    lines.push('## ❌ Failed Flows', '');
    for (const failure of failures) {
      lines.push(renderVideoBlockMarkdown(failure));
    }
  }

  const spotlights = pickSpotlights(manifest.entries).filter(
    (entry) => entry.status === 'pass'
  );
  if (spotlights.length > 0) {
    lines.push('## 🎬 Watch Critical Flows Happen', '');
    for (const entry of spotlights) {
      lines.push(renderVideoBlockMarkdown(entry));
    }
  }

  const spotlightIds = new Set([
    ...failures.map((entry) => entry.id),
    ...spotlights.map((entry) => entry.id),
  ]);
  lines.push(...renderAllFlowsDetailsMarkdown(manifest, spotlightIds));

  return enforceMarkdownBudget(lines.join('\n'), manifest.publicBaseUrl);
}

function enforceMarkdownBudget(
  markdown: string,
  publicBaseUrl: string | undefined
): string {
  const bytes = new TextEncoder().encode(markdown);
  if (bytes.byteLength <= MAX_SUMMARY_BYTES) return markdown;
  const suffix = publicBaseUrl
    ? `\n\n---\n_Summary truncated to fit GitHub Actions size limits. [Open full report](${publicBaseUrl.replace(/\/+$/, '')}/report.html)._\n`
    : '\n\n---\n_Summary truncated to fit GitHub Actions size limits. Open `report.html` from the workflow artifact for all recordings._\n';
  const budget =
    MAX_SUMMARY_BYTES - new TextEncoder().encode(suffix).byteLength;
  const decoder = new TextDecoder('utf-8', { fatal: false });
  return decoder.decode(bytes.slice(0, Math.max(0, budget))) + suffix;
}

export function buildLiveJourneyReport(
  input: LiveJourneyReportInput
): LiveJourneyReport {
  const entries = buildEntries(input);
  const categories = summarizeCategories(entries);
  const passed = entries.filter((entry) => entry.status === 'pass').length;
  const failed = entries.filter((entry) => entry.status === 'fail').length;
  const videos = entries.filter((entry) => entry.video !== undefined).length;
  const manifest: LiveJourneyReportManifest = {
    schemaVersion: 1,
    runId: input.runId,
    ...(input.runAttempt === undefined ? {} : { runAttempt: input.runAttempt }),
    sha: input.sha,
    ...(input.repository === undefined ? {} : { repository: input.repository }),
    environment: input.environment,
    generatedAt: input.generatedAt,
    status: failed === 0 && passed > 0 ? 'pass' : 'fail',
    ...(input.publicBaseUrl === undefined
      ? {}
      : { publicBaseUrl: input.publicBaseUrl }),
    ...(input.workflowRunUrl === undefined
      ? {}
      : { workflowRunUrl: input.workflowRunUrl }),
    totals: { passed, failed, total: entries.length, videos },
    categories,
    entries,
  };
  return {
    manifest,
    html: renderLiveJourneyReportHtml(manifest),
    markdown: renderMarkdownSummary(manifest),
  };
}
