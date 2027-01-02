// @io-wall-ok filesystem
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { wallClock } from '@platform/clock-shared/wall';
import { createLogger } from '@platform/logger-shared/logger';
import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import { writeUtf8 } from '@platform/object-store-shared/helpers';
import { run } from '@platform/os-server/command';
import type {
  ScreencastFrame,
  ScreencastStartOptions,
} from '@platform/ui-testing-bun-webview-server/chrome-screencast';
import { ensureFfmpeg } from './ensure-ffmpeg';
import type { Device } from './live-browser';
import { EVIDENCE_DIR } from './live-browser';

export const LIVE_JOURNEY_VIDEOS_SUBDIR = 'videos';

const MIN_FRAME_DURATION_SEC = 0.05;
const MAX_FRAME_DURATION_SEC = 2.0;
const FINAL_FRAME_HOLD_SEC = 1.0;
const MAX_GIF_DURATION_SEC = 18;
const MAX_GIF_BYTES = 4 * 1024 * 1024;
const ENCODE_TIMEOUT_MS = 45_000;

export const JOURNEY_SCREENCAST_OPTIONS: ScreencastStartOptions = {
  quality: 65,
  maxWidth: 960,
  maxHeight: 720,
  everyNthFrame: 3,
  maxBytes: 32 * 1024 * 1024,
  dropOldest: true,
  allowEmpty: true,
};

export type JourneyVideoScenario = {
  readonly testId: string;
  readonly featureUri: string;
  readonly featureName: string;
  readonly scenarioName: string;
  readonly tags: readonly string[];
};

export type JourneyVideoMetadata = {
  readonly schemaVersion: 1;
  readonly slug: string;
  readonly testId: string;
  readonly featureUri: string;
  readonly featureName: string;
  readonly scenarioName: string;
  readonly tags: readonly string[];
  readonly status: 'pass' | 'fail';
  readonly mp4File: string;
  readonly gifFile: string | null;
  readonly frameCount: number;
  readonly durationMs: number;
  readonly mp4Bytes: number;
  readonly gifBytes: number;
  readonly recordedAt: string;
};

export type EncodedJourneyVideo = {
  readonly mp4File: string;
  readonly gifFile: string | null;
  readonly durationMs: number;
  readonly mp4Bytes: number;
  readonly gifBytes: number;
};

export type JourneyVideoRecorder = {
  start(device: Device): Promise<void>;
  finish(status: 'pass' | 'fail'): Promise<JourneyVideoMetadata | null>;
};

const videoLog = createLogger({
  name: 'live-journey:video',
  now: () => wallClock.now(),
});

export function liveJourneyVideosDir(evidenceDir = EVIDENCE_DIR): string {
  return join(evidenceDir, LIVE_JOURNEY_VIDEOS_SUBDIR);
}

export function videoSlug(testId: string): string {
  const base =
    testId
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'journey';
  const suffix = new Bun.CryptoHasher('sha256')
    .update(testId)
    .digest('hex')
    .slice(0, 8);
  return `${base}-${suffix}`;
}

function clampDuration(rawSec: number): number {
  if (!Number.isFinite(rawSec)) return MIN_FRAME_DURATION_SEC;
  return Math.min(
    MAX_FRAME_DURATION_SEC,
    Math.max(MIN_FRAME_DURATION_SEC, rawSec)
  );
}

function buildConcatTimeline(frames: readonly ScreencastFrame[]): {
  readonly lines: readonly string[];
  readonly files: readonly string[];
  readonly durationSec: number;
} {
  const lines: string[] = ['ffconcat version 1.0'];
  const files: string[] = [];
  let durationSec = 0;
  for (const [index, frame] of frames.entries()) {
    const name = `frame-${String(index).padStart(5, '0')}.jpg`;
    const next = frames[index + 1];
    const step =
      next === undefined
        ? FINAL_FRAME_HOLD_SEC
        : clampDuration(next.timestamp - frame.timestamp);
    files.push(name);
    durationSec += step;
    lines.push(`file ${name}`, `duration ${step.toFixed(3)}`);
  }
  const lastFile = files.at(-1);
  if (lastFile !== undefined) lines.push(`file ${lastFile}`);
  return { lines, files, durationSec };
}

function encodeMp4(
  ffmpegPath: string,
  directory: string,
  concatFile: string,
  mp4File: string
): void {
  run(
    ffmpegPath,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      concatFile,
      '-vf',
      "fps=12,scale='min(960,iw)':-2:flags=lanczos,pad=ceil(iw/2)*2:ceil(ih/2)*2",
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-crf',
      '28',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      mp4File,
    ],
    { cwd: directory, timeoutMs: ENCODE_TIMEOUT_MS }
  );
}

