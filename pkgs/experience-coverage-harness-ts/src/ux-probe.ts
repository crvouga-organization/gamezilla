import type { UxStructure } from '@pkgs/ui-quality-shared-ts/ux-structure';

/** Runs in the page. Reads the structure a person perceives, so it must not refer to this module. */
export function collectUxStructure(): UxStructure {
  const BOARD =
    '[data-game-board-stage], [data-component="ChessBoard"], [data-board-theme], canvas, [role="grid"], [data-component="PuzzleBoard"]';
  const REPEATED =
    'li, tr, [role="listitem"], [role="row"], [role="option"], [role="menuitem"], [role="tab"], [role="radio"], [data-component="MenuRow"], [data-component="VirtualListContent"], [data-component$="Row"], nav';
  const CARD = '[data-component="Card"]';
  const HIDDEN =
    '[aria-hidden="true"], [inert], [data-component="VisuallyHidden"], [role="tooltip"]';
  const squash = (text: string | null) =>
    (text ?? '').replace(/\s+/g, ' ').trim();
  const shown = (el: Element) => {
    if (el.closest(HIDDEN)) return false;
    if (
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false;
    const box = el.getBoundingClientRect();
    return box.width > 2 && box.height > 2;
  };
  const rectOf = (el: Element) => {
    const box = el.getBoundingClientRect();
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  };
  const nameOf = (el: Element) =>
    (el.getAttribute('aria-label') ?? squash(el.textContent)).slice(0, 60);
  const describe = (el: Element) =>
    `${el.getAttribute('data-component') ?? el.localName}${nameOf(el) ? ` "${nameOf(el).slice(0, 28)}"` : ''}`;
  const cut = (el: Element) =>
    [el, ...el.querySelectorAll('*')].some((node) => {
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
  const modals = [
    ...document.querySelectorAll('[aria-modal="true"], dialog[open]'),
  ].filter(shown);
  const modal = modals.at(-1);
  const root =
    modal ?? document.getElementById('storybook-root') ?? document.body;
  const all = <T extends Element>(selector: string) =>
    [...root.querySelectorAll<T & HTMLElement>(selector)].filter(shown);
  const hitArea = (el: Element) => {
    const box = rectOf(el);
    const label = el.closest('label');
    if (label) return rectOf(label);
    const before = getComputedStyle(el, '::before');
    const after = getComputedStyle(el, '::after');
    for (const pseudo of [before, after]) {
      if (pseudo.content === 'none' || pseudo.position !== 'absolute') continue;
      const width = parseFloat(pseudo.width);
      const height = parseFloat(pseudo.height);
      if (width > box.width) box.width = width;
      if (height > box.height) box.height = height;
    }
    return box;
  };
  const controls = all(
    'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="switch"], [role="checkbox"]'
  ).map((el) => ({
    target: describe(el),
    name: nameOf(el),
    rect: hitArea(el),
    primary:
      el.getAttribute('data-intent') === 'primary' &&
      el.getAttribute('data-variant') === 'solid',
    destructive: el.getAttribute('data-intent') === 'danger',
    disabled: el.matches(':disabled, [aria-disabled="true"]'),
    explained:
      el.hasAttribute('aria-describedby') ||
      el.closest('[aria-describedby]') !== null ||
      el.getAttribute('aria-busy') === 'true',
    repeated: el.closest(REPEATED) !== null,
    board: el.closest(BOARD) !== null,
    truncated: el.matches('button, a[href], [role="button"]')
      ? el.closest(REPEATED) === null && cut(el)
      : false,
    iconOnly: squash(el.textContent) === '',
    inline: getComputedStyle(el).display === 'inline',
  }));
  const headings = all('h1, h2, h3, h4, h5, h6').map((el) => ({
    level: Number(el.localName.slice(1)),
    text: squash(el.textContent).slice(0, 60),
    truncated: cut(el),
  }));
  const texts: {
    target: string;
    text: string;
    rect: ReturnType<typeof rectOf>;
    fontSize: number;
    weight: number;
    charactersPerLine: number;
    lines: number;
  }[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode() && texts.length < 400) {
    const node = walker.currentNode;
    const parent = node.parentElement;
    const text = squash(node.nodeValue);
    if (!parent || text.length < 2 || !shown(parent)) continue;
    if (parent.closest(`${BOARD}, svg, style, script, pre, code`)) continue;
    const style = getComputedStyle(parent);
    const range = document.createRange();
    range.selectNodeContents(node);
    const lines = new Set(
      [...range.getClientRects()].map((box) => Math.round(box.top))
    ).size;
    texts.push({
      target: describe(parent),
      text: text.slice(0, 80),
      rect: rectOf(parent),
      fontSize: Math.round(parseFloat(style.fontSize) * 10) / 10,
      weight: Number(style.fontWeight),
      charactersPerLine: lines > 0 ? text.length / lines : 0,
      lines,
    });
  }
  const states = all(
    '[data-component="EmptyState"], [data-component="ErrorState"]'
  ).map((el) => {
    const error = el.getAttribute('data-component') === 'ErrorState';
    return {
      target: describe(el),
      kind: error ? ('error' as const) : ('empty' as const),
      actions: el.querySelectorAll('button, a[href]').length,
    };
  });
  const edges = new Map<number, string>();
  const columns = all(
    '[data-component="ScreenColumn"] > * > *, [data-component="ScreenColumn"] section, [data-component="ScreenColumn"] h2, [data-component="ScreenColumn"] h3'
  );
  for (const el of columns) {
    if (el.closest(BOARD)) continue;
    const left = Math.round(el.getBoundingClientRect().left * 2) / 2;
    if (!edges.has(left)) edges.set(left, describe(el));
  }
  return {
    viewport: { width: innerWidth, height: innerHeight },
    dialog: modal !== undefined,
    screen: root.querySelector('[data-screen]') !== null,
    headings,
    controls,
    texts,
    states,
    edges: [...edges].map(([left, target]) => ({ left, target })),
    nestedCards: all(CARD)
      .filter((el) => el.parentElement?.closest(CARD))
      .map(describe),
  };
}
