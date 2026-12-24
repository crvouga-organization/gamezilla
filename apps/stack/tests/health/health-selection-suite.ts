import { describe, expect, test } from 'bun:test';
import { join, relative } from 'node:path';
import { slashPath } from '@platform/os-shared/slash-path';
import {
  allSpecs,
  parseCli,
  RELEASE_JOURNEYS,
  scopedSpecs,
  selectSpecs,
  targetEnv,
} from '../../scripts/health-scope';
import { REPO_ROOT } from './health-fixtures';

export function runHealthSelectionTests(): void {
  defineSelectionTests();
  defineSyntheticTests();
}

function defineSelectionTests(): void {
  describe('health runs features, health --objectives runs objectives', () => {
    const feature = join(
      REPO_ROOT,
      'product/app-shell/specs/serving-people.feature'
    );
    const objective = join(
      REPO_ROOT,
      'product/app-shell/specs/availability.openslo.yaml'
    );
    const journeys = join(
      REPO_ROOT,
      'product/journeys/specs/critical-journeys.feature'
    );
    const all = [feature, objective, journeys];
    const select = (argv: readonly string[]) =>
      selectSpecs({ all, cli: parseCli(argv) });

    test('a plain run checks every feature and no objective', () => {
      expect(select([])).toEqual({
        ok: true,
        specs: [feature, journeys],
      });
    });

    test('an objectives run checks every objective and no feature', () => {
      expect(select(['--objectives'])).toEqual({
        ok: true,
        specs: [objective],
      });
    });

    test("a named spec must be of the run's kind", () => {
      expect(
        select(['product/app-shell/specs/availability.openslo.yaml'])
      ).toEqual({
        ok: false,
        error:
          'product/app-shell/specs/availability.openslo.yaml is an objective file: run it with --objectives',
      });
      expect(
        select([
          '--objectives',
          'product/app-shell/specs/serving-people.feature',
        ])
      ).toEqual({
        ok: false,
        error:
          'product/app-shell/specs/serving-people.feature is not an objective file',
      });
      expect(
        select([
          '--objectives',
          'product/app-shell/specs/availability.openslo.yaml',
        ])
      ).toEqual({ ok: true, specs: [objective] });
    });

    test('objectives take no tags, and named specs must be live', () => {
      expect(select(['--objectives', '--tags', '@synthetic']).ok).toBe(false);
      expect(select(['product/play/specs/puzzle-play.feature']).ok).toBe(false);
    });
  });
}

function defineSyntheticTests(): void {
  describe('synthetic discovery', () => {
    const uri = (path: string) => slashPath(relative(REPO_ROOT, path));

    test('a live run sees journeys, every synthetic feature, and the live objective', () => {
      const specs = allSpecs().map(uri);
      expect(specs).toContain(
        'product/journeys/specs/critical-journeys.feature'
      );
      expect(specs).toContain(
        'product/app-shell/specs/reaching-the-app.feature'
      );
      expect(specs).toContain('product/auth/specs/sign-in.feature');
      expect(specs).toContain('product/billing/specs/payments.feature');
      expect(specs).toContain('product/spaces/specs/spaces.feature');
      expect(specs).toContain('product/spaces/specs/live-updates.feature');
      expect(specs).toContain('product/profile/specs/finding-a-person.feature');
      expect(specs).toContain(
        'product/app-shell/specs/availability.openslo.yaml'
      );
      expect(specs).toContain(
        'product/app-shell/specs/request-success.openslo.yaml'
      );
      expect(specs).toContain(
        'product/app-shell/specs/request-speed.openslo.yaml'
      );
      expect(specs.some((path) => path.startsWith('specs/health/'))).toBe(
        false
      );
    });

    test('--synthetic keeps tagged features and drops journeys and objectives', () => {
      const specs = scopedSpecs(parseCli(['--synthetic'])).map(uri);
      expect(specs).toContain('product/app-shell/specs/serving-people.feature');
      expect(specs).not.toContain(
        'product/journeys/specs/critical-journeys.feature'
      );
      expect(specs).not.toContain(
        'product/app-shell/specs/availability.openslo.yaml'
      );
      expect(specs.every((path) => path.endsWith('.feature'))).toBe(true);
    });

    defineReleaseAndTargetTests();
  });
}

function defineReleaseAndTargetTests(): void {
  const uri = (path: string) => slashPath(relative(REPO_ROOT, path));

  test('Release checks live service probes and critical journeys while Health retains full games and infrastructure drift', () => {
    const release = scopedSpecs(parseCli(['--release'])).map(uri);
    const hourly = scopedSpecs(parseCli([])).map(uri);
    for (const path of release) expect(hourly).toContain(path);
    for (const path of [
      ...RELEASE_JOURNEYS,
      'product/app-shell/specs/reaching-the-app.feature',
      'product/spaces/specs/live-updates.feature',
      'product/billing/specs/payments.feature',
    ])
      expect(release).toContain(path);
    for (const path of [
      'product/games/battleship/specs/battleship-health.feature',
      'product/games/connect-four/specs/connect-four-health.feature',
      'product/games/quoridor/specs/quoridor-health.feature',
      'product/app-shell/specs/declared-environment.feature',
    ]) {
      expect(hourly).toContain(path);
      expect(release).not.toContain(path);
    }
  });

  test('target aliases and the synthetic flag', () => {
    expect(targetEnv('dev')).toBeNull();
    expect(targetEnv('test')).toBeNull();
    expect(targetEnv('prd')).toBe('prd');
    expect(targetEnv('production')).toBe('prd');
    expect(targetEnv('staging')).toBeNull();
    expect(parseCli(['--synthetic', '--target', 'production'])).toMatchObject({
      synthetic: true,
      objectives: false,
      target: 'production',
    });
    expect(parseCli(['--target=test']).target).toBe('test');
  });
}
