// @io-wall-ok filesystem
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

function inventory(directory: string) {
  return readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .sort()
    .map((file) => {
      const stat = statSync(join(directory, file));
      return [file, stat.size, stat.mtimeMs];
    });
}

export async function ensureBundle(
  directory: string,
  key: () => string,
  build: () => Promise<void>
) {
  const stamp = directory + '.inputs';
  const fingerprint = key();
  if (existsSync(stamp)) {
    const previous = readFileSync(stamp, 'utf8');
    if (
      existsSync(directory) &&
      previous === JSON.stringify([fingerprint, inventory(directory)])
    )
      return;
    unlinkSync(stamp);
  }
  await build();
  if (
    !existsSync(join(directory, 'index.json')) ||
    !existsSync(join(directory, 'iframe.html')) ||
    fingerprint !== key()
  )
    throw new Error(
      'Incomplete Storybook or inputs changed during build. Retry the audit.'
    );
  writeFileSync(stamp, JSON.stringify([fingerprint, inventory(directory)]));
}
