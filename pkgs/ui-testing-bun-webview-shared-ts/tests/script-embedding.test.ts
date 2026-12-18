// @io-wall-ok clock timers
import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { BunWebviewDriver } from '@pkgs/ui-testing-bun-webview-shared-ts/bun-webview-driver';
import type { BunWebView } from '@pkgs/ui-testing-bun-webview-shared-ts/bun-webview-host';
import { embedInScript } from '@pkgs/ui-testing-bun-webview-shared-ts/embed-in-script';
import { Window } from 'happy-dom';

const BREAKOUT = '</script>\u2028\u2029>';

test('embedInScript keeps script breakout characters out of the literal', () => {
  const payload = {
    name: `a${BREAKOUT}"\\\n`,
    n: 1,
    ok: false,
    items: [null, 'x/y'],
  };
  const embedded = embedInScript(payload);
  expect(embedded.includes('<')).toBe(false);
  expect(embedded.includes('</script>')).toBe(false);
  expect(embedded.includes('\u2028')).toBe(false);
  expect(embedded.includes('\u2029')).toBe(false);
  expect(JSON.parse(embedded)).toEqual(payload);
  expect(() => embedInScript(undefined)).toThrow(TypeError);
});

test('driver scripts escape values that would close a script element', async () => {
  // regression: bun-webview-script-breakout
  const testId = `tile${BREAKOUT}`;
  const attributeName = `data-${BREAKOUT}`;
  const typed = `hello${BREAKOUT}`;
  const fileName = `shot${BREAKOUT}.png`;
  const window = new Window({ settings: { enableJavaScriptEvaluation: true } });
  const input = window.document.createElement('input');
  input.setAttribute('data-testid', testId);
  input.setAttribute(attributeName, 'kept');
  input.setAttribute('type', 'text');
  const fileInput = window.document.createElement('input');
  fileInput.setAttribute('data-testid', `file${BREAKOUT}`);
  fileInput.setAttribute('type', 'file');
  window.document.body.appendChild(input);
  window.document.body.appendChild(fileInput);
  const scripts: string[] = [];
  const view: BunWebView = {
    navigate: async () => undefined,
    click: async () => undefined,
    press: async () => undefined,
    evaluate: async (script) => {
      scripts.push(script);
      return window.eval(script);
    },
    screenshot: async () => new Uint8Array(),
    close: () => undefined,
  };
  const driver = new BunWebviewDriver({
    view,
    timers: createHarnessClock().timers,
  });
  try {
    const node = driver.get(testId);
    expect(await node.attribute(attributeName)).toBe('kept');
    expect(await node.text()).toBe('');
    await node.input(typed);
    expect(await node.text()).toBe(typed);
    await node.clear();
    expect(await node.text()).toBe('');
    await node.scroll('down', 25);
    const box = await node.layout();
    if (box === null) throw new Error('missing layout');
    expect(Number.isFinite(box.x)).toBe(true);
    expect(Number.isFinite(box.y)).toBe(true);
    expect(Number.isFinite(box.width)).toBe(true);
    expect(Number.isFinite(box.height)).toBe(true);
    await node.drag({ xRatio: 0, yRatio: 0 }, { xRatio: 1, yRatio: 1 });
    await node.wait('enabled');
    await driver.get(`file${BREAKOUT}`).selectFile({
      name: fileName,
      bytes: [9, 8, 7],
    });
    expect(fileInput.files?.[0]?.name).toBe(fileName);
    const markers = [
      'el?.getAttribute(',
      'visibleText',
      "el.type === 'range'",
      "el.value = ''",
      'scrollBy',
      'x: r.x',
      'DataTransfer',
      "inline: 'center'",
      'pointerdown',
      'controlIsEnabled',
    ];
    for (const marker of markers) {
      const matched = scripts.filter((script) => script.includes(marker));
      expect(matched.length).toBeGreaterThan(0);
      for (const script of matched) {
        expect(script.includes(BREAKOUT)).toBe(false);
        expect(script.includes('</script>')).toBe(false);
        expect(script.includes('<')).toBe(false);
        expect(script.includes('\u2028')).toBe(false);
        expect(script.includes('\u2029')).toBe(false);
        if (marker !== 'pointerdown') {
          expect(script.includes('\\u003c')).toBe(true);
          expect(script.includes('\\u2028')).toBe(true);
        }
      }
    }
  } finally {
    await driver.close();
    await window.happyDOM.close();
  }
});
