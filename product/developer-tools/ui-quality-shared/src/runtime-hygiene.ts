import type { RuntimeSignals, Violation } from './types';

const PLACEHOLDER_PATTERNS: readonly {
  readonly label: string;
  readonly regex: RegExp;
  readonly skipInCode?: boolean;
}[] = [
  { label: 'Unconfigured brand', regex: /\bUnnamed\s+App\b/i },
  { label: 'Lorem ipsum', regex: /\bLorem ipsum\b/i },
  { label: '[object Object]', regex: /\[object Object\]/ },
  {
    label: 'undefined',
    regex: /(?:^|[\s:(\[,])undefined(?:$|[\s.,)\]])/,
    skipInCode: true,
  },
  {
    label: 'NaN',
    regex: /(?:^|[\s:(\[,])NaN(?:$|[\s.,)\]])/,
    skipInCode: true,
  },
];

const IGNORED_CONSOLE_PATTERNS: readonly RegExp[] = [
  /Failed to load resource: net::ERR_FAILED/,
];

function isIgnoredConsoleError(message: string): boolean {
  return IGNORED_CONSOLE_PATTERNS.some((pattern) => pattern.test(message));
}

function collectPlaceholderViolations(
  chunks: RuntimeSignals['visibleTextChunks']
): Violation[] {
  const violations: Violation[] = [];
  const seen = new Set<string>();
  for (const chunk of chunks) {
    for (const spec of PLACEHOLDER_PATTERNS) {
      if (spec.skipInCode && chunk.isCode) continue;
      if (!spec.regex.test(chunk.text)) continue;
      const key = `${spec.label}:${chunk.target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      violations.push({
        category: 'runtime',
        rule: 'placeholder-text-leak',
        target: chunk.target,
        detail: `leaked placeholder "${spec.label}" in visible text "${chunk.text.slice(0, 60)}"`,
      });
    }
  }
  return violations;
}

function collectConsoleViolations(signals: RuntimeSignals): Violation[] {
  const violations: Violation[] = [];
  for (const err of signals.pageErrors) {
    violations.push({
      category: 'runtime',
      rule: 'runtime-page-error',
      target: 'page',
      detail: err.slice(0, 180),
    });
  }
  for (const err of signals.consoleErrors) {
    if (isIgnoredConsoleError(err)) continue;
    violations.push({
      category: 'runtime',
      rule: 'runtime-console-error',
      target: 'console',
      detail: err.slice(0, 180),
    });
  }
  for (const warning of signals.consoleWarnings) {
    violations.push({
      category: 'runtime',
      rule: 'runtime-console-warning',
      target: 'console',
      detail: warning.slice(0, 180),
    });
  }
  return violations;
}

export function evaluateRuntimeHygiene(signals: RuntimeSignals): Violation[] {
  const violations = collectConsoleViolations(signals);
  for (const req of signals.failedRequests) {
    violations.push({
      category: 'runtime',
      rule: 'failed-asset-load',
      target: req.resourceType || 'request',
      detail: `HTTP ${String(req.status)} loading ${req.url.slice(0, 140)}`,
    });
  }
  for (const img of signals.brokenImages) {
    violations.push({
      category: 'runtime',
      rule: 'broken-image',
      target: img.target,
      detail: `image has naturalWidth=0 (${img.src.slice(0, 120) || 'no src'})`,
      rect: img.rect,
    });
  }
  for (const svg of signals.brokenSvgs) {
    violations.push({
      category: 'runtime',
      rule: 'broken-svg',
      target: svg.target,
      detail: svg.reason,
      rect: svg.rect,
    });
  }
  for (const font of signals.unloadedFonts) {
    violations.push({
      category: 'runtime',
      rule: 'unloaded-font',
      target: font,
      detail: `web font "${font}" failed to load`,
    });
  }
  violations.push(...collectPlaceholderViolations(signals.visibleTextChunks));
  return violations;
}
