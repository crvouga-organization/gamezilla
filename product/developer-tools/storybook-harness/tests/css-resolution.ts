import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceByName,
} from '@platform/fs-server/workspaces';
import { renderTokensCss } from '@platform/ui-shared/css-vars';

export type Declaration = {
  readonly file: string;
  readonly selector: string;
  readonly property: string;
  readonly value: string;
};

const ROOT = findWorkspaceRoot(import.meta.dir);
const WORKSPACES = readWorkspaces(ROOT);

export const DESIGN_SYSTEM_PACKAGES = [
  '@platform/ui-client',
  '@platform/ui-command-client',
  '@platform/ui-inspection-client',
  '@platform/ui-markdown-client',
  '@product/ui-records-client',
  '@platform/ui-semantic-client',
  '@product/ui-shell-client',
  '@platform/ui-recovery-client',
  '@platform/ui-devtools-client',
  '@platform/ui-catalog-client',
  '@product/collab-ui-client',
  '@platform/design-system-client',
  '@product/game-sensory-client',
  '@product/game-companion-client',
  '@product/game-ui-client',
  '@product/game-board-ui-client',
  '@product/space-setup-client',
  '@product/space-ui-client',
  '@product/chess-board-client',
  '@product/hearts-board-client',
  '@product/quoridor-board-client',
  '@product/sokoban-board-client',
  '@product/battleship-board-client',
] as const;

export function designSystemPackage(name: string) {
  return workspaceByName(WORKSPACES, name);
}

function stylesheets(pkg: string): string[] {
  const { directory: root, path } = designSystemPackage(pkg);
  const sources = readdirSync(join(root, 'src'), {
    recursive: true,
    encoding: 'utf8',
  }).map((file) => join('src', file));
  return [...readdirSync(root), ...sources]
    .filter((file) => file.endsWith('.css') && !file.endsWith('tokens.css'))
    .map((file) => join(path, file));
}

function ruleDeclarations(
  file: string,
  selector: string,
  body: string
): Declaration[] {
  const out: Declaration[] = [];
  for (const line of body.split(';')) {
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const property = line.slice(0, colon).trim().toLowerCase();
    const value = line
      .slice(colon + 1)
      .trim()
      .replace(/\s+/g, ' ');
    if (property !== '' && value !== '') {
      out.push({ file, selector, property, value });
    }
  }
  return out;
}

function fileDeclarations(file: string): Declaration[] {
  const css = readFileSync(join(ROOT, file), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    ''
  );
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap((rule) =>
    ruleDeclarations(
      file,
      (rule[1] ?? '').trim().replace(/\s+/g, ' '),
      rule[2] ?? ''
    )
  );
}

export function declarations(): readonly Declaration[] {
  return DESIGN_SYSTEM_PACKAGES.flatMap((pkg) =>
    stylesheets(pkg).flatMap(fileDeclarations)
  );
}

export function rootVariables(): Map<string, string> {
  const root = /:root\s*\{([^}]*)\}/.exec(renderTokensCss())?.[1] ?? '';
  const variables = new Map<string, string>();
  for (const match of root.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    variables.set(match[1] ?? '', (match[2] ?? '').trim());
  }
  return variables;
}

const MAX_SUBSTITUTION_PASSES = 25;

type SubstitutionPass = { text: string; substituted: boolean };

function substitutePass(
  value: string,
  variables: ReadonlyMap<string, string>
): SubstitutionPass {
  let substituted = false;
  const text = value.replace(
    /var\(\s*(--[\w-]+)\s*(?:,\s*((?:[^()]|\([^()]*\))*))?\)/g,
    (whole, name: string, fallback: string | undefined) => {
      const found = variables.get(name);
      if (found !== undefined) {
        substituted = true;
        return found;
      }
      if (fallback === undefined) return whole;
      substituted = true;
      return fallback.trim();
    }
  );
  return { text, substituted };
}

export function resolve(
  value: string,
  variables: ReadonlyMap<string, string>
): string {
  let current = value;
  for (let pass = 0; pass < MAX_SUBSTITUTION_PASSES; pass++) {
    const step = substitutePass(current, variables);
    if (!step.substituted) return step.text;
    current = step.text;
  }
  throw new Error(`circular custom property in ${value}`);
}

export function shadowLayers(value: string): string[] {
  if (/^(?:none|initial|inherit|unset)$/.test(value.trim())) return [];
  return value.split(/,(?![^(]*\))/).map((layer) => layer.trim());
}
