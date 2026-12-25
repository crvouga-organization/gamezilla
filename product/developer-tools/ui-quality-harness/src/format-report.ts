import { assert } from '@platform/assert-shared/singleton';
import type {
  RankedScreen,
  UiQualitySummary,
} from '@product/experience-coverage-harness/report';

function fmtPct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function fmtDelta(delta: number | undefined): string {
  if (delta === undefined) return 'new';
  return `${delta >= 0 ? '+' : ''}${(delta * 100).toFixed(1)}pp`;
}

function escapeCell(text: string): string {
  return text.replaceAll('|', '\\|').replaceAll('\n', ' ');
}

function formatFeedbackWords(item: RankedScreen): string {
  const triggered = item.feedbackWords.filter((f) => f.triggered);
  const shown = triggered.length > 0 ? triggered : item.feedbackWords;
  if (shown.length === 0) return '—';
  return shown
    .slice(0, 3)
    .map((f) => {
      const metric =
        f.zScore !== undefined
          ? `z=${f.zScore >= 0 ? '+' : ''}${f.zScore.toFixed(1)}`
          : `${f.delta >= 0 ? '+' : ''}${f.delta.toFixed(1)}`;
      return `${f.tag} (${metric})`;
    })
    .join(', ');
}

function formatHighlightedElements(item: RankedScreen): string {
  if (item.highlightedElements.length === 0) return '—';
  return item.highlightedElements
    .slice(0, 3)
    .map((el) => `${escapeCell(el.label || el.component)} [${el.topTag}]`)
    .join('; ');
}

function formatViolationsCell(item: RankedScreen): string {
  if (item.violations.length === 0) {
    return item.warnings.length > 0 ? 'fixture warning' : '—';
  }
  return item.violations
    .slice(0, 2)
    .map((v) => `${v.category}/${v.rule}: ${escapeCell(v.target)}`)
    .join('; ');
}

function screenRow(item: RankedScreen): string {
  const vSuffix =
    item.violations.length > 0
      ? ` · **${String(item.violations.length)} hard** (${formatViolationsCell(item)})`
      : item.warnings.length > 0
        ? ' · *(fixture warning)*'
        : '';
  return `| ${String(item.rank)} | \`${item.key}\` | ${String(item.width)}x${String(item.height)} | ${fmtPct(item.score)} | ${fmtDelta(item.delta)} | ${item.rawScore.toFixed(1)} (${item.margin >= 0 ? '+' : ''}${item.margin.toFixed(2)}) | ${escapeCell(formatFeedbackWords(item))}${vSuffix} | ${escapeCell(formatHighlightedElements(item))} | ${String(item.timings.totalMs)}ms |`;
}

