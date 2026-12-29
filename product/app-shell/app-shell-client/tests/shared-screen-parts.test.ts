import { expect, test } from 'bun:test';
import {
  CLIENT_STAGES,
  DEFERRED_SCREEN_ENTRIES,
} from '@product/app-shell-client/game-chunks';
import { NAVIGATION_STAGE } from '@product/app-shell-client/start-stages';

const REPO = new URL('../../../../', import.meta.url);
const UI_PACKAGES = new URL('platform/ui/ui-client/node_modules', REPO);

const PATHS = DEFERRED_SCREEN_ENTRIES.flatMap((entry) =>
  typeof entry === 'string' ? [entry] : [...entry.entries]
).map((path) => path.replace(/\?.*$/, ''));

test('every part claimed for a chunk is a file, so none is dropped silently', async () => {
  const missing: string[] = [];
  for (const path of PATHS) {
    const file = path.startsWith('/@ui-sdk/')
      ? `${UI_PACKAGES.href}${path}`
      : new URL(`.${path}`, REPO).href;
    if (!(await Bun.file(new URL(file)).exists())) missing.push(path);
  }

  expect(missing).toEqual([]);
});

test('parts that several screens share are claimed before any screen, which would otherwise own them', () => {
  const screens = CLIENT_STAGES[NAVIGATION_STAGE].filter((path) =>
    path.endsWith('.tsx')
  );
  const firstScreen = Math.min(...screens.map((path) => PATHS.indexOf(path)));
  expect(screens.length).toBeGreaterThan(0);
  expect(firstScreen).toBeGreaterThan(0);

  const shared = [
    'moderation-shared/src/username-rules.ts',
    'profile-client/src/ensure-profile.ts',
    'profile-client/src/user-profile-avatar.tsx',
    'ui-records-client/src/listing.tsx',
    'ui-client/src/text-input/index.tsx',
    'ui-client/src/segmented-control/index.tsx',
    'ui-semantic-client/src/semantic-field.tsx',
    'ui-semantic-client/src/semantic-selection.tsx',
    'ui-semantic-client/src/semantic-profile.tsx',
    'friends-shared/src/mutations.ts',
  ];
  const late = shared.filter((part) => {
    const at = PATHS.findIndex((path) => path.endsWith(`/${part}`));
    return at < 0 || at > firstScreen;
  });

  expect(late).toEqual([]);
});

test('puzzle schedules are claimed before the play state that also uses them', () => {
  const outlines = PATHS.indexOf(
    '/product/game-catalog/game-plugins-shared/src/puzzle-game-outlines.ts'
  );
  const playState = PATHS.indexOf(
    '/product/play/game-puzzle-shared/src/puzzle-sessions.ts'
  );

  expect(outlines).toBeGreaterThanOrEqual(0);
  expect(outlines).toBeLessThan(playState);
});
