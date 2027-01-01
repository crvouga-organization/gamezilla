// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compileCssModule } from '@platform/bun-test-solid-client/css-module';
import { opacity } from '@platform/ui-shared/scale';

const stylesheet = document.createElement('style');
const path = fileURLToPath(
  new URL('./chess-board/chess-board.module.css', import.meta.url)
);
const board = compileCssModule(path, readFileSync(path, 'utf8'));
// Happy DOM keeps percentages in computed styles. Supply the same scale as
// fractions so board observations see the unitless values browsers return.
const opacityVariables = Object.entries(opacity)
  .map(([name, value]) => `--ui-opacity-${name}: ${value};`)
  .join('\n');
stylesheet.textContent = `:root {\n${opacityVariables}\n}\n${board.css}`;
document.head.append(stylesheet);
