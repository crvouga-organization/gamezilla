import { describe, expect, test } from 'bun:test';
import { staticMetricSource } from '@platform/observability-archive-shared/metric-archive';
import {
  EVIDENCE_SOURCES,
  evidenceFreshnessRules,
  freshnessIssues,
  quietSlices,
} from '@product/infra-observability-server/evidence-freshness';
import { metricBackedSlos } from '@product/infra-observability-server/slo-alerts';
import { ruleIssues } from '@product/infra-observability-server/slo-checks';
import { metricIndicators } from '@product/infra-observability-server/slo-indicators';
import { DAY, gauge, HOUR, MINUTE } from './metric-fixtures';
import { objectiveFiles } from './specs';

const docs = () => objectiveFiles().map((file) => file.doc);
const rules = () => evidenceFreshnessRules(docs());

function isScheduledIndicator(sli: string): boolean {
  return metricIndicators().some(
    (i) => i.sli === sli && i.evidence === 'schedule'
  );
}

describe('the evidence-freshness rules', () => {
  test('watch every indicator the team schedules, and none that people cause', () => {
    expect(freshnessIssues()).toEqual([]);
    const scheduled = metricIndicators().filter(
      (i) => i.evidence === 'schedule'
    );
    expect(scheduled.map((i) => i.sli)).toContain('game-journeys-passing');
    expect(scheduled.map((i) => i.sli)).toContain('outside-pings-answered');
    expect(scheduled.map((i) => i.sli)).toContain('background-runs-completing');
  });

  // regression: slo-unjudged-objective-is-silent
  test('cover every objective whose evidence is scheduled', () => {
    const covered = new Set(rules().flatMap((r) => r.covers));
    const scheduledSlos = metricBackedSlos(docs()).filter((slo) =>
      isScheduledIndicator(slo.indicator)
    );
    expect(scheduledSlos.length).toBeGreaterThan(0);
    for (const slo of scheduledSlos) expect(covered).toContain(slo.name);
    expect(covered).not.toContain('the-app-serves-people');
  });

  test('push, then page later, and only in production', () => {
    expect(rules()).toHaveLength(EVIDENCE_SOURCES.length * 2);
    for (const source of EVIDENCE_SOURCES) {
      const own = rules().filter((r) => r.name.endsWith(source.what));
      expect(own.map((r) => r.severity).sort()).toEqual(['page', 'ticket']);
    }
    for (const rule of rules()) expect(rule.productionOnly).toBe(true);
  });

  test('carry everything a rule needs to be acted on', () => {
    expect(ruleIssues(rules())).toEqual([]);
  });

  test('watch live journeys separately from Health objectives with tighter freshness bounds', () => {
    const live = EVIDENCE_SOURCES.find((s) => s.key === 'health-checks');
    const objectives = EVIDENCE_SOURCES.find(
      (s) => s.key === 'health-objectives'
    );
    expect(live?.firstLook).toContain('verify-live-journeys.yml');
    expect(live?.push).toBe('4h');
    expect(live?.page).toBe('8h');
    expect(objectives?.firstLook).toContain('verify-health.yml');
    expect(objectives?.push).toBe('8h');
    expect(objectives?.page).toBe('16h');
  });
});

describe('the evidence-freshness rules over the archive', () => {
  test('name the one check that stopped, but not a check never run there', async () => {
    const health = EVIDENCE_SOURCES.find((s) => s.key === 'health-checks');
    if (health === undefined) throw new Error('no health-checks source');
    const NOW = Date.UTC(2026, 11, 20, 12);
    const check = (name: string, atMs: number) =>
      gauge({
        name: 'synthetic.check.result',
        environment: 'prd',
        attributes: { 'app.synthetic.check': name },
        points: [{ atMs, value: 1 }],
      });
    const question = (points: Parameters<typeof staticMetricSource>[0]) => ({
      source: staticMetricSource(points),
      environment: 'prd',
      nowMs: NOW,
    });
    const quiet = quietSlices(health, '26h');
    expect(
      await quiet(
        question([
          ...check('auth.sign-in', NOW - HOUR),
          ...check('spaces.spaces', NOW - 2 * DAY),
          ...check('friends.friends-health', NOW - 5 * DAY),
          ...check('runtime.restoring-a-copy', NOW - 2 * DAY),
        ])
      )
    ).toEqual([
      { labels: { 'app.synthetic.check': 'spaces.spaces' }, value: 0 },
    ]);
    expect(await quiet(question(check('auth.sign-in', NOW - 2 * DAY)))).toEqual(
      [
        { labels: { 'app.synthetic.check': 'auth.sign-in' }, value: 0 },
        { labels: {}, value: 0 },
      ]
    );
  });
});

describe('the evidence-freshness rules for the outside probes', () => {
  test('notice a probe that has gone quiet, and only in its own environment', async () => {
    const broker = EVIDENCE_SOURCES.find((s) => s.key === 'broker-probe');
    if (broker === undefined) throw new Error('no broker-probe source');
    const NOW = Date.UTC(2026, 11, 20, 12);
    const ran = (environment: string, atMs: number) =>
      gauge({
        name: 'synthetic.probe.success',
        environment,
        attributes: { 'app.probe': 'broker' },
        points: [{ atMs, value: 1 }],
      });
    const quiet = (points: Parameters<typeof staticMetricSource>[0]) =>
      quietSlices(
        broker,
        '1h'
      )({
        source: staticMetricSource(points),
        environment: 'prd',
        nowMs: NOW,
      });
    expect(await quiet(ran('prd', NOW - 20 * MINUTE))).toEqual([]);
    expect(await quiet(ran('dev', NOW - 20 * MINUTE))).toEqual([
      { labels: {}, value: 0 },
    ]);
    expect(await quiet(ran('prd', NOW - 70 * MINUTE))).toEqual([
      { labels: {}, value: 0 },
    ]);
  });
});
