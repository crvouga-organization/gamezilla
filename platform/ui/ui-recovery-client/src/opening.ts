// @io-wall-ok dynamic

import { applyOpeningStyles, OPENING_STYLES } from './opening-styles';
import { preloadAssets, stagedAssets } from './staged-assets';
import { launchPolicy } from './state-policy';

function element<K extends keyof HTMLElementTagNameMap>(
  document: Document,
  tag: K,
  className: string,
  text: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function startupErrorDetail(error: unknown): string {
  return error instanceof Error
    ? error.message
    : String(error ?? 'Unknown startup error');
}

function startupFailureParts(args: Failure): HTMLElement[] {
  const { document, development } = args;
  const mark = element(document, 'span', 'startup-shell-mark', '!');
  mark.setAttribute('aria-hidden', 'true');
  const title = element(
    document,
    'strong',
    '',
    development
      ? `${args.product} could not start`
      : `${args.product} couldn’t open`
  );
  const guidance = element(
    document,
    'span',
    'startup-shell-guidance',
    development
      ? 'Vite may still be preparing the page.'
      : 'Something stopped the app from loading. Check your connection, then reload. Anything already saved on this device is kept.'
  );
  const parts: HTMLElement[] = [mark, title, guidance];
  if (development) {
    parts.push(
      element(
        document,
        'code',
        'startup-shell-detail',
        startupErrorDetail(args.error)
      )
    );
  }
  parts.push(
    element(
      document,
      'code',
      'startup-shell-detail',
      `Reference: ${args.reference}`
    )
  );
  return parts;
}

function startupReloadButton(
  document: Document,
  reload: () => void
): HTMLButtonElement {
  const button = element(document, 'button', 'startup-shell-reload', 'Reload');
  button.type = 'button';
  button.addEventListener('click', reload);
  return button;
}

type Failure = {
  readonly state: 'failed';
  readonly document: Document;
  readonly product: string;
  readonly reload: () => void;
  readonly development: boolean;
  readonly reference: string;
  readonly error?: unknown;
};

type Delay = {
  readonly state: 'delayed';
  readonly document: Document;
  readonly product: string;
  readonly reload: () => void;
};

function openingShell(document: Document): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-startup-shell]');
}

export function launchState(
  document: Document
): 'ready' | 'failed' | 'opening' {
  const shell = openingShell(document);
  if (shell === null) return 'ready';
  return shell.classList.contains('startup-shell-failed')
    ? 'failed'
    : 'opening';
}

function offerReload(shell: HTMLElement, args: Delay): void {
  if (
    shell.classList.contains('startup-shell-failed') ||
    shell.classList.contains('startup-shell-slow')
  )
    return;
  shell.append(
    element(
      args.document,
      'span',
      'startup-shell-guidance',
      'Taking longer than usual. Check your connection, or reload to try again. Anything already saved on this device is kept.'
    ),
    startupReloadButton(args.document, args.reload)
  );
}

export function reportLaunch(args: Failure | Delay): void {
  const shell = openingShell(args.document);
  if (shell === null) return;
  const plan = launchPolicy(args.state, args.product);
  if (
    args.state === 'delayed' &&
    shell.classList.contains('startup-shell-failed')
  )
    return;
  shell.setAttribute('role', plan.role);
  shell.setAttribute('aria-label', plan.name);
  if (args.state === 'delayed') offerReload(shell, args);
  shell.classList.add(plan.className);
  if (args.state === 'delayed') return;
  shell.classList.remove('startup-shell-slow');
  shell.replaceChildren(
    ...startupFailureParts(args),
    startupReloadButton(args.document, args.reload)
  );
}

export function createReportHost(document: Document): HTMLElement {
  const host = document.createElement('aside');
  host.setAttribute('data-component', 'BugReportHost');
  host.setAttribute('data-feedback-root', '');
  document.body.append(host);

  return host;
}

function preloadStages(document: Document, urls: string[][]) {
  preloadAssets(document, urls.flat());
  return urls.map((stage) =>
    stage
      .filter((url) => !url.endsWith('.css'))
      .map((url) => ({
        url,
        evaluate: (): Promise<unknown> => import(/* @vite-ignore */ url),
      }))
  );
}

type OpeningStages = ReturnType<typeof preloadStages>;

function openingStyles(document: Document): OpeningStages {
  return stagedAssets(document, OPENING_STYLES).map((stage) =>
    stage.map((url) => ({
      url,
      evaluate: () => applyOpeningStyles(document),
    }))
  );
}

function* preloadOneStageAtATime(document: Document, groups: string[][]) {
  for (const group of groups) yield* preloadStages(document, [group]);
}

export function preloadOpening(
  document: Document,
  name?: string
): OpeningStages;
export function preloadOpening(
  document: Document,
  name: string,
  priority: 'idle'
): Iterable<OpeningStages[number]>;
export function preloadOpening(
  document: Document,
  name = 'opening-stages',
  priority?: 'idle'
) {
  if (name === OPENING_STYLES) return openingStyles(document);
  const groups = stagedAssets(document, name);
  return priority === 'idle'
    ? preloadOneStageAtATime(document, groups)
    : preloadStages(document, groups);
}
