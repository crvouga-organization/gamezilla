import { COLOR_PALETTE } from './color-palette.ts';
import { OPENING_FONT_PRELOAD_PATTERN } from './colors-types.ts';
import {
  documentThemeBootScript,
  withDocumentPalette,
} from './document-palette.ts';

export type OpeningSubject = 'application' | 'installed' | 'site' | 'harness';

const sources = {
  application: {
    'browser-opening.html': 'pkgs/ui-shell-client-ts/src/browser-opening.html',
    'browser-opening.css': 'pkgs/ui-shell-client-ts/src/browser-opening.css',
  },
  harness: {
    'opening.html': 'pkgs/ui-shell-client-ts/src/harness-opening.html',
    'opening.css': 'pkgs/ui-shell-client-ts/src/harness-opening.css',
  },
} as const;

const APPLE_LAUNCH_IMAGE = new RegExp(
  [
    '<link\\b[^<>]*\\brel="apple-touch-startup-image"[^<>]*',
    '\\bhref="([^"]*apple-splash-)dark-([^"]+)"[^<>]*',
    '\\bmedia="([^"]*)"[^<>]*\\/>',
  ].join(''),
  'g'
);

export function pairAppleLaunchImages(html: string): string {
  return html.replace(
    APPLE_LAUNCH_IMAGE,
    (link: string, prefix: string, size: string, media: string) => {
      if (media.includes('prefers-color-scheme')) return link;
      const tag = (scheme: 'dark' | 'light') => {
        const href = `${prefix}${scheme}-${size}`;
        const query = `(prefers-color-scheme: ${scheme}) and ${media}`;
        return (
          `<link rel="apple-touch-startup-image" href="${href}"\n` +
          `    media="${query}" />`
        );
      };
      return `${tag('dark')}\n  ${tag('light')}`;
    }
  );
}

function installedDocument(html: string) {
  return html
    .replace(/<link\b[^<>]*>/g, (link) =>
      /\s(?:rel="(?:apple-touch-startup-image|manifest|apple-touch-icon)"|href="\/pwa\/)/.test(
        link
      )
        ? ''
        : link
    )
    .replace(
      'shrink-to-fit=no',
      'viewport-fit=cover, interactive-widget=resizes-content'
    );
}

function openingTheme(subject: OpeningSubject): string {
  const script = documentThemeBootScript();
  return subject === 'site'
    ? `document.addEventListener("online-play",function(){${script}},{once:true});`
    : script;
}

export function compileOpening(subject: OpeningSubject) {
  const name = subject === 'installed' ? 'application' : subject;
  return {
    warmup: [
      ...(subject === 'site'
        ? ['../../pkgs/ui-root-client-ts/src/private-workspace.css']
        : []),
      '../../pkgs/tailwind-shared-ts/src/tailwind.css',
      '../../pkgs/ui-root-client-ts/src/hosts.css',
    ],
    scopedName: subject === 'site' ? '_[hash:base64:9]' : null,
    template: 'pkgs/ui-shell-client-ts/src/' + name + '-document.html',
    fragments: subject === 'harness' ? sources.harness : sources.application,
    format: (html: string) => {
      const paired = pairAppleLaunchImages(html);
      return subject === 'installed' ? installedDocument(paired) : paired;
    },
    inlineStyles: (source: string) =>
      `<script>${openingTheme(subject)}</script><style>${withDocumentPalette(source)}</style>`,
    preload: subject === 'harness' ? null : OPENING_FONT_PRELOAD_PATTERN,
    recovery:
      subject === 'application' || subject === 'site'
        ? {
            path: 'pkgs/ui-shell-client-ts/src/unregister.html',
            file: 'unregister.html',
          }
        : null,
    define: {
      'import.meta.env.APP_CANVAS_COLOR': JSON.stringify(
        COLOR_PALETTE.background
      ),
    },
  };
}

import * as layers from './layers.ts';
import * as motion from './motion.ts';
import * as colors from './palette-values.ts';
import * as scales from './scale.ts';
import * as sizes from './sizes.ts';
import * as tones from './tones.ts';

type Table =
  | string
  | number
  | boolean
  | readonly Table[]
  | { readonly [key: string]: Table };
const modules = new Map<string, Readonly<Record<string, Table>>>([
  ['palette-values.ts', colors],
  ['scale.ts', scales],
  ['layers.ts', layers],
  ['motion.ts', motion],
  ['sizes.ts', sizes],
  ['tones.ts', tones],
]);
export function compileTokenTables(id: string): string | null {
  const marker = '/pkgs/ui-root-shared-ts/src/';
  const index = id.lastIndexOf(marker);
  if (index === -1) return null;
  const name = id.slice(index + marker.length);
  const tables = modules.get(name);
  if (!tables) return null;
  return Object.entries(tables)
    .map(
      ([key, value]) =>
        'export const ' + key + '=' + JSON.stringify(value) + ';'
    )
    .join('\n');
}
