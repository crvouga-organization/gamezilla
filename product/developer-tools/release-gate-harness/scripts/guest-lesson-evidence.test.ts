import { expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { removeTree } from '@platform/fs-server/remove-tree';
import sharp from 'sharp';
import {
  collectGuestLessonEvidence,
  guestLessonScreenshots,
} from './guest-lesson-evidence';

const passed = {
  result: 'Passed',
  totalTestCount: 1,
  passedTests: 1,
  failedTests: 0,
};
const testIdentifier = 'GuestLessonsTests/testOfflineGuestLessons()';
const games = readdirSync(join(import.meta.dir, '../../../games'), {
  withFileTypes: true,
})
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
const labels = games.flatMap((game) =>
  ['menu', 'first-lesson', 'lesson-complete'].map((phase) => game + '-' + phase)
);
const attachments = labels.map((label, i) => ({
  suggestedHumanReadableName:
    label + '_1_3A2B47E5-9771-407F-9656-50A84A724CEB.png',
  exportedFileName: 'attachment-' + i + '.png',
  isAssociatedWithFailure: false,
}));
const first = present(attachments[0], 'first attachment');
const label = present(labels[0], 'first label');

test('only one passed guest test can supply the thirty screenshot labels', () => {
  const row = { testIdentifier, attachments };
  expect(guestLessonScreenshots(passed, [row]).size).toBe(30);
  for (const bad of [
    { result: 'Failed' },
    { passedTests: 0 },
    { failedTests: 1 },
    { skippedTests: 1 },
    { totalTestCount: 2 },
  ])
    expect(() =>
      guestLessonScreenshots({ ...passed, ...bad }, [row])
    ).toThrow();
  for (const rows of [
    [],
    [row, row],
    [{ ...row, testIdentifier: 'OtherTests/testOfflineGuestLessons()' }],
    [{ ...row, attachments: attachments.slice(1) }],
    [{ ...row, attachments: [...attachments, first] }],
  ])
    expect(() => guestLessonScreenshots(passed, rows)).toThrow();
});

test('a misleading label or reused export cannot satisfy a guest screenshot', () => {
  for (const changed of [
    { suggestedHumanReadableName: label + '_bogus-note.txt' },
    { suggestedHumanReadableName: label + '_1_ABC.png' },
    { suggestedHumanReadableName: label + '.jpeg' },
    { suggestedHumanReadableName: label + '-failure.png' },
    { exportedFileName: '../other.png' },
    { exportedFileName: 'attachment-1.png' },
    { exportedFileName: 'ATTACHMENT-1.PNG' },
    { isAssociatedWithFailure: true },
  ]) {
    const files = [{ ...first, ...changed }, ...attachments.slice(1)];
    expect(
      () =>
        guestLessonScreenshots(passed, [
          { testIdentifier, attachments: files },
        ]),
      JSON.stringify(changed)
    ).toThrow();
  }
});

const width = 320;
const height = 640;

function frame(position: number, status = false) {
  const pixels = Buffer.alloc(width * height, 28);
  if (status) pixels.fill(216, 0, width * 20);
  const start = width * (60 + position * 16);
  if (position >= 0) pixels.fill(236, start, start + width * 36);
  return sharp(pixels, { raw: { width, height, channels: 1 } });
}

function exportFixture() {
  const root = mkdtempSync(join(tmpdir(), 'guest-attachments-'));
  const results = join(root, 'results');
  const exported = join(root, 'export');
  mkdirSync(results);
  mkdirSync(exported);
  writeFileSync(join(results, 'summary.json'), JSON.stringify(passed));
  writeFileSync(
    join(exported, 'manifest.json'),
    JSON.stringify([{ testIdentifier, attachments }])
  );
  return {
    results,
    exported,
    check: () => collectGuestLessonEvidence(results, exported),
    cleanup: () => removeTree(root, { whenLocked: 'leave' }),
  };
}

test('a complete export publishes the thirty verified frames under readable names', async () => {
  const fixture = exportFixture();
  try {
    const files = [];
    for (const [index, name] of labels.entries()) {
      const jpeg = index === 0;
      const image = frame(index);
      const exportedFileName = 'attachment-' + index + (jpeg ? '.jpg' : '.png');
      const suggestedHumanReadableName = jpeg ? name + '.jpeg' : name;
      files.push({ suggestedHumanReadableName, exportedFileName });
      const bytes = await (jpeg ? image.jpeg() : image.png()).toBuffer();
      writeFileSync(join(fixture.exported, exportedFileName), bytes);
    }
    writeFileSync(
      join(fixture.exported, 'manifest.json'),
      JSON.stringify([
        {
          testIdentifier: 'mobile-ui-tests/' + testIdentifier,
          attachments: files,
        },
      ])
    );
    expect(await fixture.check()).toBe(30);
    const saved = readdirSync(join(fixture.results, 'screenshots')).sort();
    expect(saved).toEqual(
      labels.map((name, i) => name + (i === 0 ? '.jpg' : '.png')).sort()
    );
  } finally {
    fixture.cleanup();
  }
});

test('a missing, linked, corrupt, truncated, tiny or mislabeled image stops publication', async () => {
  const fixture = exportFixture();
  try {
    const path = join(fixture.exported, first.exportedFileName);
    const valid = await frame(0).png().toBuffer();
    const invalid = 'Invalid guest screenshot for ' + label;
    await expect(fixture.check()).rejects.toThrow(invalid);
    writeFileSync(join(fixture.exported, 'valid.png'), valid);
    symlinkSync('valid.png', path);
    await expect(fixture.check()).rejects.toThrow(invalid);
    unlinkSync(path);
    // Leave a valid header and trailer around a damaged image data stream.
    const corrupt = Buffer.from(valid);
    corrupt.fill(0, corrupt.indexOf('IDAT') + 4, corrupt.length - 12);
    for (const bytes of [
      Buffer.alloc(0),
      Buffer.from('invalid PNG'),
      corrupt,
      valid.subarray(0, -12),
      await frame(0).resize(8, 16).png().toBuffer(),
      await frame(0).jpeg().toBuffer(),
    ]) {
      writeFileSync(path, bytes);
      await expect(fixture.check()).rejects.toThrow(invalid);
    }
    expect(existsSync(join(fixture.results, 'screenshots'))).toBe(false);
    expect(existsSync(join(fixture.results, 'manifest.json'))).toBe(true);
  } finally {
    fixture.cleanup();
  }
});

test('blank content and a status bar on an empty screen cannot count as a lesson', async () => {
  const fixture = exportFixture();
  try {
    for (const image of [frame(-1), frame(-1, true), frame(1).ensureAlpha(0)]) {
      writeFileSync(
        join(fixture.exported, first.exportedFileName),
        await image.png().toBuffer()
      );
      await expect(fixture.check()).rejects.toThrow(
        'Blank guest screenshot for ' + label
      );
    }
  } finally {
    fixture.cleanup();
  }
});

test('re-encoding a frame or only changing its status bar cannot prove a state transition', async () => {
  const fixture = exportFixture();
  try {
    const second = present(attachments[1], 'second attachment');
    const initial = await frame(0).png().toBuffer();
    writeFileSync(join(fixture.exported, first.exportedFileName), initial);
    for (const repeated of [
      initial,
      await frame(0).png({ compressionLevel: 9 }).toBuffer(),
      await frame(0, true).png().toBuffer(),
    ]) {
      writeFileSync(join(fixture.exported, second.exportedFileName), repeated);
      await expect(fixture.check()).rejects.toThrow(
        'Indistinguishable guest screenshots for ' + label
      );
    }
    expect(existsSync(join(fixture.results, 'screenshots'))).toBe(false);
  } finally {
    fixture.cleanup();
  }
});
