import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { GAME_OUTLINES } from '@product/app-shell-client/game-outlines';
import { spaceLauncherGames } from '@product/spaces-client/space-home-screen-view';

const app = join(import.meta.dir, '../ios/App');
const source = Bun.file(join(app, 'tests/guest-lessons.swift'));

test('the iOS guest journey visits every space launcher family exactly once', async () => {
  const swift = await source.text();
  const names = Array.from(
    swift.matchAll(/^\s*case \w+ = "([^"]+)"$/gm),
    (match) => match[1]
  );
  const games = spaceLauncherGames(GAME_OUTLINES);
  expect(games).toHaveLength(10);
  expect(names.sort()).toEqual(games.map((game) => game.name).sort());
  expect(swift).toContain('for game in GuestGame.allCases');
});

test('only the opt-in simulator UI suite can run the guest journey', async () => {
  const project = await Bun.file(
    join(app, 'App.xcodeproj/project.pbxproj')
  ).text();
  const lines = project.split('\n').map((line) => line.trim());
  const record = (part: string) => {
    const matches = lines.filter((line) => line.includes(part));
    expect(matches).toHaveLength(1);
    return matches[0] ?? '';
  };
  const target = record('name = "mobile-ui-tests";');
  const phase = /buildPhases = \((\w+),\)/.exec(target)?.[1];
  const sources = record(`${phase} = {isa = PBXSourcesBuildPhase;`);
  for (const file of ['offline-startup.swift', 'guest-lessons.swift']) {
    const reference = record(`path = "tests/${file}"`).split(' ')[0];
    const build = record(`isa = PBXBuildFile; fileRef = ${reference};`);
    expect(record(`${build.split(' ')[0]},`)).toBe(sources);
  }
  const swift = await source.text();
  expect(swift.trim()).toMatch(
    /^#if targetEnvironment\(simulator\) && IOS_GUEST_LESSONS\n[\s\S]+#endif$/
  );
  expect(project).not.toContain('IOS_GUEST_LESSONS');
  expect(swift).not.toContain('XCTSkip');
});
