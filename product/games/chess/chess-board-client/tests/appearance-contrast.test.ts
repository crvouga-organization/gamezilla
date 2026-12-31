import { expect, test } from 'bun:test';
import { compositeOver, contrastRatio } from '@platform/ui-shared/contrast';
import { parseCssColor, rgbaToRgb8 } from '@platform/ui-shared/css-color';
import {
  boardThemePreset,
  boardThemeToCssVars,
  defaultBoardTheme,
  mergeBoardTheme,
  resolveBoardColor,
} from '@product/chess-board-shared/board-theme';
import { figureBackground } from '../src/chess-board-pieces/figures';

for (const scheme of ['dark', 'light'] as const) {
  function color(value: string | undefined) {
    const parsed = parseCssColor(resolveBoardColor(value ?? '', scheme));
    if (!parsed) throw new Error(`Missing color ${String(value)}`);
    return parsed;
  }
  const ratio = (a: ReturnType<typeof color>, b: ReturnType<typeof color>) =>
    contrastRatio(rgbaToRgb8(a), rgbaToRgb8(b));
  function checkPieces(surface: ReturnType<typeof color>) {
    for (const style of [
      'carved',
      'classic',
      'neo',
      'high-contrast',
    ] as const) {
      for (const code of [
        'wk',
        'wq',
        'wb',
        'wn',
        'wr',
        'wp',
        'bk',
        'bq',
        'bb',
        'bn',
        'br',
        'bp',
      ] as const) {
        const svg = decodeURIComponent(figureBackground(code, style));
        const fill = color(/fill="([^"]+)"/.exec(svg)?.[1]);
        const edge = color(/stroke="([^"]+)"/.exec(svg)?.[1]);
        expect(ratio(fill, edge)).toBeGreaterThanOrEqual(3);
        expect(
          Math.max(ratio(fill, surface), ratio(edge, surface))
        ).toBeGreaterThanOrEqual(3);
      }
    }
  }
  for (const theme of [
    'default',
    'emerald',
    'walnut',
    'ocean',
    'slate',
  ] as const) {
    test(`${scheme} ${theme} keeps both armies, marks and labels legible`, () => {
      const board = mergeBoardTheme(
        defaultBoardTheme(scheme),
        boardThemePreset(theme),
        scheme
      );
      const vars = boardThemeToCssVars(board, scheme);
      for (const tone of ['light', 'dark'] as const) {
        const square = color(vars[`--chess-sq-${tone}`]);
        expect(
          ratio(color(vars[`--chess-coord-on-${tone}`]), square)
        ).toBeGreaterThanOrEqual(4.5);
        for (const ink of [
          board.legalMoveDot,
          board.legalMoveCaptureRing,
          vars['--chess-focus-band'],
        ])
          expect(
            ratio(compositeOver(color(ink), square), square)
          ).toBeGreaterThanOrEqual(3);
        const surfaces = [
          square,
          ...[board.selected, board.lastMove, board.check, board.premove].map(
            (wash) => compositeOver(color(wash), square)
          ),
        ];
        for (const surface of surfaces) {
          expect(
            ratio(color(vars['--chess-focus-band']), surface)
          ).toBeGreaterThanOrEqual(3);
          checkPieces(surface);
        }
      }
    });
  }
}