function encodeGifPass(input: {
  readonly ffmpegPath: string;
  readonly directory: string;
  readonly mp4File: string;
  readonly gifFile: string;
  readonly speed: number;
  readonly fps: number;
  readonly width: number;
  readonly maxColors: number;
}): number {
  const filter = [
    `setpts=PTS/${input.speed.toFixed(3)}`,
    `fps=${String(input.fps)}`,
    `scale=${String(input.width)}:-1:flags=lanczos`,
    'split[s0][s1]',
  ].join(',');
  const palette = `[s0]palettegen=max_colors=${String(input.maxColors)}:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3`;
  run(
    input.ffmpegPath,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-i',
      input.mp4File,
      '-filter_complex',
      `${filter};${palette}`,
      '-loop',
      '0',
      input.gifFile,
    ],
    { cwd: input.directory, timeoutMs: ENCODE_TIMEOUT_MS }
  );
  return statSync(join(input.directory, input.gifFile)).size;
}

function encodeGifPreview(
  ffmpegPath: string,
  directory: string,
  mp4File: string,
  durationSec: number
): { readonly gifFile: string | null; readonly gifBytes: number } {
  const gifFile = mp4File.replace(/\.mp4$/, '.gif');
  const speed =
    durationSec > MAX_GIF_DURATION_SEC ? durationSec / MAX_GIF_DURATION_SEC : 1;
  try {
    let bytes = encodeGifPass({
      ffmpegPath,
      directory,
      mp4File,
      gifFile,
      speed,
      fps: 4,
      width: 480,
      maxColors: 96,
    });
    if (bytes > MAX_GIF_BYTES) {
      bytes = encodeGifPass({
        ffmpegPath,
        directory,
        mp4File,
        gifFile,
        speed: Math.max(speed, durationSec / 12),
        fps: 2,
        width: 360,
        maxColors: 64,
      });
    }
    return { gifFile, gifBytes: bytes };
  } catch (error) {
    videoLog.warn('gif preview encoding failed', {
      mp4File,
      error: String(error),
    });
    return { gifFile: null, gifBytes: 0 };
  }
}

export async function encodeJourneyFrames(input: {
  readonly slug: string;
  readonly directory: string;
  readonly frames: readonly ScreencastFrame[];
  readonly ffmpegPath?: string;
}): Promise<EncodedJourneyVideo> {
  mkdirSync(input.directory, { recursive: true });
  const tempDir = join(input.directory, `.tmp-${input.slug}`);
  const store = createNodeFsObjectStore({
    rootDir: tempDir,
    fs: wallNodeFs(),
    layout: 'tree',
  });
  const { lines, files, durationSec } = buildConcatTimeline(input.frames);
  const concatFile = 'frames.ffconcat';
  const mp4File = `${input.slug}.mp4`;
  const tempFiles = [...files, concatFile];
  try {
    for (const [index, frame] of input.frames.entries()) {
      const name = files[index];
      if (name === undefined) continue;
      await store.put(name, Buffer.from(frame.jpeg, 'base64'), 'image/jpeg');
    }
    await writeUtf8(store, concatFile, `${lines.join('\n')}\n`);
    const ffmpegPath = input.ffmpegPath ?? ensureFfmpeg();
    encodeMp4(ffmpegPath, tempDir, concatFile, join(input.directory, mp4File));
    const mp4Bytes = statSync(join(input.directory, mp4File)).size;
    const { gifFile, gifBytes } = encodeGifPreview(
      ffmpegPath,
      input.directory,
      mp4File,
      durationSec
    );
    return {
      mp4File,
      gifFile,
      durationMs: Math.round(durationSec * 1000),
      mp4Bytes,
      gifBytes,
    };
  } finally {
    await store.deleteMany(tempFiles).catch(() => undefined);
  }
}

async function captureFinalFrame(
  device: Device,
  lastTimestamp: number | undefined
): Promise<ScreencastFrame | null> {
  try {
    const result = await device.view.cdp<{ data?: string }>(
      'Page.captureScreenshot',
      { format: 'jpeg', quality: 75 }
    );
    if (typeof result.data !== 'string' || result.data.length === 0) {
      return null;
    }
    const timestamp =
      lastTimestamp === undefined
        ? wallClock.now() / 1000
        : lastTimestamp + 0.5;
    return { timestamp, jpeg: result.data };
  } catch {
    return null;
  }
}

