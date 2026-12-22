import type {
  UxControl,
  UxState,
  UxStructure,
  UxText,
} from '@pkgs/ui-quality-shared-ts/ux-structure';

const BOARD =
  '[data-game-board-stage], [data-component="ChessBoard"], [data-board-theme], canvas, [role="grid"], [data-component="PuzzleBoard"]';
/** What may reach the side of a phone: a playing surface or a scrolling strip. */
const BLEEDS =
  '[data-component$="Board"], [data-component="CardTable"], [data-board-theme], [data-paddle], canvas, [role="grid"], [role="tablist"], [data-component="GameMoveList"], [data-component="MoveStrip"]';
const REPEATED =
  'li, tr, [role="listitem"], [role="row"], [role="option"], [role="menuitem"], [role="tab"], [role="radio"], [data-component="MenuRow"], [data-component="VirtualListContent"], [data-component$="Row"], nav';
const CARD = '[data-component="Card"]';
const HIDDEN =
  '[aria-hidden="true"], [inert], [data-component="VisuallyHidden"], [role="tooltip"]';
const CONTROLS =
  'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="switch"], [role="checkbox"]';
const COLUMN_EDGES =
  '[data-component="ScreenColumn"] > * > *, [data-component="ScreenColumn"] section, [data-component="ScreenColumn"] h2, [data-component="ScreenColumn"] h3';
const CHOSEN =
  '[aria-pressed="true"], [aria-selected="true"], [aria-checked="true"]';
const MAX_TEXTS = 400;
const MAX_TEXT_NODES = 100_000;

function squash(text: string | null): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

/** Kept for assistive technology in a one-pixel box until it takes focus. */
function clipped(el: Element): boolean {
  for (let node = el.parentElement; node; node = node.parentElement) {
    if (node.clientWidth > 2 || node.clientHeight > 2) continue;
    if (getComputedStyle(node).overflow === 'hidden') return true;
  }
  return false;
}

function shown(el: Element): boolean {
  if (el.closest(HIDDEN) || clipped(el)) return false;
  if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
    return false;
  const box = el.getBoundingClientRect();
  return box.width > 2 && box.height > 2;
}

function announced(el: Element): boolean {
  return (
    !el.closest('[aria-hidden="true"], [inert]') &&
    el.checkVisibility({ visibilityProperty: true })
  );
}

function rectOf(el: Element) {
  const box = el.getBoundingClientRect();
  return { x: box.x, y: box.y, width: box.width, height: box.height };
}

function nameOf(el: Element): string {
  return (el.getAttribute('aria-label') ?? squash(el.textContent)).slice(0, 60);
}

function describe(el: Element): string {
  const name = nameOf(el);
  const kind = el.getAttribute('data-component') ?? el.localName;
  return name ? `${kind} "${name.slice(0, 28)}"` : kind;
}

function cut(el: Element): boolean {
  return [el, ...el.querySelectorAll('*')].some((node) => {
    if (!squash(node.textContent) || node.closest(HIDDEN)) return false;
    const style = getComputedStyle(node);
    const ellipsis =
      style.textOverflow === 'ellipsis' &&
      node.scrollWidth > node.clientWidth + 1;
    const clamp =
      style.webkitLineClamp !== 'none' &&
      node.scrollHeight > node.clientHeight + 2;
    return node.clientWidth > 0 && (ellipsis || clamp);
  });
}

function hitArea(el: Element) {
  const label = el.closest('label');
  if (label) return rectOf(label);
  const box = rectOf(el);
  for (const side of ['::before', '::after']) {
    const pseudo = getComputedStyle(el, side);
    if (pseudo.content === 'none' || pseudo.position !== 'absolute') continue;
    box.width = Math.max(box.width, parseFloat(pseudo.width) || 0);
    box.height = Math.max(box.height, parseFloat(pseudo.height) || 0);
  }
  return box;
}

