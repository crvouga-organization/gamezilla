import { expect, test } from 'bun:test';
import { specKeyPath } from '@platform/conformance-server/spec-locations';
import { REPO_ROOT } from '../scripts/health-paths';
import {
  parseReleasePart,
  releaseSpecs,
  splitReleaseSpecs,
} from '../scripts/release-selection';

test('the release browser measures every opening contract exactly once', () => {
  const parts = splitReleaseSpecs(releaseSpecs(), 3, () => 1);
  for (const opening of [
    'first-opening',
    'reopening',
    'every-screen-opening',
  ]) {
    const suffix = `/${specKeyPath(REPO_ROOT, `journeys/${opening}.feature`)}`;
    expect(parts.flat().filter((path) => path.endsWith(suffix))).toHaveLength(
      1
    );
  }
});

const WEIGHTS: Record<string, number> = {
  'product/journeys/specs/numberlink-packs.feature': 4,
  'product/journeys/specs/game-session.feature': 4,
  'product/journeys/specs/join-and-offline.feature': 3,
  'product/journeys/specs/multiplayer-game.feature': 3,
  'product/journeys/specs/sokoban-packs.feature': 3,
  'product/journeys/specs/quoridor-game.feature': 2,
  'product/games/quoridor/specs/quoridor-health.feature': 2,
  'product/journeys/specs/pong-game.feature': 1,
  'product/games/battleship/specs/battleship-health.feature': 1,
};
const SPECS = Object.keys(WEIGHTS);
const weigh = (spec: string) => WEIGHTS[spec] ?? 1;

// regression: release-journeys-outran-task-budget
test('every release spec runs in exactly one part, the same way on every machine', () => {
  const shares = splitReleaseSpecs(SPECS, 3, weigh);
  expect(shares).toHaveLength(3);
  expect(shares.flat().sort()).toEqual([...SPECS].sort());
  expect(splitReleaseSpecs([...SPECS].reverse(), 3, weigh)).toEqual(shares);
});

test('the parts weigh about the same, and the two heaviest features never share one', () => {
  const shares = splitReleaseSpecs(SPECS, 3, weigh);
  const weights = shares.map((share) =>
    share.reduce((sum, spec) => sum + weigh(spec), 0)
  );
  expect(Math.max(...weights) - Math.min(...weights)).toBeLessThanOrEqual(1);
  const holding = (spec: string) => shares.findIndex((s) => s.includes(spec));
  expect(holding('product/journeys/specs/numberlink-packs.feature')).not.toBe(
    holding('product/journeys/specs/game-session.feature')
  );
});

test('a feature with no scenarios still counts, and fewer specs than parts leaves empty parts', () => {
  expect(splitReleaseSpecs(['a.feature', 'b.feature'], 3, () => 0)).toEqual([
    ['a.feature'],
    ['b.feature'],
    [],
  ]);
});

test('--part=<k>/<n> selects a share, and an impossible one is refused', () => {
  expect(parseReleasePart(['--tags', 'x', '--part=2/3'])).toEqual({
    part: 2,
    parts: 3,
  });
  expect(
    parseReleasePart(['product/journeys/specs/pong-game.feature'])
  ).toBeNull();
  expect(() => parseReleasePart(['--part=3/3'])).toThrow();
  expect(() => parseReleasePart(['--part=0/0'])).toThrow();
});

test('malformed or repeated release parts cannot silently select the full suite or the wrong part', () => {
  for (const args of [
    ['--part=invalid'],
    ['--part=1'],
    ['--part=-1/3'],
    ['--part', '1/3'],
    ['--part=0/2', '--part=1/2'],
    ['--part=0/9007199254740992'],
  ])
    expect(() => parseReleasePart(args)).toThrow('--part');
});
