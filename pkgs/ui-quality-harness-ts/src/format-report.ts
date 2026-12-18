import type { RankedScreen, UiQualitySummary } from './report';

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
  if (item.feedbackWords.length === 0) return '—';
  return item.feedbackWords
    .slice(0, 3)
    .map((f) => `${f.tag} (${f.delta >= 0 ? '+' : ''}${f.delta.toFixed(1)})`)
    .join(', ');
}

function formatHighlightedElements(item: RankedScreen): string {
  if (item.highlightedElements.length === 0) return '—';
  return item.highlightedElements
    .slice(0, 3)
    .map((el) => `${escapeCell(el.label || el.component)} [${el.topTag}]`)
    .join('; ');
}

function formatLayoutViolations(item: RankedScreen): string {
  if (item.layoutViolations.length === 0) return '—';
  return item.layoutViolations
    .slice(0, 2)
    .map((v) => `${v.rule}: ${escapeCell(v.target)}`)
    .join('; ');
}

function screenRow(item: RankedScreen): string {
  const layoutSuffix =
    item.layoutViolations.length > 0
      ? ` · **${String(item.layoutViolations.length)} layout** (${formatLayoutViolations(item)})`
      : '';
  return `| ${String(item.rank)} | \`${item.key}\` | ${String(item.width)}x${String(item.height)} | ${fmtPct(item.score)} | ${fmtDelta(item.delta)} | ${item.rawScore.toFixed(1)} (${item.margin >= 0 ? '+' : ''}${item.margin.toFixed(2)}) | ${escapeCell(formatFeedbackWords(item))}${layoutSuffix} | ${escapeCell(formatHighlightedElements(item))} | ${String(item.timings.totalMs)}ms |`;
}

function summaryMetricsSection(summary: UiQualitySummary): string[] {
  const p = summary.profile;
  const passPct =
    summary.totalScreens > 0
      ? ((summary.passingScreens / summary.totalScreens) * 100).toFixed(1)
      : '0.0';
  return [
    '## Automated UI Quality Report (UIClip + Storybook)',
    '',
    `Model: \`${summary.modelId}\` (\`${summary.revision.slice(0, 8)}\`) · Ordered **worst → best** (\`#1\` = lowest UIClip score)`,
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Screens analyzed | **${String(summary.totalScreens)}** (${String(summary.totalCrops)} crops, ${String(summary.errorCount)} render errors) |`,
    `| Passing (>= 50% & 0 layout issues) | **${String(summary.passingScreens)} / ${String(summary.totalScreens)} (${passPct}%)** · ${String(summary.failingScoreScreens)} below 50% · ${String(summary.screensWithLayoutViolations)} with layout violations (${String(summary.totalLayoutViolations)} total) |`,
    `| Score distribution | Min **${fmtPct(summary.minScore)}** · P10 **${fmtPct(summary.p10Score)}** · Median **${fmtPct(summary.medianScore)}** · Mean **${fmtPct(summary.meanScore)}** · P90 **${fmtPct(summary.p90Score)}** · Max **${fmtPct(summary.maxScore)}** |`,
    `| Baseline regressions (>= ${(summary.regressionThreshold * 100).toFixed(0)}pp drop) | ${summary.hasBaseline ? String(summary.regressions.length) : 'baseline initialized'} |`,
    `| Wall time & throughput | **${(p.maxShardMs / 1000).toFixed(1)}s** slowest shard (${String(p.shardCount)} shard${p.shardCount === 1 ? '' : 's'}, skew ${p.imbalanceRatio.toFixed(2)}×) · **${p.screensPerSec.toFixed(1)} screens/s** · **${p.cropsPerSec.toFixed(1)} crops/s** |`,
    `| ONNX inference | **${(p.totalInferenceMs / 1000).toFixed(1)}s** across ${String(p.totalBatches)} batches (avg ${p.avgBatchSize.toFixed(1)} crops/batch, ${summary.totalCrops > 0 ? (p.totalInferenceMs / summary.totalCrops).toFixed(1) : '0.0'} ms/crop) |`,
    '',
  ];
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
  const pct = (ms: number) => `${((ms / phaseSum) * 100).toFixed(1)}%`;
  const lines = [
    '### Performance & Profiling Breakdown',
    '',
    `Model load: **${(p.avgModelLoadMs / 1000).toFixed(2)}s** · Browser launch: **${(p.avgBrowserLaunchMs / 1000).toFixed(2)}s** · Per-screen p50/p95: **${String(p.p50ScreenMs)}ms / ${String(p.p95ScreenMs)}ms** · Peak RSS: **${String(p.peakRssMb)} MB**`,
    '',
    '| Phase | Aggregate Time | Share of Screen Work |',
    '| --- | --- | --- |',
    `| Navigation / story switch | ${(ph.navMs / 1000).toFixed(1)}s | ${pct(ph.navMs)} |`,
    `| Story ready wait | ${(ph.readyMs / 1000).toFixed(1)}s | ${pct(ph.readyMs)} |`,
    `| Web fonts ready | ${(ph.fontsMs / 1000).toFixed(1)}s | ${pct(ph.fontsMs)} |`,
    `| DOM element bounds | ${(ph.domMs / 1000).toFixed(1)}s | ${pct(ph.domMs)} |`,
    `| Deterministic geometry audit | ${(ph.geometryMs / 1000).toFixed(1)}s | ${pct(ph.geometryMs)} |`,
    `| Screenshot capture | ${(ph.screenshotMs / 1000).toFixed(1)}s | ${pct(ph.screenshotMs)} |`,
    `| Sharp sliding-window crop | ${(ph.cropMs / 1000).toFixed(1)}s | ${pct(ph.cropMs)} |`,
    `| ONNX inference wait (compute: ${(ph.onnxComputeMs / 1000).toFixed(1)}s) | ${(ph.inferenceWaitMs / 1000).toFixed(1)}s | ${pct(ph.inferenceWaitMs)} |`,
    '',
  ];
  if (p.slowestScreens.length > 0) {
    lines.push(
      '#### Slowest Screens by Total Time (Top 10)',
      '',
      '| Screen | Total | Nav | Screenshot | Crop | ONNX Wait |',
      '| --- | --- | --- | --- | --- | --- |',
      ...p.slowestScreens.map(
        (s) =>
          `| \`${s.key}\` | ${String(s.totalMs)}ms | ${String(s.navMs)}ms | ${String(s.screenshotMs)}ms | ${String(s.cropMs)}ms | ${String(s.inferenceWaitMs)}ms |`
      ),
      ''
    );
  }
  return lines;
}

