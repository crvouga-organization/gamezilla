// @io-wall-ok filesystem process
import { copyFileSync, lstatSync, mkdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import sharp from 'sharp';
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
  /^(?:mobile[-_]ui[-_]tests[./])?GuestLessonsTests\/testOfflineGuestLessons(?:\(\))?$/;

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

// XCTest can export the literal name or add an ordinal, a UUID and an image extension.
const labelPattern =
  /^([a-z-]+)(?:_\d+_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})?(?:\.(png|jpe?g|heic))?$/i;
const filePattern = /^[a-z0-9_-]+\.(png|jpe?g|heic)$/i;

function format(extension: string) {
  return extension
    .toLowerCase()
    .replace(/^jpg$/, 'jpeg')
    .replace(/^heic$/, 'heif');
}

function mappedName(label: string, file: string) {
  const match = labelPattern.exec(label);
  const name = match?.[1];
  if (!name || !expected.includes(name)) return;
  const extension = filePattern.exec(file)?.[1];
  if (!extension || (match[2] && format(match[2]) !== format(extension)))
    throw new Error('Invalid screenshot file for ' + name);
  return name;
}

export function guestLessonScreenshots(report: unknown, attachments: unknown) {
  summary.parse(report);
  const screenshots = new Map<string, string>();
  const files = new Set<string>();
  const tests = manifest
    .parse(attachments)
    .filter((row) => journey.test(row.testIdentifier));
  if (tests.length !== 1)
    throw new Error(
      'Expected one offline guest test in the attachment manifest'
    );
  const test = present(tests[0], 'offline guest test');
  for (const item of test.attachments) {
    if (item.isAssociatedWithFailure || !item.suggestedHumanReadableName)
      continue;
    const file = item.exportedFileName;
    const name = mappedName(item.suggestedHumanReadableName, file);
    if (!name) continue;
    if (screenshots.has(name) || files.has(file.toLowerCase()))
      throw new Error('Duplicate guest screenshot for ' + name);
    screenshots.set(name, file);
    files.add(file.toLowerCase());
  }
  const missing = expected.filter((name) => !screenshots.has(name));
  if (missing.length)
    throw new Error('Missing guest screenshots for ' + missing.join(', '));
  return screenshots;
}

// libpng can return all pixels from a file truncated just before IEND.
const pngEnd = Buffer.from('0000000049454e44ae426082', 'hex');
const jpegEnd = Buffer.from([0xff, 0xd9]);

function screenshotBytes(path: string, type: string) {
  const info = lstatSync(path);
  if (!info.isFile() || !info.size || info.size > 32 * 1024 * 1024)
    throw new Error('Expected a regular screenshot file');
  const bytes = readFileSync(path);
  if (type === 'png' && !bytes.subarray(-pngEnd.length).equals(pngEnd))
    throw new Error('Incomplete PNG');
  if (type === 'jpeg' && !bytes.subarray(-jpegEnd.length).equals(jpegEnd))
    throw new Error('Incomplete JPEG');
  return bytes;
}

async function visibleFrame(path: string) {
  const type = format(extname(path).slice(1));
  const source = sharp(screenshotBytes(path, type), {
    failOn: 'warning',
    limitInputPixels: 16_000_000,
  });
  const image = await source.metadata();
  if (image.format !== type || (image.pages ?? 1) !== 1)
    throw new Error('Expected a single image matching the file extension');
  if (image.width < 320 || image.height < 640)
    throw new Error('Expected an iPhone screenshot');
  // Normalize the decoded pixels and ignore transparent data, the status bar and the home indicator.
  const pixels = await source
    .flatten({ background: '#fff' })
    .resize(64, 128, { fit: 'fill', fastShrinkOnLoad: false })
    .greyscale()
    .raw()
    .toBuffer();
  return pixels.subarray(64 * 10, -64 * 10);
}

function distinct(frame: Buffer, other: Buffer) {
  // At least 0.25% of the interior must change by eight or more gray levels.
  let changes = 0;
  for (const [i, value] of frame.entries()) {
    if (Math.abs(value - other.readUInt8(i)) >= 8) changes++;
    if (changes * 400 >= frame.length) return true;
  }
  return false;
}

async function verifyFrames(
  screenshots: ReadonlyMap<string, string>,
  exported: string
) {
  const verified = new Map<string, Buffer>();
  for (const [name, file] of screenshots) {
    const frame = await visibleFrame(join(exported, file)).catch(
      (cause: unknown) => {
        throw new Error('Invalid guest screenshot for ' + name, { cause });
      }
    );
    const mean = frame.reduce((sum, value) => sum + value, 0) / frame.length;
    const variance =
      frame.reduce((sum, value) => sum + (value - mean) ** 2, 0) / frame.length;
    if (variance < 16) throw new Error('Blank guest screenshot for ' + name);
    for (const [previous, pixels] of verified)
      if (!distinct(frame, pixels))
        throw new Error(
          'Indistinguishable guest screenshots for ' + previous + ' and ' + name
        );
    verified.set(name, frame);
  }
}

export async function collectGuestLessonEvidence(
  results: string,
  exported: string
) {
  const index = join(exported, 'manifest.json');
  copyFileSync(index, join(results, 'manifest.json'));
  const screenshots = guestLessonScreenshots(
    await Bun.file(join(results, 'summary.json')).json(),
    await Bun.file(index).json()
  );
  await verifyFrames(screenshots, exported);
  const directory = join(results, 'screenshots');
  mkdirSync(directory);
  for (const [name, file] of screenshots)
    copyFileSync(join(exported, file), join(directory, name + extname(file)));
  return screenshots.size;
}

if (import.meta.main) {
  const count = await collectGuestLessonEvidence(
    present(Bun.argv[2], 'guest results directory'),
    present(Bun.argv[3], 'xcresulttool export directory')
  );
  process.stdout.write(
    'One offline guest test passed with ' + count + ' named screenshots.\n'
  );
}
