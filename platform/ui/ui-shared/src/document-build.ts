import { COLOR_PALETTE } from './color-palette.ts';
import {
  DOCUMENT_THEME_ATTRIBUTE,
  OPENING_FONT_PRELOAD_PATTERN,
} from './colors-types.ts';
import {
  documentThemeBootScript,
  withDocumentPalette,
} from './document-palette.ts';
import { heldScreenScript } from './held-screen-page.ts';

export type OpeningSubject = 'application' | 'installed' | 'site' | 'harness';

const sources = {
  application: {
    'browser-opening.html':
      'product/app-shell/ui-shell-client/src/browser-opening.html',
    'browser-opening.css':
      'product/app-shell/ui-shell-client/src/browser-opening.css',
  },
  harness: {
    'opening.html':
      'product/app-shell/ui-shell-client/src/harness-opening.html',
    'opening.css': 'product/app-shell/ui-shell-client/src/harness-opening.css',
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

export function compileOpening(subject: OpeningSubject) {
  const name = subject === 'installed' ? 'application' : subject;
  return {
    warmup: [
      ...(subject === 'site'
        ? ['../../platform/ui/ui-client/src/private-workspace.css']
        : []),
      '../../platform/ui/tailwind-shared/src/tailwind.css',
      '../../platform/ui/ui-client/src/hosts.css',
    ],
    scopedName: subject === 'site' ? '_[hash:base64:9]' : null,
    template:
      'product/app-shell/ui-shell-client/src/' + name + '-document.html',
    fragments: subject === 'harness' ? sources.harness : sources.application,
    format: (html: string) => {
      const paired = pairAppleLaunchImages(html);
      return subject === 'installed' ? installedDocument(paired) : paired;
    },
    inlineStyles: (source: string) =>
      `<script>${documentThemeBootScript()}</script>${subject === 'site' ? `<script>${heldScreenScript()}</script>` : ''}<style>${withDocumentPalette(source)}</style>`,
    themeSelectors: [
      `[${DOCUMENT_THEME_ATTRIBUTE}]`,
      `[${DOCUMENT_THEME_ATTRIBUTE}=dark]`,
      `[${DOCUMENT_THEME_ATTRIBUTE}=light]`,
    ],
    preload: subject === 'harness' ? null : OPENING_FONT_PRELOAD_PATTERN,
    recovery:
      subject === 'application' || subject === 'site'
        ? {
            path: 'product/app-shell/ui-shell-client/src/unregister.html',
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

const artworkColors = new Map(Object.entries(colors.ART));

export function compileArtworkPaint(token: string): string | undefined {
  return artworkColors.get(token);
}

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
  const marker = '/platform/ui/ui-shared/src/';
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