function recurringDefectsSection(summary: UiQualitySummary): string[] {
  if (summary.recurringDefects.length === 0) return [];
  return [
    '### Top Recurring UIClip Feedback Words',
    '',
    '| UIClip Feedback Tag | Category | Triggered Screens | Mean Delta | Actionable Tip |',
    '| --- | --- | --- | --- | --- |',
    ...summary.recurringDefects
      .slice(0, 12)
      .map(
        (d) =>
          `| \`${d.tag}\` | ${d.category} | ${String(d.triggeredCount)} / ${String(summary.totalScreens)} | +${d.meanDelta.toFixed(2)} | ${d.tip} |`
      ),
    '',
  ];
}

function worstDetailsSection(
  items: readonly RankedScreen[],
  limit: number
): string[] {
  const lines = [
    `### Worst ${String(Math.min(limit, items.length))} Screens — UIClip Words & Highlighted UI Elements`,
    '',
  ];
  for (const item of items.slice(0, limit)) {
    const words = item.feedbackWords
      .slice(0, 4)
      .map(
        (f) => `\`${f.tag}\` (${f.delta >= 0 ? '+' : ''}${f.delta.toFixed(2)})`
      )
      .join(', ');
    lines.push(
      `#### #${String(item.rank)} \`${item.key}\` (${String(item.width)}×${String(item.height)}) — Score **${fmtPct(item.score)}** (raw ${item.rawScore.toFixed(2)}, margin ${item.margin >= 0 ? '+' : ''}${item.margin.toFixed(2)})`,
      `- **UIClip words:** ${words || 'none triggered'}`,
      `- **Top tip:** ${item.feedbackWords[0]?.tip ?? 'Review visual balance and contrast.'}`
    );
    if (item.layoutViolations.length > 0) {
      const violations = item.layoutViolations
        .slice(0, 4)
        .map(
          (v) =>
            `\`${v.rule}\` (${escapeCell(v.target)}): ${escapeCell(v.detail)}`
        )
        .join('; ');
      lines.push(`- **Layout violations:** ${violations}`);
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
    if (item.thumbnail) {
      lines.push(`- **Highlight overlay:** \`${item.thumbnail}\``);
    }
    lines.push('');
  }
  return lines;
}

const SCREEN_TABLE_HEADER = [
  '| Rank | Screen | Viewport | Score | Delta | Raw (Margin) | UIClip Feedback Words | Highlighted UI Elements | Time |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
];

export function formatMarkdownReport(summary: UiQualitySummary): string {
  const lines: string[] = [
    ...summaryMetricsSection(summary),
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

export function formatPrComment(summary: UiQualitySummary): string {
  const topWorst = summary.results.slice(0, 25);
  const remaining = summary.results.slice(25);
  const lines: string[] = [
    ...summaryMetricsSection(summary),
    ...profilingSection(summary),
    ...recurringDefectsSection(summary),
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
    ...worstDetailsSection(summary.results, 10),
    `### Worst ${String(topWorst.length)} Screens (Worst → Best)`,
    '',
    ...SCREEN_TABLE_HEADER,
    ...topWorst.map(screenRow),
    ''
  );
  if (remaining.length > 0) {
    lines.push(
      `#### Remaining ${String(remaining.length)} Screens Ordered Worst → Best (#${String(topWorst.length + 1)}–#${String(summary.totalScreens)})`,
      '',
      ...SCREEN_TABLE_HEADER,
      ...remaining.map(screenRow),
      ''
    );
  }
  lines.push(
    '### By Area (Worst Mean First)',
    '',
    '| Area | Screens | Mean | Min |',
    '| --- | --- | --- | --- |',
    ...summary.areas
      .slice(0, 20)
      .map(
        (area) =>
          `| ${area.area} | ${String(area.count)} | ${fmtPct(area.meanScore)} | ${fmtPct(area.minScore)} |`
      ),
    ''
  );
  const joined = `${lines.join('\n')}\n`;
  if (joined.length <= 63_000) return joined;
  return (
    `${joined.slice(0, 62_400)}\n\n*(Full worst-to-best table truncated for GitHub comment size limit; see ` +
    '`report.md` and `report.json` artifacts for every row.)*\n'
  );
}