function controlOf(el: Element): UxControl {
  const repeated = el.closest(REPEATED) !== null;
  return {
    target: describe(el),
    name: nameOf(el),
    rect: hitArea(el),
    primary:
      el.getAttribute('data-intent') === 'primary' &&
      el.getAttribute('data-variant') === 'solid' &&
      !el.matches(CHOSEN),
    destructive: el.getAttribute('data-intent') === 'danger',
    disabled: el.matches(':disabled, [aria-disabled="true"]'),
    explained:
      el.closest('[aria-describedby]') !== null ||
      el.getAttribute('aria-busy') === 'true',
    repeated,
    board: el.closest(BOARD) !== null,
    bleeds: el.closest(BLEEDS) !== null,
    chrome: el.closest('header, [role="banner"]') !== null,
    truncated:
      !repeated && el.matches('button, a[href], [role="button"]') && cut(el),
    iconOnly: squash(el.textContent) === '',
    inline: getComputedStyle(el).display === 'inline',
  };
}

function textOf(node: Node): UxText | null {
  const parent = node.parentElement;
  const text = squash(node.nodeValue);
  if (!parent || text.length < 2 || !shown(parent)) return null;
  if (parent.closest(`${BOARD}, svg, style, script, pre, code`)) return null;
  const style = getComputedStyle(parent);
  const range = document.createRange();
  range.selectNodeContents(node);
  const lines = new Set(
    [...range.getClientRects()].map((box) => Math.round(box.top))
  ).size;
  return {
    target: describe(parent),
    text: text.slice(0, 80),
    rect: rectOf(parent),
    fontSize: Math.round(parseFloat(style.fontSize) * 10) / 10,
    weight: Number(style.fontWeight),
    charactersPerLine: lines > 0 ? text.length / lines : 0,
    lines,
  };
}

function textsIn(root: Element): UxText[] {
  const out: UxText[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let at = 0; at < MAX_TEXT_NODES && out.length < MAX_TEXTS; at++) {
    if (!walker.nextNode()) break;
    const text = textOf(walker.currentNode);
    if (text) out.push(text);
  }
  return out;
}

function edgesOf(columns: readonly Element[]): UxStructure['edges'] {
  const edges = new Map<number, string>();
  for (const el of columns) {
    if (el.closest(BOARD) || getComputedStyle(el).display === 'inline')
      continue;
    const left = Math.round(el.getBoundingClientRect().left * 2) / 2;
    if (!edges.has(left)) edges.set(left, describe(el));
  }
  return [...edges].map(([left, target]) => ({ left, target }));
}

export function collectUxStructure(
  viewport: UxStructure['viewport']
): UxStructure {
  const modal = [
    ...document.querySelectorAll('[aria-modal="true"], dialog[open]'),
  ]
    .filter(shown)
    .at(-1);
  const root =
    modal ?? document.getElementById('storybook-root') ?? document.body;
  const all = (selector: string) =>
    [...root.querySelectorAll(selector)].filter(shown);
  const stateOf = (el: Element): UxState => ({
    target: describe(el),
    kind:
      el.getAttribute('data-component') === 'ErrorState' ? 'error' : 'empty',
    actions: (modal ?? el).querySelectorAll('button, a[href]').length,
  });
  return {
    viewport,
    dialog: modal !== undefined,
    screen: root.querySelector('[data-screen]') !== null,
    named: modal?.hasAttribute('aria-label') === true,
    headings: [...root.querySelectorAll('h1, h2, h3, h4, h5, h6')]
      .filter(announced)
      .map((el) => ({
        level: Number(el.localName.slice(1)),
        text: squash(el.textContent).slice(0, 60),
        truncated: shown(el) && cut(el),
      })),
    controls: all(CONTROLS).map(controlOf),
    texts: textsIn(root),
    states: all(
      '[data-component="EmptyState"], [data-component="ErrorState"]'
    ).map(stateOf),
    edges: edgesOf(all(COLUMN_EDGES)),
    nestedCards: all(CARD)
      .filter((el) => el.parentElement?.closest(CARD))
      .map(describe),
  };
}