async function collectFrames(
  device: Device
): Promise<readonly ScreencastFrame[]> {
  let frames: readonly ScreencastFrame[] = [];
  try {
    frames = await device.screencast.stop();
  } catch (error) {
    videoLog.warn('screencast stop failed', { error: String(error) });
  }
  const finalFrame = await captureFinalFrame(device, frames.at(-1)?.timestamp);
  return finalFrame === null ? frames : [...frames, finalFrame];
}

async function persistScenarioVideo(
  scenario: JourneyVideoScenario,
  evidenceDir: string,
  device: Device,
  status: 'pass' | 'fail'
): Promise<JourneyVideoMetadata | null> {
  const frames = await collectFrames(device);
  if (frames.length === 0) return null;
  const slug = videoSlug(scenario.testId);
  const directory = liveJourneyVideosDir(evidenceDir);
  const encoded = await encodeJourneyFrames({ slug, directory, frames });
  const metadata: JourneyVideoMetadata = {
    schemaVersion: 1,
    slug,
    testId: scenario.testId,
    featureUri: scenario.featureUri,
    featureName: scenario.featureName,
    scenarioName: scenario.scenarioName,
    tags: scenario.tags,
    status,
    mp4File: encoded.mp4File,
    gifFile: encoded.gifFile,
    frameCount: frames.length,
    durationMs: encoded.durationMs,
    mp4Bytes: encoded.mp4Bytes,
    gifBytes: encoded.gifBytes,
    recordedAt: new Date(wallClock.now()).toISOString(),
  };
  const store = createNodeFsObjectStore({
    rootDir: directory,
    fs: wallNodeFs(),
    layout: 'tree',
  });
  await writeUtf8(
    store,
    `${slug}.meta.json`,
    `${JSON.stringify(metadata, null, 2)}\n`,
    'application/json'
  );
  return metadata;
}

export function createJourneyVideoRecorder(
  scenario: JourneyVideoScenario,
  evidenceDir = EVIDENCE_DIR
): JourneyVideoRecorder {
  let activeDevice: Device | null = null;
  let finished = false;
  return {
    start: async (device) => {
      if (activeDevice !== null || finished) return;
      activeDevice = device;
      try {
        await device.screencast.start(JOURNEY_SCREENCAST_OPTIONS);
      } catch (error) {
        activeDevice = null;
        videoLog.warn('screencast start failed', {
          testId: scenario.testId,
          error: String(error),
        });
      }
    },
    finish: async (status) => {
      if (finished || activeDevice === null) return null;
      finished = true;
      const device = activeDevice;
      activeDevice = null;
      try {
        return await persistScenarioVideo(
          scenario,
          evidenceDir,
          device,
          status
        );
      } catch (error) {
        videoLog.warn('journey video recording failed', {
          testId: scenario.testId,
          error: String(error),
        });
        return null;
      }
    },
  };
}

export function readJourneyVideoMetadata(
  evidenceDir = EVIDENCE_DIR
): readonly JourneyVideoMetadata[] {
  const directory = liveJourneyVideosDir(evidenceDir);
  if (!existsSync(directory)) return [];
  const glob = new Bun.Glob('*.meta.json');
  const entries: JourneyVideoMetadata[] = [];
  for (const name of glob.scanSync({ cwd: directory })) {
    try {
      const parsed: unknown = JSON.parse(
        readFileSync(join(directory, name), 'utf8')
      );
      if (isVideoMetadata(parsed)) entries.push(parsed);
    } catch (error) {
      videoLog.warn('skipped unreadable journey video metadata', {
        file: name,
        error: String(error),
      });
    }
  }
  return entries.sort((a, b) =>
    a.featureUri < b.featureUri ? -1 : a.featureUri > b.featureUri ? 1 : 0
  );
}

function isVideoMetadata(value: unknown): value is JourneyVideoMetadata {
  if (typeof value !== 'object' || value === null) return false;
  return (
    Reflect.get(value, 'schemaVersion') === 1 &&
    typeof Reflect.get(value, 'slug') === 'string' &&
    typeof Reflect.get(value, 'testId') === 'string' &&
    typeof Reflect.get(value, 'featureUri') === 'string' &&
    typeof Reflect.get(value, 'scenarioName') === 'string' &&
    typeof Reflect.get(value, 'mp4File') === 'string'
  );
}
