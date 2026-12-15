import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { boundedWalk } from '@pkgs/async-root-shared-ts/bounded-iteration';
import { slashPath } from '@pkgs/os-shared-ts/slash-path';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const OWNERS = ['apps', 'libs', 'pkgs'] as const;
const SOURCE = /\.tsx?$/;
const NOT_SHIPPED = /\.(?:stories|example|test|checks)\.tsx?$/;
const MAX_DIRECTORIES = 50_000;

type Job = {
  readonly job: string;
  readonly use: RegExp;
  readonly reasonByOwner: Readonly<Record<string, string>>;
};

const JOBS: readonly Job[] = [
  {
    job: 'switch between views of one place',
    use: /from '@ui-sdk\/(?:solid|core)\/tabs'|(?<!\[)\brole="tab(?:list)?"/,
    reasonByOwner: {
      'pkgs/ui-root-client-ts/src/tabs/index.tsx': 'the one tab row',
      'pkgs/ui-devtools-client-ts/src/tab-strip/index.tsx':
        'closable document tabs in the developer tools',
      'pkgs/ui-devtools-client-ts/src/tab-strip-tab/index.tsx':
        'closable document tabs in the developer tools',
      'pkgs/ui-devtools-client-ts/src/window-manager-window/index.tsx':
        'closable window tabs in the developer tools',
      'pkgs/ui-devtools-client-ts/src/window-manager-tab/index.tsx':
        'closable window tabs in the developer tools',
    },
  },
  {
    job: 'put the tab row on a page or sheet',
    use: /from '@pkgs\/ui-root-client-ts\/tabs'/,
    reasonByOwner: {
      'pkgs/ui-semantic-client-ts/src/semantic-section.tsx': 'Topics',
    },
  },
  {
    job: 'pick one of a few values',
    use: /from '(?:@pkgs\/ui-root-client-ts|\.\.)\/segmented-control(?:\/index)?'|from '@ui-sdk\/(?:solid|core)\/segmented-control'/,
    reasonByOwner: {
      'pkgs/ui-root-client-ts/src/segmented-control/index.tsx':
        'the segmented control',
      'pkgs/ui-semantic-client-ts/src/semantic-selection.tsx': 'Choice',
      'pkgs/ui-root-client-ts/src/theme-controls/index.tsx':
        'the theme preference',
      'pkgs/ui-root-client-ts/src/paired-panels/index.tsx':
        'the toggle a game floats under its board between two boards',
    },
  },
];

function entriesOf(directory: string) {
  return readdirSync(directory, { withFileTypes: true });
}

function subdirectoriesOf(directory: string): string[] {
  return entriesOf(directory)
    .filter((entry) => entry.isDirectory() && entry.name !== 'node_modules')
    .map((entry) => join(directory, entry.name));
}

function shippedSources(): string[] {
  const roots = OWNERS.flatMap((owner) =>
    entriesOf(join(ROOT, owner))
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(ROOT, owner, entry.name, 'src'))
  ).filter((src) => existsSync(src));
  const found: string[] = [];
  const outcome = boundedWalk(
    roots,
    subdirectoriesOf,
    (directory) => {
      for (const entry of entriesOf(directory)) {
        if (!entry.isFile()) continue;
        if (SOURCE.test(entry.name) && !NOT_SHIPPED.test(entry.name))
          found.push(join(directory, entry.name));
      }
    },
    MAX_DIRECTORIES
  );
  if (!outcome.complete)
    throw new Error(`Source walk exceeded ${MAX_DIRECTORIES} directories`);
  return found.map((path) => slashPath(relative(ROOT, path)));
}

const SHIPPED = shippedSources();

for (const job of JOBS) {
  test(`only the named owners ${job.job}`, () => {
    const doers = SHIPPED.filter((path) =>
      job.use.test(readFileSync(join(ROOT, path), 'utf8'))
    ).sort();
    expect(doers).toEqual(Object.keys(job.reasonByOwner).sort());
  });
}