function summaryMetricsSection(summary: UiQualitySummary): string[] {
  const p = summary.profile;
  const vb = summary.violationsByCategory;
  const passPct =
    summary.totalScreens > 0
      ? ((summary.passingScreens / summary.totalScreens) * 100).toFixed(1)
      : '0.0';
  return [
    '## Automated UI Quality Report (3-Stage Pipeline: Deterministic + UIClip)',
    '',
    `Model: \`${summary.modelId}\` (\`${summary.revision.slice(0, 8)}\`) · Ordered **worst → best** (\`#1\` = lowest UIClip score)`,
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Screens analyzed | **${String(summary.totalScreens)}** (${String(summary.totalCrops)} crops, ${String(summary.errorCount)} render errors) |`,
    `| Hard deterministic violations (zero-tolerance) | **${String(summary.totalViolations)}** across **${String(summary.screensWithViolations)}** screens (layout: ${String(vb.layout)}, a11y: ${String(vb.a11y)}, contrast: ${String(vb.contrast)}, runtime: ${String(vb.runtime)}, typography: ${String(vb.typography)}) |`,
    `| Fixture warnings (non-blocking) | **${String(summary.totalFixtureWarnings)}** across **${String(summary.screensWithFixtureWarnings)}** screens (<5% non-bg ink) |`,
    `| Passing (>= 50% & 0 hard violations) | **${String(summary.passingScreens)} / ${String(summary.totalScreens)} (${passPct}%)** · ${String(summary.failingScoreScreens)} below 50% |`,
    `| Visual score distribution | Min **${fmtPct(summary.minScore)}** · P10 **${fmtPct(summary.p10Score)}** · Median **${fmtPct(summary.medianScore)}** · Mean **${fmtPct(summary.meanScore)}** · P90 **${fmtPct(summary.p90Score)}** · Max **${fmtPct(summary.maxScore)}** |`,
    `| Baseline regressions (>= ${(summary.regressionThreshold * 100).toFixed(0)}pp drop) | ${summary.hasBaseline ? String(summary.regressions.length) : 'baseline initialized'} |`,
    `| Wall time & throughput | **${(p.maxShardMs / 1000).toFixed(1)}s** slowest shard (${String(p.shardCount)} shard${p.shardCount === 1 ? '' : 's'}, skew ${p.imbalanceRatio.toFixed(2)}×) · **${p.screensPerSec.toFixed(1)} screens/s** · **${p.cropsPerSec.toFixed(1)} crops/s** |`,
    `| ONNX inference | **${(p.totalInferenceMs / 1000).toFixed(1)}s** across ${String(p.totalBatches)} batches (avg ${p.avgBatchSize.toFixed(1)} crops/batch, ${summary.totalCrops > 0 ? (p.totalInferenceMs / summary.totalCrops).toFixed(1) : '0.0'} ms/crop) |`,
    '',
  ];
}

function hardViolationsSection(summary: UiQualitySummary): string[] {
  if (summary.violatedScreens.length === 0) return [];
  const lines = [
    `### Hard Deterministic Violations (${String(summary.totalViolations)} total across ${String(summary.screensWithViolations)} screens)`,
    '',
    '| Screen | Viewport | Count | Violations |',
    '| --- | --- | --- | --- |',
  ];
  for (const item of summary.violatedScreens.slice(0, 25)) {
    const details = item.violations
      .slice(0, 3)
      .map(
        (v) =>
          `\`${v.category}/${v.rule}\` (${escapeCell(v.target)}): ${escapeCell(v.detail)}`
      )
      .join('; ');
    lines.push(
      `| \`${item.key}\` | ${String(item.width)}x${String(item.height)} | ${String(item.violations.length)} | ${details} |`
    );
  }
  lines.push('');
  return lines;
}

function fixtureWarningsSection(summary: UiQualitySummary): string[] {
  if (summary.fixtureWarningScreens.length === 0) return [];
  const lines = [
    `### Fixture Warnings (${String(summary.screensWithFixtureWarnings)} sparse / empty-canvas stories)`,
    '',
    '| Screen | Viewport | Non-Bg Ink | Warning |',
    '| --- | --- | --- | --- |',
  ];
  for (const item of summary.fixtureWarningScreens.slice(0, 15)) {
    lines.push(
      `| \`${item.key}\` | ${String(item.width)}x${String(item.height)} | ${(item.nonBgInkRatio * 100).toFixed(1)}% | ${escapeCell(item.warnings[0]?.detail ?? '')} |`
    );
  }
  lines.push('');
  return lines;
}

function vlmCritiquesSection(summary: UiQualitySummary): string[] {
  const critiqued = summary.results.filter(
    (item) => item.critique !== undefined
  );
  if (critiqued.length === 0) return [];
  const lines = [
    `### Stage 3 VLM Visual Critiques (${String(critiqued.length)} screens)`,
    '',
  ];
  for (const item of critiqued.slice(0, 10)) {
    const critique = item.critique;
    if (!critique) continue;
    lines.push(
      `#### \`${item.key}\` — VLM **${String(critique.overallScore)}/100** (\`${critique.model}\`)`,
      `- **Summary:** ${escapeCell(critique.summary)}`
    );
    for (const issue of critique.issues.slice(0, 4)) {
      lines.push(
        `- **[${issue.severity}] ${issue.category}** (${escapeCell(issue.element)}): ${escapeCell(issue.description)} → *${escapeCell(issue.suggestion)}*`
      );
    }
    lines.push('');
  }
  return lines;
}

