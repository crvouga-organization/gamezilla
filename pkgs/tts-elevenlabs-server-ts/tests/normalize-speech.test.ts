import { expect, test } from 'bun:test';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SONIC_SPEECH } from '@pkgs/sounds-shared-ts/sonic-identity';
import { normalizeCompanionSpeech } from '@pkgs/tts-elevenlabs-server-ts/normalize-speech';

test('normalizeCompanionSpeech runs the configured ffmpeg binary without needing ffmpeg on PATH', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'normalize-speech-'));
  const argsFile = join(dir, 'args.txt');
  const binPath = join(dir, 'fake-ffmpeg');
  writeFileSync(
    binPath,
    `#!/bin/sh\nprintf '%s\\n' "$@" > "${argsFile}"\ncat\nprintf 'NORM'\n`,
    'utf8'
  );
  chmodSync(binPath, 0o755);
  try {
    const input = new Uint8Array([255, 251, 144, 0]);
    const output = await normalizeCompanionSpeech(input, {
      ffmpegPath: binPath,
    });
    expect(output).toEqual(new Uint8Array([255, 251, 144, 0, 78, 79, 82, 77]));
    const args = readFileSync(argsFile, 'utf8').trim().split('\n');
    expect(args).toContain('-af');
    const filter = args[args.indexOf('-af') + 1] ?? '';
    expect(filter).toContain(
      `loudnorm=I=${SONIC_SPEECH.sourceLoudnessDecibels}:TP=${SONIC_SPEECH.peakCeilingDecibels}:LRA=6`
    );
    expect(args).toContain('libmp3lame');
  } finally {
    if (existsSync(binPath)) unlinkSync(binPath);
    if (existsSync(argsFile)) unlinkSync(argsFile);
    rmdirSync(dir);
  }
});

test('normalizeCompanionSpeech falls back to raw bytes when the ffmpeg binary exits non-zero', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'normalize-speech-fail-'));
  const binPath = join(dir, 'failing-ffmpeg');
  writeFileSync(binPath, '#!/bin/sh\nexit 1\n', 'utf8');
  chmodSync(binPath, 0o755);
  try {
    const input = new Uint8Array([1, 2, 3, 4]);
    const output = await normalizeCompanionSpeech(input, {
      ffmpegPath: binPath,
    });
    expect(output).toEqual(input);
  } finally {
    unlinkSync(binPath);
    rmdirSync(dir);
  }
});
