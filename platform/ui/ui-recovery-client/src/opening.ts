// @io-wall-ok dynamic

import { applyOpeningStyles, OPENING_STYLES } from './opening-styles';
import { type FileArrives, preloadAssets, stagedAssets } from './staged-assets';
import { launchPolicy } from './state-policy';
import { fileArrives } from './wall-arriving-files';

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

const LANDING = 'data-fresh-landing-shell';
const OPENING = 'data-startup-shell';

function openingShell(document: Document): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[${OPENING}],[${LANDING}]`);
}

function clearLanding(shell: HTMLElement): void {
  if (!shell.hasAttribute(LANDING)) return;
  shell.removeAttribute(LANDING);
  shell.setAttribute(OPENING, '');
  shell.className = 'startup-shell';
  shell.replaceChildren();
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
  clearLanding(shell);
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

function preloadStages(
  document: Document,
  stages: readonly (readonly string[])[],
  arrives: FileArrives
) {
  preloadAssets(document, stages.flat(), arrives);
  return stages.map((stage) =>
    stage
      .filter((url) => !url.endsWith('.css'))
      .map((url) => ({
        url,
        evaluate: (): Promise<unknown> =>
          arrives(url).then(() => import(/* @vite-ignore */ url)),
      }))
  );
}

export function preloadOpening(
  document: Document,
  name = 'opening-stages',
  arrives: FileArrives = fileArrives
): ReturnType<typeof preloadStages> {
  const stages = stagedAssets(document, name);
  if (name !== OPENING_STYLES) return preloadStages(document, stages, arrives);
  return stages.map((stage) =>
    stage.map((url) => ({
      url,
      evaluate: () => applyOpeningStyles(document, arrives),
    }))
  );
}

export function* preloadInTurn(
  document: Document,
  name: string,
  arrives: FileArrives = fileArrives
) {
  for (const stage of stagedAssets(document, name))
    yield* preloadStages(document, [stage], arrives);
}
