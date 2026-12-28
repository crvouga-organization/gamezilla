import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  findWorkspaceRoot,
  readWorkspaces,
} from '@platform/fs-server/workspaces';

const ROOT = findWorkspaceRoot(import.meta.dirname);

type Sheet = { readonly file: string; readonly css: string };

function stylesheets(): Sheet[] {
  return readWorkspaces(ROOT).flatMap(({ directory, path }) => {
    const source = join(directory, 'src');
    if (!existsSync(source)) return [];
    return readdirSync(source, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.css'))
      .map((file) => ({
        file: join(path, 'src', file),
        css: readFileSync(join(source, file), 'utf8'),
      }));
  });
}

function handedDownProperties(sheets: readonly Sheet[]): string[] {
  const plain = sheets.map(({ file, css }) => ({
    file,
    css: css.replace(/\/\*[\s\S]*?\*\//g, ''),
  }));
  const registered = new Set(
    plain.flatMap(({ css }) =>
      [...css.matchAll(/@property\s+(--[\w-]+)\s*\{([^}]*)\}/g)]
        .filter(([, , body = '']) => /inherits\s*:\s*false/.test(body))
        .map(([, name = '']) => name)
    )
  );
  return plain.flatMap(({ file, css }) =>
    [...css.matchAll(/(--[\w-]+)\s*:\s*inherit\s*[;}]/g)]
      .map(([, name = '']) => name)
      .filter((name) => registered.has(name))
      .map((name) => `${file}: ${name}`)
  );
}

test('a hand-down is found in another file than the one that registers the property', () => {
  expect(
    handedDownProperties([
      {
        file: 'stage.css',
        css: `@property --room { syntax: "*"; inherits: false; }
          @property --tone { syntax: "*"; inherits: true; }`,
      },
      {
        file: 'board.css',
        css: `.a { --room: inherit; } .b { --tone: inherit; }
          .c { --other: inherit } /* .d { --room: inherit; } */
          .e { max-width: var(--room); --room: 4px }`,
      },
    ])
  ).toEqual(['board.css: --room']);
});

test('no stylesheet hands down a property that Safari would leave at its first value', () => {
  const sheets = stylesheets();
  expect(
    sheets.some(({ css }) => css.includes('@property --game-board-room'))
  ).toBe(true);
  expect(handedDownProperties(sheets)).toEqual([]);
});
