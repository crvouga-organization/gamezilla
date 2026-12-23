export type EnforcementPoint = {
  readonly file: string;
  readonly holds: readonly string[];
  readonly why: string;
};

export const LAYOUT_ENFORCEMENT: readonly EnforcementPoint[] = [
  {
    file: 'platform/ui-harness/storybook/browser-test.ts',
    holds: [
      'trackBrowserLayout(browser)',
      "{ scope: 'worker', auto: true }",
      '{ auto: true },\n  ],\n});',
      'await requireStableLayout(tracker, info);',
      'if (problems.length === 0) return;',
      'throw new LayoutStabilityError(problems);',
    ],
    why: 'every browser check measures layout and fails on any shift',
  },
  {
    file: 'platform/ui-harness/storybook/layout-stability-tracker.ts',
    holds: [
      'context.addInitScript({ content: layoutStabilityScript() })',
      'LAYOUT_STABILITY_BINDING',
      'has no layout stability instrumentation',
      'await connectPlayInput(context);',
      'await readScriptlessFrame(frame)',
    ],
    why: 'the monitor starts before any page script and a page without it fails',
  },
  {
    file: 'platform/ui-harness/storybook/playwright.config.ts',
    holds: ["'./layout-stability-reporter.ts'", 'layout-stability.checks.ts'],
    why: 'a check that passes without measuring fails the run, and the negative controls run',
  },
  {
    file: 'platform/ui-harness/storybook/main.ts',
    holds: ['realPlayInput,', "name: 'real-play-input'"],
    why: 'stories press and type with real browser input, so Chrome alone decides what followed input',
  },
  {
    file: 'platform/ui-harness/package.json',
    holds: [
      "playwright test -c storybook/playwright.config.ts --grep 'storybook integration|",
    ],
    why: 'the negative controls run on every pull request',
  },
  {
    file: 'platform/ui-testing-bun-webview-server/src/chrome-layout-watch.ts',
    holds: [
      'Page.addScriptToEvaluateOnNewDocument',
      'source: layoutStabilityScript()',
      'if (problems.length > 0) throw new LayoutStabilityError(problems);',
    ],
    why: 'the running app is measured from its first script',
  },
  {
    file: 'apps/product/src/live-browser-tab.ts',
    holds: [
      'const layout = await watchViewLayout(',
      'return watchChromeLayout(',
      '\n    layout,\n',
    ],
    why: 'every live browser tab is measured',
  },
  {
    file: 'platform/ui-testing-bun-webview-server/src/chrome-frame-monitor.ts',
    holds: [
      'export const FROZEN_FRAME_MS = 100;',
      "['long-animation-frame', 'longtask']",
      '.observe({ type, buffered: true })',
    ],
    why: 'every frame of a tenth of a second or more is seen, from the first script on',
  },
  {
    file: 'platform/ui-testing-bun-webview-server/src/chrome-frame-watch.ts',
    holds: [
      'Page.addScriptToEvaluateOnNewDocument',
      'if (frame.durationMs < FROZEN_FRAME_MS) return;',
      'return frame.endedBeforeFirstPaint && frame.blockingMs === 0;',
      'throw new MainThreadFreezeError(problems);',
    ],
    why: 'any frame that blocks the main thread for a tenth of a second fails the browser test',
  },
  {
    file: 'platform/ui-testing-bun-webview-server/src/browser-process-server.ts',
    holds: [
      'throwFrameProblems(device.frames);',
      'if (continuesTheTest(call)) throwWatchedProblems(current);',
    ],
    why: 'a freeze fails the next step and the close of every browser test',
  },
  {
    file: 'platform/ui-testing-bun-webview-server/src/native-browser-boot.ts',
    holds: ['await openFrames(view, serializedOpener, options.initialUrl)'],
    why: 'every spec browser watches main-thread frames',
  },
  {
    file: 'apps/product/src/live-browser-tab.ts',
    holds: ['const frames = await watchViewFrames(', '\n    frames,\n'],
    why: 'every live journey browser tab watches main-thread frames',
  },
  {
    file: 'product/app-client/src/perf-assertions.ts',
    holds: ['frozenFrame: 100,'],
    why: 'development builds crash on a frame that blocks the main thread for a tenth of a second',
  },
  {
    file: 'product/app-client/src/long-frame-assertion.ts',
    holds: ["'long-animation-frame'"],
    why: 'development builds crash on a frame that blocks the main thread for a tenth of a second',
  },
  {
    file: 'apps/product/src/root.ts',
    holds: ['installLayoutStabilityMonitor(\n  window,'],
    why: 'the app is measured before it starts',
  },
  {
    file: 'apps/product/scripts/lighthouse-audit.ts',
    holds: [
      '...layoutShiftFailures(audited)',
      'lighthouse@13.7.0',
      'of auditRuns()',
      'await routeShiftFailures(site.url, await liveScreenPaths())',
      '      ...shifted,',
    ],
    why: 'Lighthouse fails on any raw layout shift in any run',
  },
  {
    file: 'apps/product/scripts/lighthouse-layout-shift.ts',
    holds: ['return shift === 0\n', 'did not measure', 'was never audited'],
    why: 'Lighthouse fails on any raw layout shift in any run',
  },
  {
    file: 'apps/product/scripts/lighthouse-route-shift.ts',
    holds: [
      'await openBrowserTab(',
      'await tab.layout.settle();',
      'await visitShifts(origin, visit)',
      "return ['no app route was visited'];",
    ],
    why: 'every route of the built app loads without a layout shift',
  },
  {
    file: 'apps/product/package.json',
    holds: ['"lighthouse": "bun run scripts/lighthouse-audit.ts"'],
    why: 'the Lighthouse task runs the audit',
  },
  {
    file: 'product/app-harness/src/launch-actor.ts',
    holds: [
      'failures.find(isLayoutStabilityError)',
      'if (shifted !== undefined) throw shifted;',
      'failures.find(isMainThreadFreezeError)',
    ],
    why: 'a live spec fails when a page it opened shifted',
  },
  {
    file: 'product/app-client/src/start-browser-observability.ts',
    holds: ['reportLayoutStability({', 'installLayoutStabilityMonitor(window'],
    why: 'production reports layout shifts',
  },
  {
    file: 'product/tools-harness/scripts/lint-package.ts',
    holds: ['layoutStabilityOk(pkg, [...sources, ...stylesheets])'],
    why: 'every package lint checks layout stability',
  },
  {
    file: 'product/tools-harness/scripts/lint-package-source-rules.ts',
    holds: [
      '...layoutStabilityViolations(files)',
      '...layoutGeometryViolations(files)',
      '...layoutEnforcementViolations(',
    ],
    why: 'every package lint checks layout stability',
  },
  {
    file: 'product/tools-harness/scripts/verify-profile.ts',
    holds: ["'@apps/product#lighthouse'"],
    why: 'the nightly performance suite audits layout shift',
  },
];

export function layoutEnforcementViolations(
  pkg: string,
  read: (path: string) => string | undefined
): readonly string[] {
  return LAYOUT_ENFORCEMENT.filter(({ file }) =>
    file.startsWith(`${pkg}/`)
  ).flatMap(({ file, holds, why }) => {
    const text = read(file);
    if (text === undefined) return [`${file}: is missing — ${why}`];
    return holds
      .filter((held) => !text.includes(held))
      .map((held) => `${file}: must keep \`${held.trim()}\` — ${why}`);
  });
}
