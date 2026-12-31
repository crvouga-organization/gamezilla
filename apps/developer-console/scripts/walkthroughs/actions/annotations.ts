import { expect } from '@playwright/test';
import { withBoardMoves } from '@product/app-shell-harness/game-session-move-list';
import { Handles as H } from '@product/test-ids-shared/handles';
import type { Director, Player } from '@product/walkthrough-harness/director';
import { disablePremoves } from './chess-controls';
import { opening } from './matches';

const hintedPiece = 'button[data-square][aria-label*="Hint:"]';

export async function ideaHint(a: Player) {
  await a.hit(H.puzzleFeedActionHint);
  await a.attribute('puzzle-assistant', 'data-observation', 'idea');
  await expect(a.page.locator(hintedPiece)).toHaveCount(0);
}

export async function pieceHint(a: Player) {
  await a.hit(H.puzzleFeedActionHint);
  await a.verify('The piece is identified', async () => {
    const hint = a.page.locator(hintedPiece);
    await expect(hint).toHaveCount(1);
    return (await hint.getAttribute('aria-label')) ?? '';
  });
}

export async function solutionArrow(a: Player) {
  await a.verify(
    'The hint has a solid green arrow from the marked piece to the legal solution',
    async () => {
      const source = await a.page
        .locator('button[data-square][aria-label*="Solution: move"]')
        .getAttribute('data-square');
      const target = await a.page
        .locator('button[data-square][aria-label*="Solution destination"]')
        .getAttribute('data-square');
      if (!source || !target) throw Error('Missing solution squares');
      const arrow = a.page.locator('[data-testid$="-layer-arrows"]:visible g');
      await expect(arrow).toHaveCount(1);
      const shaft = arrow.locator('path[stroke]');
      await expect(arrow).toBeVisible();
      await expect(shaft).toHaveCSS('visibility', 'visible');
      await verifyEndpoints(a, source, target);
      const { colour, dash } = await shaft.evaluate((el) => ({
        colour: getComputedStyle(el).stroke,
        dash: getComputedStyle(el).strokeDasharray,
      }));
      expect(dash).toBe('none');
      const [r = 0, g = 0, b = 0] = colour.match(/[0-9]+/g)?.map(Number) ?? [];
      expect(g).toBeGreaterThan(Math.max(r, b));
      await expect(
        arrow.locator('path[fill]:not([fill="none"])').first()
      ).toHaveCSS('fill', colour);
      return source + ' → ' + target + ' solid ' + colour;
    }
  );
}
export async function mistakeMark(a: Player, square: string | null) {
  await a.verify(
    'A red cross appears in the upper right of the wrong destination',
    async () => {
      if (!square) throw Error('Missing move destination');
      const cross = a.page.locator(
        '[data-testid$="-layer-feedback"]:visible g[data-kind="cross"]'
      );
      const badge = cross.locator('circle');
      await expect(badge).toBeVisible();
      await expect(cross.locator('path')).toBeVisible();
      const colour = await badge.evaluate((el) => getComputedStyle(el).fill);
      const [r = 0, g = 0, b = 0] = colour.match(/[0-9]+/g)?.map(Number) ?? [];
      expect(r).toBeGreaterThan(Math.max(g, b));
      const cell = a.page.locator(
        'button[data-square="' + square + '"]:visible'
      );
      await expect
        .poll(async () => {
          const [box, mark] = await Promise.all([
            cell.boundingBox(),
            badge.boundingBox(),
          ]);
          if (!box || !mark) return false;
          const x = (mark.x + mark.width / 2 - box.x) / box.width;
          const y = (mark.y + mark.height / 2 - box.y) / box.height;
          return x > 0.5 && x <= 1 && y >= 0 && y < 0.5;
        })
        .toBe(true);
      return square + ' upper right ' + colour;
    }
  );
}

