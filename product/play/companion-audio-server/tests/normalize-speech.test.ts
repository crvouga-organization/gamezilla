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
import { SONIC_SPEECH } from '@platform/sounds-shared/sonic-identity';
import { normalizeCompanionSpeech } from '@product/companion-audio-server/normalize-speech';

function readLoggedCalls(argsFile: string): string[][] {
  return readFileSync(argsFile, 'utf8')
    .trim()
    .split('---\n')
    .filter(Boolean)
    .map((block) => block.trim().split('\n'));
}

const FAKE_TWO_PASS_SCRIPT = (argsFile: string) => `#!/bin/sh
printf '%s\\n' "$@" >> "${argsFile}"
printf -- '---\\n' >> "${argsFile}"
case "$*" in
  *print_format=json*)
    cat > /dev/null
    cat >&2 <<'EOF'
{
  "input_i": "-21.50",
  "input_tp": "-3.20",
  "input_lra": "7.40",
  "input_thresh": "-32.10",
  "target_offset": "-0.10"
}
EOF
    ;;
  *)
    cat
    printf 'NORM'
    ;;
esac
`;

test('normalizeCompanionSpeech runs two-pass linear loudnorm without compression or muffling EQ', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'normalize-speech-'));
  const argsFile = join(dir, 'args.txt');
  const binPath = join(dir, 'fake-ffmpeg');
  writeFileSync(binPath, FAKE_TWO_PASS_SCRIPT(argsFile), 'utf8');
  chmodSync(binPath, 0o755);
  try {
    const input = new Uint8Array([255, 251, 144, 0]);
    const output = await normalizeCompanionSpeech(input, {
      ffmpegPath: binPath,
    });
    expect(output).toEqual(new Uint8Array([255, 251, 144, 0, 78, 79, 82, 77]));
    const [measureArgs, renderArgs] = readLoggedCalls(argsFile);
    expect(measureArgs?.[measureArgs.indexOf('-af') + 1]).toContain(
      `loudnorm=I=${SONIC_SPEECH.sourceLoudnessDecibels}:TP=${SONIC_SPEECH.peakCeilingDecibels}:LRA=11:print_format=json`
    );
    const filter = renderArgs?.[renderArgs.indexOf('-af') + 1] ?? '';
    expect(filter).not.toContain('acompressor');
    expect(filter).not.toContain('equalizer');
    expect(filter).not.toContain('highshelf');
    expect(filter).toContain('highpass=f=65');
    expect(filter).toContain(
      `loudnorm=I=${SONIC_SPEECH.sourceLoudnessDecibels}:TP=${SONIC_SPEECH.peakCeilingDecibels}:LRA=11:measured_I=-21.50:measured_TP=-3.20:measured_LRA=7.40:measured_thresh=-32.10:offset=-0.10:linear=true`
    );
    expect(renderArgs).toContain('libmp3lame');
    expect(renderArgs).toContain('192k');
  } finally {
    if (existsSync(binPath)) unlinkSync(binPath);
    if (existsSync(argsFile)) unlinkSync(argsFile);
    rmdirSync(dir);
  }
});

test('normalizeCompanionSpeech falls back cleanly to single-pass loudnorm when pass 1 emits no JSON', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'normalize-speech-single-'));
  const argsFile = join(dir, 'args.txt');
  const binPath = join(dir, 'fake-ffmpeg');
  writeFileSync(
    binPath,
    `#!/bin/sh
printf '%s\\n' "$@" >> "${argsFile}"
printf -- '---\\n' >> "${argsFile}"
cat
printf 'NORM'
`,
    'utf8'
  );
  chmodSync(binPath, 0o755);
  try {
    const input = new Uint8Array([255, 251, 144, 0]);
    const output = await normalizeCompanionSpeech(input, {
      ffmpegPath: binPath,
    });
    expect(output).toEqual(new Uint8Array([255, 251, 144, 0, 78, 79, 82, 77]));
    const calls = readFileSync(argsFile, 'utf8')
      .trim()
      .split('---\n')
      .filter(Boolean)
      .map((block) => block.trim().split('\n'));
    const renderArgs = calls[1] ?? [];
    const filter = renderArgs[renderArgs.indexOf('-af') + 1] ?? '';
    expect(filter).toContain(
      `loudnorm=I=${SONIC_SPEECH.sourceLoudnessDecibels}:TP=${SONIC_SPEECH.peakCeilingDecibels}:LRA=11`
    );
    expect(filter).not.toContain('linear=true');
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
