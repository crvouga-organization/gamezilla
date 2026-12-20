// @io-wall-ok timers build

import {
  describeLayoutShift,
  LAYOUT_STABILITY_GLOBAL,
  LayoutStabilityError,
} from '@pkgs/layout-stability-shared-ts/layout-stability';
import { installLayoutStabilityMonitor } from '@pkgs/layout-stability-shared-ts/layout-stability-monitor';
import type { FreshLandingClick } from './boot';
import { handleBootImportFailure } from './boot-import-recovery';
import { armIdleBoot } from './fresh-landing-idle-boot';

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

function startWithFreshLanding(shell: HTMLElement): void {
  let pendingClick: FreshLandingClick | null = readEarlyClicks().at(-1) ?? null;
  let started = false;
  let idle: { readonly cancel: () => void } | undefined;
  const listeners = new AbortController();

  const launch = (): void => {
    if (started) return;
    started = true;
    idle?.cancel();
    listeners.abort();
    void import('./boot')
      .then((mod) => mod.bootProductApp(() => pendingClick))
      .catch(handleBootImportFailure);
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

  if (pendingClick !== null) {
    launch();
    return;
  }

  idle = armIdleBoot({
    loaded: document.readyState === 'complete',
    whenLoaded: (arm) =>
      window.addEventListener('load', arm, {
        once: true,
        signal: listeners.signal,
      }),
    setTimer: (run, ms) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
    started: () => started,
    launch,
  });
}

function startOnline(): void {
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
}

const choice = document.querySelector('[data-play-choice]');
const online = choice?.querySelector<HTMLButtonElement>('[data-online-choice]');
if (choice && online) {
  online.addEventListener(
    'click',
    () => {
      choice.remove();
      document.dispatchEvent(new Event('online-play'));
      startOnline();
    },
    { once: true }
  );
  online.disabled = false;
}
