// @io-wall-ok process
import { SONIC_SPEECH } from '@pkgs/sounds-shared-ts/sonic-identity';

export type NormalizeCompanionSpeechOptions = {
  readonly ffmpegPath?: string;
};

export async function normalizeCompanionSpeech(
  bytes: Uint8Array,
  options?: NormalizeCompanionSpeechOptions
): Promise<Uint8Array> {
  const ffmpegPath = options?.ffmpegPath ?? 'ffmpeg';
  const filter = [
    'adelay=35|35',
    'afade=t=in:st=0.035:d=0.04:curve=qsin',
    'highpass=f=85',
    'equalizer=f=2800:t=q:w=1.2:g=-2',
    'highshelf=f=5200:g=-2.5',
    'acompressor=threshold=-20dB:ratio=2.5:attack=15:release=120:makeup=1',
    `loudnorm=I=${SONIC_SPEECH.sourceLoudnessDecibels}:TP=${SONIC_SPEECH.peakCeilingDecibels}:LRA=6`,
  ].join(',');
  const proc = Bun.spawn(
    [
      ffmpegPath,
      '-v',
      'error',
      '-f',
      'mp3',
      '-i',
      'pipe:0',
      '-af',
      filter,
      '-ac',
      '1',
      '-ar',
      '44100',
      '-codec:a',
      'libmp3lame',
      '-b:a',
      '128k',
      '-f',
      'mp3',
      'pipe:1',
    ],
    { stdin: bytes, stdout: 'pipe', stderr: 'pipe' }
  );
  const [out, , code] = await Promise.all([
    new Response(proc.stdout).arrayBuffer(),
    new Response(proc.stderr).arrayBuffer(),
    proc.exited,
  ]);
  return code === 0 && out.byteLength > 0 ? new Uint8Array(out) : bytes;
}
