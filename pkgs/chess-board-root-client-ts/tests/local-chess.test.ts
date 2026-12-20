import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

test('local chess offers recovery until the board and controls are ready', async () => {
  const html = readFileSync(
    new URL('../src/local-chess.html', import.meta.url),
    'utf8'
  );
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const main = parsed.querySelector('main');
  if (!main) throw new Error('Missing local chess page');
  document.body.append(main);
  try {
    const retry = main.querySelector('a[href="/local-chess"]');
    expect(retry).not.toBeNull();
    expect(retry?.closest('[hidden]')).toBeNull();
    expect(
      main.querySelector('a[href="/play"]')?.closest('[hidden]')
    ).toBeNull();
    for (const button of main.querySelectorAll('button'))
      expect(button.closest('[hidden]')).not.toBeNull();

    await import('../src/local-chess');
    expect(retry?.closest('[hidden]')).not.toBeNull();
    expect(main.querySelectorAll('#board button')).toHaveLength(64);
    expect(main.querySelector('#board')?.closest('[hidden]')).toBeNull();
    expect(main.querySelector('#turn')?.textContent).toBe('White to move');
  } finally {
    main.remove();
  }
});
