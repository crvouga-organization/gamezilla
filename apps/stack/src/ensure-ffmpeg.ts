// @io-wall-ok filesystem
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { run } from '@platform/os-server/command';
import ffmpeg from 'ffmpeg-static';

export function ensureFfmpeg(): string {
  if (!ffmpeg) throw new Error('The hosted video encoder is unavailable');
  if (!existsSync(ffmpeg)) {
    const installer = fileURLToPath(
      import.meta.resolve('ffmpeg-static/install.js')
    );
    run('node', [installer]);
  }
  return ffmpeg;
}

if (import.meta.main) ensureFfmpeg();