function profilingSection(summary: UiQualitySummary): string[] {
  const p = summary.profile;
  const ph = p.phaseTotalsMs;
  const phaseSum = Math.max(
    1,
    ph.navMs +
      ph.readyMs +
      ph.fontsMs +
      ph.domMs +
      ph.geometryMs +
      ph.screenshotMs +
      ph.cropMs +
      ph.inferenceWaitMs
  );
  const pct = (ms: number) => {
    assert.positive(phaseSum, 'profiling phase sum must be positive');
    return `${((ms / phaseSum) * 100).toFixed(1)}%`;
  };
  return [
    '### Performance & Profiling Breakdown',
    '',
    `Model load: **${(p.avgModelLoadMs / 1000).toFixed(2)}s** · Browser launch: **${(p.avgBrowserLaunchMs / 1000).toFixed(2)}s** · Per-screen p50/p95: **${String(p.p50ScreenMs)}ms / ${String(p.p95ScreenMs)}ms** · Peak RSS: **${String(p.peakRssMb)} MB**`,
    '',
    '| Phase | Aggregate Time | Share of Screen Work |',
    '| --- | --- | --- |',
    `| Navigation / story switch | ${(ph.navMs / 1000).toFixed(1)}s | ${pct(ph.navMs)} |`,
    `| Story ready wait | ${(ph.readyMs / 1000).toFixed(1)}s | ${pct(ph.readyMs)} |`,
    `| Web fonts ready | ${(ph.fontsMs / 1000).toFixed(1)}s | ${pct(ph.fontsMs)} |`,
    `| DOM + a11y + Stage 1 probes | ${(ph.domMs / 1000).toFixed(1)}s | ${pct(ph.domMs)} |`,
    `| Deterministic geometry audit | ${(ph.geometryMs / 1000).toFixed(1)}s | ${pct(ph.geometryMs)} |`,
    `| Screenshot capture | ${(ph.screenshotMs / 1000).toFixed(1)}s | ${pct(ph.screenshotMs)} |`,
    `| Sharp decode + Stage 1 pixels + crops | ${(ph.cropMs / 1000).toFixed(1)}s | ${pct(ph.cropMs)} |`,
    `| ONNX inference wait (compute: ${(ph.onnxComputeMs / 1000).toFixed(1)}s) | ${(ph.inferenceWaitMs / 1000).toFixed(1)}s | ${pct(ph.inferenceWaitMs)} |`,
    '',
  ];
}

function recurringDefectsSection(summary: UiQualitySummary): string[] {
  if (summary.recurringDefects.length === 0) return [];
  return [
    '### Top Recurring Calibrated UIClip Defect Tags (z >= +1.5)',
    '',
    '| UIClip Feedback Tag | Category | Triggered Screens | Mean z-score | Mean Raw Delta | Actionable Tip |',
    '| --- | --- | --- | --- | --- | --- |',
    ...summary.recurringDefects
      .slice(0, 12)
      .map(
        (d) =>
          `| \`${d.tag}\` | ${d.category} | ${String(d.triggeredCount)} / ${String(summary.totalScreens)} | +${d.meanZScore.toFixed(2)}σ | ${d.meanDelta >= 0 ? '+' : ''}${d.meanDelta.toFixed(2)} | ${d.tip} |`
      ),
    '',
  ];
}

function worstDetailsSection(
  items: readonly RankedScreen[],
  limit: number
): string[] {
  const lines = [
    `### Worst ${String(Math.min(limit, items.length))} Screens — Violations, Calibrated Tags & Highlighted Elements`,
    '',
  ];
  for (const item of items.slice(0, limit)) {
    lines.push(
      `#### #${String(item.rank)} \`${item.key}\` (${String(item.width)}×${String(item.height)}) — Score **${fmtPct(item.score)}** (margin ${item.margin >= 0 ? '+' : ''}${item.margin.toFixed(2)}, ink ${(item.nonBgInkRatio * 100).toFixed(1)}%)`,
      `- **Calibrated UIClip tags:** ${formatFeedbackWords(item)}`
    );
    if (item.violations.length > 0) {
      const violations = item.violations
        .slice(0, 4)
        .map(
          (v) =>
            `\`${v.category}/${v.rule}\` (${escapeCell(v.target)}): ${escapeCell(v.detail)}`
        )
        .join('; ');
      lines.push(`- **Hard violations:** ${violations}`);
    }
    if (item.warnings.length > 0) {
      lines.push(
        `- **Fixture warning:** ${escapeCell(item.warnings[0]?.detail ?? '')}`
      );
    }
    if (item.highlightedElements.length > 0) {
      const els = item.highlightedElements
        .slice(0, 4)
        .map(
          (el) =>
            `\`${el.component}\` "${escapeCell(el.label)}" @ (${String(el.x)},${String(el.y)} ${String(el.width)}×${String(el.height)}) → \`${el.topTag}\` (heat ${el.heat.toFixed(2)})`
        )
        .join('; ');
      lines.push(`- **Highlighted UI elements:** ${els}`);
    }
    lines.push('');
  }
  return lines;
}

