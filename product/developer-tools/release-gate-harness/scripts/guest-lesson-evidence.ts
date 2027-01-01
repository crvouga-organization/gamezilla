// @io-wall-ok filesystem process
import { copyFileSync, lstatSync, mkdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import * as z from 'zod';

const games = [
  'numberlink',
  'sokoban',
  'chess',
  'connect-four',
  'battleship',
  'quoridor',
  'word-tiles',
  'hearts',
  'pong',
  'light-cycles',
];
const phases = ['menu', 'first-lesson', 'lesson-complete'];
const expected = games.flatMap((game) =>
  phases.map((phase) => `${game}-${phase}`)
);
const journey =
  /(?:^|[./])GuestLessonsTests\/testOfflineGuestLessons(?:\(\))?$/;

const summary = z.object({
  result: z.literal('Passed'),
  totalTestCount: z.literal(1),
  passedTests: z.literal(1),
  failedTests: z.literal(0),
  skippedTests: z.literal(0).optional(),
});
const manifest = z.array(
  z.object({
    testIdentifier: z.string(),
    attachments: z.array(
      z.object({
        suggestedHumanReadableName: z.string().optional(),
        exportedFileName: z.string(),
        isAssociatedWithFailure: z.boolean().optional(),
      })
    ),
  })
);

export function guestLessonScreenshots(report: unknown, attachments: unknown) {
  summary.parse(report);
  const screenshots = new Map<string, string>();
  const files = new Set<string>();
  const test = manifest
    .parse(attachments)
    .find((row) => journey.test(row.testIdentifier));
  if (!test) throw new Error('No evidence for the offline guest test');
  for (const item of test.attachments) {
    if (item.isAssociatedWithFailure || !item.suggestedHumanReadableName)
      continue;
    // xcresulttool can append an ordinal and a UUID to the attachment name.
    const name = item.suggestedHumanReadableName.replace(
      /(?:_.*|\.(?:png|jpe?g|heic))$/i,
      ''
    );
    if (!expected.includes(name)) continue;
    const file = item.exportedFileName;
    if (!/^[^/\\]+\.(?:png|jpe?g|heic)$/i.test(file))
      throw new Error(`Invalid screenshot file for ${name}`);
    if (screenshots.has(name) || files.has(file))
      throw new Error(`Duplicate guest screenshot for ${name}`);
    screenshots.set(name, file);
    files.add(file);
  }
  const missing = expected.filter((name) => !screenshots.has(name));
  if (missing.length)
    throw new Error(`Missing guest screenshots for ${missing.join(', ')}`);
  return screenshots;
}

if (import.meta.main) {
  const results = present(Bun.argv[2], 'guest results directory');
  const exported = present(Bun.argv[3], 'xcresulttool export directory');
  const index = join(exported, 'manifest.json');
  copyFileSync(index, join(results, 'manifest.json'));
  const screenshots = guestLessonScreenshots(
    await Bun.file(join(results, 'summary.json')).json(),
    await Bun.file(index).json()
  );
  const directory = join(results, 'screenshots');
  mkdirSync(directory);
  for (const [name, file] of screenshots) {
    const source = join(exported, file);
    const info = lstatSync(source);
    if (!info.isFile() || info.size === 0)
      throw new Error(`Missing image for ${name}`);
    copyFileSync(source, join(directory, name + extname(file)));
  }
  process.stdout.write(
    `One offline guest test passed with ${screenshots.size} named screenshots.\n`
  );
}
