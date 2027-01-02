// @io-wall-ok filesystem process

import path from 'node:path';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceByName,
} from '@platform/fs-server/workspaces';
import { slashPath } from '@platform/os-shared/slash-path';
import { COLOR_PALETTES } from '@platform/ui-shared/color-palette';
import { parseCssColor } from '@platform/ui-shared/css-color';
import {
  renderGameSurfaceTokensCss,
  renderOpeningTokensCss,
  renderThemeCss,
} from '@platform/ui-shared/css-vars';
import { kebab } from '@platform/ui-shared/document-palette';
import { renderTokenNamesTs } from '@platform/ui-shared/render-token-names';
import { renderTokensJson } from '@platform/ui-shared/render-tokens-json';

const REPO = findWorkspaceRoot(import.meta.dir);
const PKG = path.join(import.meta.dir, '..');
const SHARED = workspaceByName(readWorkspaces(REPO), '@platform/ui-shared');
const GENERATE = 'bun run tokens:generate';

const check = process.argv.includes('--check');

async function read(file: string): Promise<string> {
  const handle = Bun.file(file);
  return (await handle.exists()) ? await handle.text() : '';
}

function appleSrgb(color: string, role: string) {
  const value = parseCssColor(color);
  if (!value) throw new Error(`Invalid color for ${role}`);
  return {
    'color-space': 'srgb',
    components: {
      red: String(value.r),
      green: String(value.g),
      blue: String(value.b),
      alpha: String(value.a),
    },
  };
}

function appleColorSet(
  role: 'background' | 'surface' | 'surfaceElevated' | 'text'
) {
  const colors = [
    {
      idiom: 'universal',
      color: appleSrgb(COLOR_PALETTES.light[role], role),
    },
    {
      appearances: [{ appearance: 'luminosity', value: 'dark' }],
      idiom: 'universal',
      color: appleSrgb(COLOR_PALETTES.dark[role], role),
    },
  ];
  return {
    file: path.join(
      REPO,
      'apps/client-swift/src/assets.xcassets',
      `table-${kebab(role)}.colorset`,
      'Contents.json'
    ),
    text: `${JSON.stringify({ info: { author: 'xcode', version: 1 }, colors }, null, 2)}\n`,
  };
}

function androidLaunchColor(scheme: 'light' | 'dark') {
  return {
    file: path.join(
      REPO,
      'apps/client/android/app/src/main/res',
      scheme === 'dark' ? 'values-night' : 'values',
      'colors.xml'
    ),
    text: `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">${COLOR_PALETTES[scheme].background}</color>
</resources>
`,
  };
}

const OUTPUTS: readonly { readonly file: string; readonly text: string }[] = [
  androidLaunchColor('light'),
  androidLaunchColor('dark'),
  appleColorSet('background'),
  appleColorSet('surface'),
  appleColorSet('surfaceElevated'),
  appleColorSet('text'),
  { file: path.join(PKG, 'src', 'tokens.css'), text: renderOpeningTokensCss() },
  {
    file: path.join(PKG, 'src', 'game-surface-tokens.css'),
    text: renderGameSurfaceTokensCss(),
  },
  { file: path.join(PKG, 'src', 'theme.css'), text: renderThemeCss() },
  { file: path.join(PKG, 'src', 'tokens.json'), text: renderTokensJson() },
  {
    file: path.join(SHARED.directory, 'src', 'token-names.ts'),
    text: renderTokenNamesTs(),
  },
];

async function writeOutputs(): Promise<boolean> {
  const staleNames: string[] = [];
  for (const output of OUTPUTS) {
    const name = slashPath(path.relative(REPO, output.file));
    if ((await read(output.file)) === output.text) {
      process.stdout.write(`${name} up to date\n`);
      continue;
    }
    if (!check) {
      await Bun.write(output.file, output.text);
      process.stdout.write(`wrote ${name}\n`);
      continue;
    }
    staleNames.push(name);
    console.error(`${name} is stale — run \`${GENERATE}\``);
  }
  return staleNames.length > 0;
}

if (await writeOutputs()) process.exit(1);
