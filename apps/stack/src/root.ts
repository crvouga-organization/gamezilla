// @io-wall-ok timers build

import {
  describeLayoutShift,
  LAYOUT_STABILITY_GLOBAL,
  LayoutStabilityError,
} from '@platform/layout-stability-shared/layout-stability';
import { installLayoutStabilityMonitor } from '@platform/layout-stability-shared/layout-stability-monitor';
import { preloadOpening } from '@platform/ui-recovery-client/opening';
import { installOffer } from '@product/app-root-client/wall-install-offer';
import type { FreshLandingClick } from './boot';
import { handleBootImportFailure } from './boot-import-recovery';
import { armIdleBoot, armOpeningDownload } from './fresh-landing-idle-boot';
import './page-press';

if (import.meta.env.PROD && import.meta.env.MODE !== 'mobile')
  installOffer.listen(window);

const layoutStability = installLayoutStabilityMonitor(
  window,
  LAYOUT_STABILITY_GLOBAL
);
if (import.meta.env.DEV)
  layoutStability.subscribe((shift) =>
    reportError(new LayoutStabilityError([describeLayoutShift(shift)]))
  );

function readEarlyClicks(): FreshLandingClick[] {
  const raw: unknown = Reflect.get(window, '__freshLandingClicks');
  if (!Array.isArray(raw)) return [];
  const clicks: FreshLandingClick[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const t = Reflect.get(item, 't');
    const r = Reflect.get(item, 'r');
    const l = Reflect.get(item, 'l');
    clicks.push({
      t: typeof t === 'string' ? t : null,
      r: typeof r === 'string' ? r : null,
      l: typeof l === 'string' ? l : '',
    });
  }
  return clicks;
}

function captureClickTarget(event: Event): FreshLandingClick | null {
  const target = event.target;
  if (!(target instanceof Element)) return null;
  const el = target.closest(
    'button,a,[role="button"],[role="tab"],[role="menuitem"]'
  );
  if (el === null) return null;
  return {
    t: el.getAttribute('data-testid'),
    r: el.getAttribute('role'),
    l: (el.textContent ?? '').trim(),
  };
}

function downloadApp(): void {
  for (const sheet of preloadOpening(document, 'opening-styles').flat())
    void sheet.evaluate().catch(() => undefined);
  preloadOpening(document);
  preloadOpening(document, 'staged:landing');
}

function startWithFreshLanding(shell: HTMLElement): void {
  let pendingClick: FreshLandingClick | null = readEarlyClicks().at(-1) ?? null;
  let started = false;
  let idle: { readonly cancel: () => void } | undefined;
  const listeners = new AbortController();
  let download: (() => void) | undefined;

  const launch = (): void => {
    if (started) return;
    started = true;
    idle?.cancel();
    listeners.abort();
    void import('./boot')
      .then((mod) => mod.bootProductApp(() => pendingClick))
      .catch(handleBootImportFailure);
    download?.();
  };

  const onClick = (event: Event): void => {
    const captured = captureClickTarget(event);
    if (captured !== null) pendingClick = captured;
    launch();
  };

  const passive = { capture: true, passive: true, signal: listeners.signal };
  shell.addEventListener('click', onClick, true);
  window.addEventListener('pointerdown', launch, passive);
  window.addEventListener('keydown', launch, passive);
  window.addEventListener('popstate', launch, passive);
  window.addEventListener('resize', launch, passive);

  const whenLoaded = (run: () => void): void =>
    window.addEventListener('load', run, {
      once: true,
      signal: listeners.signal,
    });
  const loaded = document.readyState === 'complete';
  download = armOpeningDownload({
    loaded,
    whenLoaded,
    landingShown: () => document.fonts.ready,
    download: downloadApp,
  });
  if (pendingClick !== null) {
    launch();
    return;
  }

  idle = armIdleBoot({
    loaded,
    whenLoaded,
    setTimer: (run, ms) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
    started: () => started,
    launch,
  });
}

const freshShell = document.querySelector<HTMLElement>(
  '[data-fresh-landing-shell]'
);
if (freshShell !== null) {
  startWithFreshLanding(freshShell);
} else {
  void import('./boot')
    .then((mod) => mod.bootProductApp())
    .catch(handleBootImportFailure);
}
