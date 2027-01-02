import { expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EvidenceRecord } from '@platform/conformance-shared/evidence';
import { removeTree } from '@platform/fs-server/remove-tree';
import { run } from '@platform/os-server/command';
import { ensureFfmpeg } from '../src/ensure-ffmpeg';
import {
  buildLiveJourneyReport,
  classifyFlow,
} from '../src/live-journey-report';
import {
  encodeJourneyFrames,
  type JourneyVideoMetadata,
  videoSlug,
} from '../src/live-journey-video';

function recordOf(
  specUri: string,
  obligations: EvidenceRecord['obligations']
): EvidenceRecord {
  return {
    specUri,
    kind: 'behavior',
    specSha256: 'abc123',
    packageName: '@apps/stack',
    obligations,
  };
}

function videoOf(
  overrides: Partial<JourneyVideoMetadata> & {
    readonly testId: string;
    readonly featureUri: string;
    readonly scenarioName: string;
  }
): JourneyVideoMetadata {
  const slug = overrides.slug ?? videoSlug(overrides.testId);
  return {
    schemaVersion: 1,
    slug,
    featureName: 'Feature',
    tags: ['@domain:journeys'],
    status: 'pass',
    mp4File: `${slug}.mp4`,
    gifFile: `${slug}.gif`,
    frameCount: 24,
    durationMs: 4200,
    mp4Bytes: 120_000,
    gifBytes: 85_000,
    recordedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('classifies sign-ups, subscribing, multiplayer, matchmaking, and other flows accurately', () => {
  expect(classifyFlow('product/auth/specs/sign-in.feature')).toBe('sign-up');
  expect(
    classifyFlow(
      'product/journeys/specs/critical-journeys.feature',
      'Signing in with Google hands the person to Google with the way back'
    )
  ).toBe('sign-up');
  expect(
    classifyFlow('product/journeys/specs/subscribe-and-manage.feature')
  ).toBe('subscribing');
  expect(classifyFlow('product/billing/specs/payments.feature')).toBe(
    'subscribing'
  );
  expect(classifyFlow('product/journeys/specs/multiplayer-game.feature')).toBe(
    'multiplayer'
  );
  expect(classifyFlow('product/journeys/specs/join-and-offline.feature')).toBe(
    'multiplayer'
  );
  expect(classifyFlow('product/journeys/specs/matchmaking-chess.feature')).toBe(
    'matchmaking'
  );
  expect(classifyFlow('product/journeys/specs/first-opening.feature')).toBe(
    'other'
  );
});

function sampleRunFixtures() {
  const subVideo = videoOf({
    testId: 'subscribe-test',
    featureUri: 'product/journeys/specs/subscribe-and-manage.feature',
    scenarioName:
      'A new account subscribes through checkout and cancels in the billing portal',
  });
  const mpVideo = videoOf({
    testId: 'multiplayer-test',
    featureUri: 'product/journeys/specs/multiplayer-game.feature',
    scenarioName: 'Two people play a live multiplayer game together',
  });
  const mmVideo = videoOf({
    testId: 'matchmaking-test',
    featureUri: 'product/journeys/specs/matchmaking-chess.feature',
    scenarioName: 'Two players matchmake into a live chess game',
    status: 'fail',
  });
  const signInVideo = videoOf({
    testId: 'signin-test',
    featureUri: 'product/auth/specs/sign-in.feature',
    scenarioName: 'Signing in with Google hands the person to Google',
  });
  const records: EvidenceRecord[] = [
    recordOf('product/auth/specs/sign-in.feature', [
      {
        id: 'Signing in with Google hands the person to Google',
        layer: 'release',
        status: 'pass',
      },
    ]),
    recordOf('product/journeys/specs/subscribe-and-manage.feature', [
      {
        id: 'A new account subscribes through checkout and cancels in the billing portal',
        layer: 'release',
        status: 'pass',
      },
    ]),
    recordOf('product/journeys/specs/multiplayer-game.feature', [
      {
        id: 'Two people play a live multiplayer game together',
        layer: 'release',
        status: 'pass',
      },
    ]),
    recordOf('product/journeys/specs/matchmaking-chess.feature', [
      {
        id: 'Two players matchmake into a live chess game',
        layer: 'release',
        status: 'fail',
        detail: 'Queue timed out waiting for peer',
      },
    ]),
  ];
  return {
    subVideo,
    records,
    videos: [signInVideo, subVideo, mpVideo, mmVideo],
  };
}

test('builds a single HTML report and GitHub Actions summary with inline GIFs and MP4 links for all four critical pillars', () => {
  const publicBaseUrl =
    'https://play.example.test/reports/live-journeys/run-999-1-abcdef012345';
  const { subVideo, records, videos } = sampleRunFixtures();
  const report = buildLiveJourneyReport({
    runId: '999',
    runAttempt: '1',
    sha: '1234567890abcdef',
    repository: 'team/gamezilla',
    environment: 'prd',
    generatedAt: '2027-01-01T12:00:00.000Z',
    publicBaseUrl,
    workflowRunUrl: 'https://github.com/team/gamezilla/actions/runs/999',
    records,
    videos,
  });

  expect(report.manifest.status).toBe('fail');
  expect(report.manifest.totals).toEqual({
    passed: 3,
    failed: 1,
    total: 4,
    videos: 4,
  });
  const byCat = new Map(report.manifest.categories.map((cat) => [cat.id, cat]));
  expect(byCat.get('sign-up')?.status).toBe('pass');
  expect(byCat.get('subscribing')?.status).toBe('pass');
  expect(byCat.get('multiplayer')?.status).toBe('pass');
  expect(byCat.get('matchmaking')?.status).toBe('fail');

  expect(report.markdown).toContain(
    `[Open Full Interactive Video Report (All HTML5 MP4 Players)](${publicBaseUrl}/report.html)`
  );
  expect(report.markdown).toContain('## Critical Flow Scorecard');
  expect(report.markdown).toContain('## ❌ Failed Flows');
  expect(report.markdown).toContain('Queue timed out waiting for peer');
  expect(report.markdown).toContain(
    `![A new account subscribes through checkout and cancels in the billing portal](${publicBaseUrl}/${subVideo.gifFile})`
  );
  expect(report.markdown).toContain(`${publicBaseUrl}/${subVideo.mp4File}`);
  expect(new TextEncoder().encode(report.markdown).byteLength).toBeLessThan(
    900_000
  );

  expect(report.html).toContain('<!doctype html>');
  expect(report.html).toContain(`src="./${subVideo.mp4File}"`);
  expect(report.html).toContain('Sign-ups &amp; Auth');
  expect(report.html).toContain('Subscribing &amp; Billing');
  expect(report.html).toContain('Multiplayer');
  expect(report.html).toContain('Matchmaking');
});

test('encodes recorded screencast JPEG frames into real MP4 and animated GIF files', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'journey-video-test-'));
  try {
    const ffmpeg = ensureFfmpeg();
    const sampleDir = join(dir, 'samples');
    mkdirSync(sampleDir, { recursive: true });
    const frames: { timestamp: number; jpeg: string }[] = [];
    for (const [index, color] of [
      '0x1f6feb',
      '0x2ea043',
      '0xf85149',
    ].entries()) {
      const jpgPath = join(sampleDir, `c-${index}.jpg`);
      run(ffmpeg, [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        `color=c=${color}:s=320x240:d=0.1`,
        '-frames:v',
        '1',
        jpgPath,
      ]);
      frames.push({
        timestamp: 100 + index * 0.5,
        jpeg: readFileSync(jpgPath).toString('base64'),
      });
    }
    const outDir = join(dir, 'out');
    const slug = videoSlug(
      'product/journeys/specs/subscribe-and-manage.feature#trial'
    );
    const encoded = await encodeJourneyFrames({
      slug,
      directory: outDir,
      frames,
      ffmpegPath: ffmpeg,
    });
    expect(encoded.mp4File).toBe(`${slug}.mp4`);
    expect(encoded.gifFile).toBe(`${slug}.gif`);
    expect(existsSync(join(outDir, encoded.mp4File))).toBe(true);
    expect(encoded.gifFile && existsSync(join(outDir, encoded.gifFile))).toBe(
      true
    );
    expect(encoded.mp4Bytes).toBeGreaterThan(500);
    expect(encoded.gifBytes).toBeGreaterThan(200);
    expect(statSync(join(outDir, encoded.mp4File)).size).toBe(encoded.mp4Bytes);
  } finally {
    removeTree(dir);
  }
}, 30_000);
