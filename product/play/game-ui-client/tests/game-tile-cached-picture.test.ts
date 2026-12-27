import { expect, test } from 'bun:test';
import { serializePaintedSvg } from '@product/game-ui-client/game-tile';

test('a cached game tile picture resolves CSS paint so resizing does not restyle live vectors', () => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 40 40');
  const square = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  square.setAttribute('width', '40');
  square.setAttribute('height', '40');
  square.setAttribute('fill', 'var(--ui-color-game-chess-canvas, #224466)');
  svg.append(square);
  document.documentElement.style.setProperty(
    '--ui-color-game-chess-canvas',
    '#224466'
  );
  document.body.append(svg);
  try {
    const markup = serializePaintedSvg(svg);
    expect(markup).toContain('<svg');
    expect(markup).not.toContain('var(');
    expect(markup.toLowerCase()).toMatch(/fill="(#|rgb)/);
  } finally {
    svg.remove();
    document.documentElement.style.removeProperty(
      '--ui-color-game-chess-canvas'
    );
  }
});