async function trySquare(a: Player, cell: string) {
  const square = a.loc('multiplayer-board-square-' + cell);
  await square.scrollIntoViewIfNeeded();
  const box = await square.boundingBox();
  if (!box) throw Error('No visible square ' + cell);
  await a.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}
async function lastMove(p: Player, ply: number, san: string) {
  await withBoardMoves(p.ui, async () => {
    await p.see('multiplayer-move-' + ply, san);
    await p.absent('multiplayer-move-' + (ply + 1));
  });
}
async function unqueued(p: Player) {
  await p.attribute(
    'multiplayer-board-square-d2',
    'aria-label',
    'd2, White pawn'
  );
  await p.attribute('multiplayer-board-square-d4', 'aria-label', 'd4, empty');
  await p.verify(
    'No selection, legal destination or queued preview',
    async () => {
      await expect(
        p.page.locator(
          'button[data-square][aria-label*="Legal destination"], [data-kind="premove"], [data-kind="selected"]'
        )
      ).toHaveCount(0);
      return 'No highlighted squares';
    }
  );
}
export async function premovesOff(d: Director) {
  const { white, black } = await opening(d, undefined, disablePremoves);
  const button = (p: Player, cell: string) =>
    p.loc('multiplayer-board-square-' + cell);
  await d.step(
    ['waiting', 'Move order', white.id],
    'Play Nf3 and wait for Black',
    'The game grants Black the turn',
    async () => {
      await button(white, 'g1').press('Enter');
      await button(white, 'f3').press('Enter');
      await d.together(d.all, async (p) => {
        await lastMove(p, 3, 'Nf3');
        await p.attribute(
          'multiplayer-game',
          'data-can-move',
          String(p === black)
        );
      });
    }
  );
  await waitingSide(d, white, black);
  await d.step(
    ['reply', 'Move order', black.id],
    'Reply with Nc6',
    'White has the move and the pawn is still on d2 on both boards',
    async () => {
      await button(black, 'b8').press('Enter');
      await button(black, 'c6').press('Enter');
      await d.together(d.all, async (p) => {
        await lastMove(p, 4, 'Nc6');
        await p.attribute(
          'multiplayer-game',
          'data-can-move',
          String(p === white)
        );
        await unqueued(p);
      });
    }
  );
}

async function verifyEndpoints(a: Player, source: string, target: string) {
  const shaft = a.page.locator(
    '[data-testid$="-layer-arrows"]:visible g path[stroke]'
  );
  const ends = await shaft.evaluate((el: SVGPathElement) => {
    const matrix = el.getScreenCTM();
    if (!matrix) throw Error('Arrow geometry unavailable');
    return [0, el.getTotalLength()].map((at) => {
      const point = el.getPointAtLength(at).matrixTransform(matrix);
      return { x: point.x, y: point.y };
    });
  });
  for (const [i, cell] of [source, target].entries()) {
    const box = await a.page
      .locator('button[data-square="' + cell + '"]:visible')
      .boundingBox();
    const point = ends[i];
    if (!box || !point) throw Error('Missing geometry for ' + cell);
    expect(Math.abs(point.x - box.x - box.width / 2)).toBeLessThan(
      box.width / 2
    );
    expect(Math.abs(point.y - box.y - box.height / 2)).toBeLessThan(
      box.height / 2
    );
  }
}

async function waitingSide(d: Director, white: Player, black: Player) {
  await d.step(
    ['source', 'Move order', white.id],
    'Try selecting d2 while waiting',
    'White has no selection or move targets',
    async () => {
      await trySquare(white, 'd2');
      await unqueued(white);
      await lastMove(black, 3, 'Nf3');
    }
  );
  await d.step(
    ['destination', 'Move order', white.id],
    'Try d4 before Black replies',
    'The waiting player cannot queue the pawn and neither move list changes',
    async () => {
      await trySquare(white, 'd4');
      await d.together(d.all, async (p) => {
        await unqueued(p);
        await lastMove(p, 3, 'Nf3');
      });
    }
  );
}
