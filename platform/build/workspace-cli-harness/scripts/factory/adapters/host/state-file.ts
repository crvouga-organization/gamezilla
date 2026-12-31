// @io-wall-ok filesystem
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type StateFile = {
  readonly read: () => string | undefined;
  readonly write: (text: string) => void;
};

export function stateFile(path: string): StateFile {
  return {
    read: () => (existsSync(path) ? readFileSync(path, 'utf8') : undefined),
    write(text) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    },
  };
}