const SCREEN_TABLE_HEADER = [
  '| Rank | Screen | Viewport | Score | Delta | Raw (Margin) | Calibrated Tags & Violations | Highlighted UI Elements | Time |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
];

export function formatMarkdownReport(summary: UiQualitySummary): string {
  const lines: string[] = [
    ...summaryMetricsSection(summary),
    ...hardViolationsSection(summary),
    ...rerunSection(summary),
    ...fixtureWarningsSection(summary),
    ...vlmCritiquesSection(summary),
    ...profilingSection(summary),
    ...recurringDefectsSection(summary),
  ];
  if (summary.regressions.length > 0) {
    lines.push(
      '### Regressions vs Baseline',
      '',
      ...SCREEN_TABLE_HEADER,
      ...summary.regressions.map(screenRow),
      ''
    );
  }
  lines.push(
    ...worstDetailsSection(summary.results, 15),
    '### All Screens Ranked Worst → Best',
    '',
    ...SCREEN_TABLE_HEADER,
    ...summary.results.map(screenRow),
    '',
    '### By Area (Worst Mean First)',
    '',
    '| Area | Screens | Mean | Min |',
    '| --- | --- | --- | --- |',
    ...summary.areas.map(
      (area) =>
        `| ${area.area} | ${String(area.count)} | ${fmtPct(area.meanScore)} | ${fmtPct(area.minScore)} |`
    )
  );
  if (summary.errors.length > 0) {
    lines.push(
      '',
      '### Capture Errors',
      '',
      ...summary.errors
        .slice(0, 25)
        .map((err) => `- \`${err.key}\`: ${err.message}`)
    );
  }
  return `${lines.join('\n')}\n`;
}

function captureFailures(summary: UiQualitySummary): string[] {
  if (summary.errors.length === 0) return [];
  return [
    '### Capture errors',
    '',
    ...summary.errors
      .slice(0, 8)
      .map(
        ({ key, message }) =>
          `- \`${key}\` — ${Bun.stripANSI(message).replace(/\s+/g, ' ').slice(0, 240)}`
      ),
    '',
  ];
}

function rerunSection(summary: UiQualitySummary): string[] {
  const stories = [
    ...new Set(
      [...summary.violatedScreens, ...summary.regressions]
        .map((item) => item.storyId)
        .filter((id) => /^[a-zA-Z0-9_-]+$/.test(id))
    ),
  ].slice(0, 10);
  if (!stories.length) return [];
  return [
    '### Recheck affected stories locally',
    '',
    'After building Storybook, run this from the repository root.',
    '',
    '```sh',
    `bun product/developer-tools/ui-quality-harness/scripts/run.ts --scope all --pattern '^(${stories.join('|')})$'`,
    '```',
    '',
  ];
}

export function formatPrComment(summary: UiQualitySummary): string {
  const topWorst = summary.results.slice(0, 10);
  const lines: string[] = [
    ...summaryMetricsSection(summary),
    ...captureFailures(summary),
    ...hardViolationsSection(summary),
    ...rerunSection(summary),
  ];
  if (summary.regressions.length > 0) {
    lines.push(
      '### Regressions vs Baseline',
      '',
      ...SCREEN_TABLE_HEADER,
      ...summary.regressions.slice(0, 20).map(screenRow),
      ''
    );
  }
  lines.push(
    '## Visual scores and fixture warnings',
    '',
    `### Worst ${String(topWorst.length)} Screens (Worst → Best)`,
    '',
    ...SCREEN_TABLE_HEADER,
    ...topWorst.map(screenRow),
    '',
    ...fixtureWarningsSection(summary),
    ...vlmCritiquesSection(summary),
    ...recurringDefectsSection(summary),
    '',
    'The UI quality artifact includes all scenarios, timing details and thumbnails.',
    ''
  );
  const joined = `${lines.join('\n')}\n`;
  if (joined.length <= 63_000) return joined;
  return (
    `${joined.slice(0, 62_400)}\n\n*(Full worst-to-best table truncated for GitHub comment size limit; see ` +
    '`report.md` and `report.json` artifacts for every row.)*\n'
  );
}
