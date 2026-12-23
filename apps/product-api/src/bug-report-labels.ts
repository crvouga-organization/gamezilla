import type {
  BugReport,
  FeedbackCategory,
} from '@platform/feedback-shared/types';

const CATEGORY_TO_LABEL: Readonly<Record<FeedbackCategory, string>> = {
  bug: 'type-defect',
  ui: 'type-visual-polish',
  perf: 'type-performance',
  idea: 'enhancement',
};

const AREA_RULES: readonly (readonly [RegExp, string])[] = [
  [
    /\bchess-board\b|\bboard\b.*\bchess\b|\bchess\b.*\bboard\b/i,
    'area-chess-board',
  ],
  [/\bchess\b/i, 'area-chess'],
  [/\bconnect[-_ ]?four\b|\bconnect4\b/i, 'area-connect-four'],
  [/\bspaces?\b/i, 'area-spaces'],
  [/\bbilling\b|\bpricing\b|\bsubscri/i, 'area-billing'],
  [/\bfriends?\b/i, 'area-friends'],
  [/\bprofile\b/i, 'area-profile'],
  [/\bauth\b|\bsign[-_ ]?(?:in|up)\b|\blogin\b/i, 'area-auth'],
  [/\bmatchmaking\b/i, 'area-matchmaking'],
  [/\broom\b/i, 'area-room'],
  [/\bgames?\b/i, 'area-games'],
  [/\bfeedback\b|\bbug[-_ ]?report\b/i, 'area-feedback'],
];

function appDetail(report: BugReport): Record<string, unknown> {
  const found = report.debugInfo.details.find((item) => item.name === 'app');
  if (found?.status !== 'available') return {};
  const value = found.value;
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function areaHaystack(report: BugReport): string {
  const app = appDetail(report);
  const path = typeof app['path'] === 'string' ? app['path'] : '';
  const screens = Array.isArray(app['screens'])
    ? app['screens'].filter((s): s is string => typeof s === 'string')
    : [];
  const subjects = [
    ...(report.annotations?.map((pin) => pin.subject) ?? []),
    ...(report.subject ? [report.subject] : []),
  ];
  const subjectText = subjects.flatMap((subject) => [
    subject.screen ?? '',
    subject.component ?? '',
    ...subject.testIds,
  ]);
  return [path, ...screens, ...subjectText].filter(Boolean).join(' ');
}

export function bugReportLabels(report: BugReport): readonly string[] {
  const labels: string[] = [];
  if (report.category) labels.push(CATEGORY_TO_LABEL[report.category]);
  if (report.screenshots.length > 0) labels.push('has-visuals');
  if (report.attachments.some((a) => a.contentType.startsWith('video/'))) {
    labels.push('has-video');
  }
  const text = areaHaystack(report);
  if (text) {
    for (const [pattern, label] of AREA_RULES) {
      if (pattern.test(text)) labels.push(label);
    }
  }
  return [...new Set(labels)];
}
