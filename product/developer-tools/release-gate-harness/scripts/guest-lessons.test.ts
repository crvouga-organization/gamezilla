import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const fixtures = join(import.meta.dir, '../fixtures/ios-guest-lessons');
const route = Bun.file(join(fixtures, 'guest-lessons.swift'));
const moves = Bun.file(join(fixtures, 'guest-lesson-moves.swift'));

test('the appended Swift fixtures require explicit guest lesson opt-in', async () => {
  const journey = await route.text();
  for (const source of [journey, await moves.text()]) {
    expect(source.trim()).toMatch(/^#if IOS_GUEST_LESSONS\n[\s\S]+\n#endif$/);
    expect(source).not.toMatch(
      /\b(XCTSkip|evaluateJavaScript|launchEnvironment)\b/
    );
  }
  expect(journey).toContain('final class GuestLessonsTests: XCTestCase');
  expect(journey).toContain('func testOfflineGuestLessons() throws');
  expect(journey).toContain('for game in GuestGame.allCases');
  expect(journey).toContain('try journey.finish(game, from: target');
});

test('each game has one guest route, one first move and three captures', async () => {
  const games = readdirSync(join(import.meta.dir, '../../../games'), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const journey = await route.text();
  const actions = await moves.text();
  const cases = [...journey.matchAll(/^\s*case (\w+) = "([\w-]+)"$/gm)];
  const played = Array.from(
    actions.matchAll(/^\s*case \.(\w+):$/gm),
    (match) => match[1]
  );
  expect(games).toHaveLength(10);
  expect(cases.map((match) => match[2]).sort()).toEqual(games);
  expect(played.sort()).toEqual(cases.map((match) => match[1]).sort());
  const captures = Array.from(
    (journey + actions).matchAll(/capture\("\\\(game\.rawValue\)-([\w-]+)"/g),
    (match) => match[1]
  );
  expect(captures).toEqual(['menu', 'first-lesson', 'lesson-complete']);
  expect(journey).toContain('"\\(name)-failure"');
  expect(journey).toContain('"\\(name)-diagnostics"');
});
