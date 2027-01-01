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
const unitlessOpacityVariables = Object.entries(opacity)
  .map(([name, fraction]) => `--ui-opacity-${name}: ${fraction};`)
  .join('\n');
stylesheet.textContent = `:root {\n${unitlessOpacityVariables}\n}\n${board.css}`;
document.head.append(stylesheet);
