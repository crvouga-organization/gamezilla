import { isSpecPath } from '@platform/conformance-shared/spec-paths';
import { DESIGN_SYSTEM_PACKAGES } from './design-vocabulary';
import { sourceOwner } from './workspace-model';

const SOURCE = /\.(?:[cm]?[jt]sx?|css|html|svg)$/;
const NOT_SOURCE =
  /(?:^|\/)(?:tests?|node_modules|\.cache|dist|generated)\/|\.(?:test|spec)\.|\.d\.ts$|^docs\//;

const RAW_COLOR =
  /#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?\b|\b(?:rgba?|hsla?|oklch|oklab)\(/;
const RAW_FACE = /font-family\s*:\s*(?!var\(|inherit|initial|unset)[^;\s]/;
const SHADOW_DECLARATION = /(?:box|text)-shadow\s*:\s*([^;}]*)/g;
const NO_SHADOW = /^(?:none|inherit|initial|unset|revert)\b/;

const THEME_ATTRIBUTE = /\bdata-theme\b/;
const COLOR_SCHEME_QUERY = /\bprefers-color-scheme\b/;
const THEME_STORAGE_KEY = /ui\.prefs\/color-scheme/;
const VIEW_TRANSITION_CSS =
  /(?:view-transition-name\s*:|:{2}view-transition\b)/;
const START_VIEW_TRANSITION = /\bstartViewTransition\s*\(/;
const LIBRARY_BUTTON = /['"]@ui-sdk\/solid\/button['"]/;
const LIBRARY_BUTTON_OWNER = 'platform/ui/ui-client/src/button-parts/index.tsx';
const SILENT_DIALOG =
  /deferredComponent\(\s*\(\) => import\([^)]*\),\s*'(\w*(?:Modal|Sheet|Dialog|Confirmation))',\s*\{\s*fallback: \(\) => null(?!, whenMissing: 'arrive-later')/g;

const LEAKS: readonly { name: string; test: RegExp }[] = [
  { name: 'raw color', test: RAW_COLOR },
  { name: 'raw font face', test: RAW_FACE },
  { name: 'theme attribute', test: THEME_ATTRIBUTE },
  { name: 'color-scheme media query', test: COLOR_SCHEME_QUERY },
  { name: 'theme storage key', test: THEME_STORAGE_KEY },
  { name: 'view-transition CSS', test: VIEW_TRANSITION_CSS },
];

export function isAestheticSource(path: string): boolean {
  return SOURCE.test(path) && !NOT_SOURCE.test(path) && !isSpecPath(path);
}

export function isDesignOwner(path: string): boolean {
  return DESIGN_SYSTEM_PACKAGES.has(sourceOwner(path)?.dir ?? '');
}

export function boundaryHits(path: string, text: string): string[] {
  const out: string[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    for (const leak of LEAKS) {
      const match = leak.test.exec(lines[i] ?? '');
      if (match !== null)
        out.push(`${path}:${i + 1}: ${leak.name} "${match[0]}"`);
    }
  }
  for (const match of text.matchAll(SHADOW_DECLARATION)) {
    const value = (match[1] ?? '').trim();
    if (NO_SHADOW.test(value) || value.includes('var(')) continue;
    const line = text.slice(0, match.index).split('\n').length;
    out.push(`${path}:${line}: raw shadow "${value}"`);
  }
  return out;
}

export function boundaryViolations(
  files: readonly { path: string; text: string }[]
): string[] {
  return files
    .filter((file) => isAestheticSource(file.path))
    .filter((file) => !isDesignOwner(file.path))
    .flatMap((file) => boundaryHits(file.path, file.text))
    .map(
      (hit) =>
        `${hit} — describe the requirement through the semantic design system`
    );
}

type Source = { readonly path: string; readonly text: string };

function linesWith(
  files: readonly Source[],
  use: RegExp,
  advice: string
): string[] {
  return files
    .filter((file) => isAestheticSource(file.path))
    .flatMap((file) =>
      file.text
        .split('\n')
        .flatMap((line, at) =>
          use.test(line) ? [`${file.path}:${at + 1}: ${advice}`] : []
        )
    );
}

export function viewTransitionApiViolations(
  files: readonly Source[]
): string[] {
  return linesWith(
    files,
    START_VIEW_TRANSITION,
    'direct startViewTransition usage — update the view directly'
  );
}

export function silentButtonViolations(files: readonly Source[]): string[] {
  return linesWith(
    files.filter((file) => file.path !== LIBRARY_BUTTON_OWNER),
    LIBRARY_BUTTON,
    'direct library button — use SdkButton from @platform/ui-client/button-parts, which reports a press that fails'
  );
}

export function silentDialogViolations(files: readonly Source[]): string[] {
  return files
    .filter((file) => isAestheticSource(file.path))
    .flatMap((file) =>
      [...file.text.matchAll(SILENT_DIALOG)].map((match) => {
        const line = file.text.slice(0, match.index).split('\n').length;
        return `${file.path}:${line}: ${match[1] ?? ''} opens without a word while it is downloaded — use <Signal event="opening" /> from @platform/ui-semantic-client/semantic-status as its fallback`;
      })
    );
}
