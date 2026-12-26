// @io-wall-ok clock timers
import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { BunWebviewDriver } from '@platform/ui-testing-bun-webview-shared/bun-webview-driver';
import type { BunWebView } from '@platform/ui-testing-bun-webview-shared/bun-webview-host';
import { BunWebviewPopups } from '@platform/ui-testing-bun-webview-shared/bun-webview-popups';
import { embedInScript } from '@platform/ui-testing-bun-webview-shared/embed-in-script';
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
    expect(fileInput.files?.[0]?.name).toBe(fileName);
    assertBreakoutScripts(scripts);
  } finally {
    await driver.close();
    await window.happyDOM.close();
  }
});

function createEvaluatedView(
  window: Window,
  scripts: string[],
  getUrl?: () => string
): BunWebView & { readonly url?: string } {
  const base: BunWebView = {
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
  if (getUrl === undefined) return base;
  return {
    ...base,
    get url() {
      return getUrl();
    },
  };
}

function createPopupBreakoutHarness(popupTestId: string) {
  const openerWindow = new Window({
    url: 'http://127.0.0.1:33334/',
    settings: { enableJavaScriptEvaluation: true },
  });
  const popupWindow = new Window({
    url: 'http://127.0.0.1:33334/oauth/authorize',
    settings: { enableJavaScriptEvaluation: true },
  });
  const markerEl = popupWindow.document.createElement('button');
  markerEl.setAttribute('data-testid', popupTestId);
  popupWindow.document.body.appendChild(markerEl);

  const openerScripts: string[] = [];
  const popupScripts: string[] = [];
  let currentPopupUrl = 'http://127.0.0.1:33334/oauth/authorize';
  const openerView = createEvaluatedView(openerWindow, openerScripts);
  const popupView = createEvaluatedView(
    popupWindow,
    popupScripts,
    () => currentPopupUrl
  );
  const popups = new BunWebviewPopups(
    { timers: createHarnessClock().timers, logger: { warn: () => undefined } },
    openerView,
    async () => undefined,
    { createView: () => popupView }
  );
  return {
    openerWindow,
    popupWindow,
    openerScripts,
    popupScripts,
    popupView,
    popups,
    getPopupUrl: () => currentPopupUrl,
    setPopupUrl: (url: string) => {
      currentPopupUrl = url;
    },
  };
}

function assertMarkedScriptsEscaped(
  scripts: readonly string[],
  marker: string
): void {
  const matched = scripts.filter((script) => script.includes(marker));
  expect(matched.length).toBeGreaterThan(0);
  for (const script of matched) assertEscapedScript(script, marker);
}

test('popup scripts escape href, name, and selector values that would close a script element', async () => {
  const popupName = `popup${BREAKOUT}`;
  const popupHref = `http://127.0.0.1:33334/oauth/callback?next=${BREAKOUT}`;
  const popupTestId = `popup-target${BREAKOUT}`;
  const selector = `[data-testid=${JSON.stringify(popupTestId)}]`;
  const harness = createPopupBreakoutHarness(popupTestId);
  try {
    await harness.popups.sync();
    harness.openerWindow.eval(
      `window.__popupHandle = window.open(${embedInScript(harness.getPopupUrl())}, ${embedInScript(popupName)});`
    );
    await harness.popups.sync();
    harness.setPopupUrl(popupHref);
    await harness.popups.sync();

    expect(await harness.popups.showing(selector)).toBe(harness.popupView);
    expect(harness.popupWindow.name).toBe(popupName);
    expect(
      harness.openerWindow.eval('window.__popupHandle.location.href')
    ).toBe(popupHref);

    assertMarkedScriptsEscaped(harness.openerScripts, 'e.href =');
    assertMarkedScriptsEscaped(harness.popupScripts, 'window.name =');
    assertMarkedScriptsEscaped(harness.popupScripts, 'document.querySelector(');
  } finally {
    await harness.popups.closeAll();
    await harness.openerWindow.happyDOM.close();
    await harness.popupWindow.happyDOM.close();
  }
});
