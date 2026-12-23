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
  expect(embedded.includes('>')).toBe(false);
  expect(embedded.includes('/')).toBe(false);
  expect(embedded.includes('</script>')).toBe(false);
  expect(embedded.includes('\u2028')).toBe(false);
  expect(embedded.includes('\u2029')).toBe(false);
  expect(JSON.parse(embedded)).toEqual(payload);
  expect(() => embedInScript(undefined)).toThrow(TypeError);
});

const SCRIPT_MARKERS = [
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
] as const;

function createBreakoutHarness(ids: {
  readonly testId: string;
  readonly fileTestId: string;
}) {
  const window = new Window({ settings: { enableJavaScriptEvaluation: true } });
  const input = window.document.createElement('input');
  input.setAttribute('data-testid', ids.testId);
  input.setAttribute('data-keep', 'kept');
  input.setAttribute('type', 'text');
  const fileInput = window.document.createElement('input');
  fileInput.setAttribute('data-testid', ids.fileTestId);
  fileInput.setAttribute('type', 'file');
  window.document.body.appendChild(input);
  window.document.body.appendChild(fileInput);
  const scripts: string[] = [];
  const view: BunWebView = {
    navigate: () => Promise.resolve(undefined),
    click: () => Promise.resolve(undefined),
    press: () => Promise.resolve(undefined),
    evaluate: (script) => {
      scripts.push(script);
      return Promise.resolve<unknown>(window.eval(script));
    },
    screenshot: () =>
      new Promise((resolve) => {
        resolve(new Uint8Array());
      }),
    close: () => undefined,
  };
  const driver = new BunWebviewDriver({
    view,
    timers: createHarnessClock().timers,
  });
  return { driver, fileInput, scripts, window };
}

function assertEscapedScript(script: string, marker: string): void {
  expect(script.includes(BREAKOUT)).toBe(false);
  expect(script.includes('</script>')).toBe(false);
  expect(script.includes('</')).toBe(false);
  expect(script.includes('\u2028')).toBe(false);
  expect(script.includes('\u2029')).toBe(false);
  if (marker !== 'pointerdown') {
    expect(script.includes('\\u003c')).toBe(true);
    expect(script.includes('\\u003e')).toBe(true);
    expect(script.includes('\\u002f')).toBe(true);
    expect(script.includes('\\u2028')).toBe(true);
    expect(script.includes('\\u2029')).toBe(true);
  }
}

function assertBreakoutScripts(scripts: readonly string[]): void {
  for (const marker of SCRIPT_MARKERS) {
    const matched = scripts.filter((script) => script.includes(marker));
    expect(matched.length).toBeGreaterThan(0);
    for (const script of matched) {
      assertEscapedScript(script, marker);
    }
  }
}

test('driver scripts escape values that would close a script element', async () => {
  const testId = `tile${BREAKOUT}`;
  const attributeName = `data-${BREAKOUT}`;
  const typed = `hello${BREAKOUT}`;
  const fileName = `shot${BREAKOUT}.png`;
  const fileTestId = `file${BREAKOUT}`;
  const { driver, fileInput, scripts, window } = createBreakoutHarness({
    testId,
    fileTestId,
  });
  try {
    const node = driver.get(testId);
    expect(await node.attribute('data-keep')).toBe('kept');
    expect(await node.attribute(attributeName)).toBeNull();
    expect(
      scripts.some((script) =>
        script.includes(`getAttribute(${embedInScript(attributeName)})`)
      )
    ).toBe(true);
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
    await driver.get(fileTestId).selectFile({
      name: fileName,
      bytes: [9, 8, 7],
    });
    expect(fileInput.files[0]?.name).toBe(fileName);
    assertBreakoutScripts(scripts);
  } finally {
    await driver.close();
    await window.happyDOM.close();
  }
});
