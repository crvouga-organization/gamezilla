import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  findWorkspaceRoot,
  readWorkspaces,
} from '@platform/fs-server/workspaces';
import { slashPath } from '@platform/os-shared/slash-path';

const ROOT = findWorkspaceRoot(import.meta.dirname);

function stylesheets(): { readonly file: string; readonly css: string }[] {
  return readWorkspaces(ROOT)
    .map(({ directory }) => join(directory, 'src'))
    .filter((source) => existsSync(source))
    .flatMap((source) =>
      readdirSync(source, { recursive: true })
        .map(String)
        .filter((file) => file.endsWith('.css'))
        .map((file) => join(source, file))
    )
    .map((file) => ({
      file: slashPath(relative(ROOT, file)),
      css: readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''),
    }));
}

function withoutInheritance(css: string): string[] {
  return [...css.matchAll(/@property\s+(--[\w-]+)\s*\{([^}]*)\}/g)]
    .filter(([, , rules = '']) => /inherits:\s*false/.test(rules))
    .map(([, name = '']) => name);
}

function askedOfTheParent(css: string, names: ReadonlySet<string>): string[] {
  return [...css.matchAll(/(--[\w-]+)\s*:\s*inherit\b/g)]
    .map(([, name = '']) => name)
    .filter((name) => names.has(name));
}

test('a registered property that does not inherit is found when a rule asks its parent for it', () => {
  const css = `
    @property --alone { syntax: "<length>"; inherits: false; initial-value: 0px; }
    @property --room { syntax: "*"; inherits: false; }
    @property --shared { syntax: "*"; inherits: true; }
    .a { --room: inherit; --shared: inherit; width: var(--alone); }
  `;
  const names = new Set(withoutInheritance(css));
  expect([...names]).toEqual(['--alone', '--room']);
  expect(askedOfTheParent(css, names)).toEqual(['--room']);
});

// regression: board-room-never-reaches-the-board-in-safari
test('no stylesheet hands a property that does not inherit to its children, because Safari never updates it there', () => {
  const sheets = stylesheets();
  const names = new Set(sheets.flatMap(({ css }) => withoutInheritance(css)));
  expect(sheets.length).toBeGreaterThan(0);
  expect(
    sheets.flatMap(({ file, css }) =>
      askedOfTheParent(css, names).map((name) => `${file}: ${name}`)
    )
  ).toEqual([]);
});
