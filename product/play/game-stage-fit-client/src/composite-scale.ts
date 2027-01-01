export function compositeScale(
  width: number,
  height: number,
  contentWidth: number,
  contentHeight: number
): number {
  if (width <= 0 || height <= 0) return 1;
  const heightScale =
    contentHeight > height && contentHeight > 0
      ? (height - 1) / contentHeight
      : 1;
  const widthScale =
    contentWidth > width && contentWidth > 0 ? (width - 1) / contentWidth : 1;
  return Math.min(1, heightScale, widthScale);
}

const SMALLEST_RELAXATION = 0.01;

const MAX_DRAWN_PARTS = 256;

export function drawnParts(added: Iterable<Node>) {
  const open = [...added];
  const boxes: Element[] = [];
  const wrappers: Element[] = [];
  for (let at = 0; at < open.length && at < MAX_DRAWN_PARTS; at++) {
    const part = open[at];
    if (!(part instanceof Element)) continue;
    if (getComputedStyle(part).display === 'contents') {
      wrappers.push(part);
      open.push(...part.children);
    } else boxes.push(part);
  }
  return { boxes, wrappers };
}

function drawnHeight(content: HTMLElement): number {
  let top = Number.POSITIVE_INFINITY;
  let bottom = 0;
  for (const child of drawnParts(content.children).boxes) {
    if (!(child instanceof HTMLElement)) continue;
    const height = child.offsetHeight;
    if (height === 0) continue;
    const y = child.offsetTop;
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + Math.max(height, child.scrollHeight));
  }
  return bottom > top ? bottom - top : content.scrollHeight;
}

export function createRelaxations(content: HTMLElement) {
  let refused = Number.POSITIVE_INFINITY;
  let trying: number | null = null;
  return {
    roomierScale(width: number, height: number, scale: number): number {
      trying = null;
      if (scale === 1) return scale;
      const drawn = drawnHeight(content);
      if (drawn >= refused) return scale;
      const next = compositeScale(width, height, 0, drawn);
      if (next - scale <= SMALLEST_RELAXATION) return scale;
      trying = drawn;
      if (content.querySelector('[data-board-fits="itself"]') !== null)
        refused = drawn;
      return next;
    },
    overflowed: (): void => {
      if (trying !== null) refused = trying;
      trying = null;
    },
    forget: (): void => {
      refused = Number.POSITIVE_INFINITY;
      trying = null;
    },
  };
}

type DrawnSize = { readonly scale: number; readonly size: number };

const LEAST_SHARE_THAT_FOLLOWS = 0.1;

function isRigid(whole: DrawnSize, now: DrawnSize, target: number): boolean {
  const zoomedOut = whole.scale - now.scale;
  if (zoomedOut <= 0) return false;
  if (whole.size * zoomedOut * LEAST_SHARE_THAT_FOLLOWS < 1) return false;
  const follows = (whole.size - now.size) / zoomedOut;
  const stays = now.size - follows * now.scale;
  return Math.ceil(stays) >= target;
}

export function createZoomLimit() {
  let whole: DrawnSize | undefined;
  let refused: number | undefined;
  return {
    isReached(now: DrawnSize, room: number): boolean {
      const target = room - 1;
      if (now.size <= target) return false;
      if (now.scale === 1 && now.size === refused) return true;
      refused = undefined;
      if (
        whole === undefined ||
        now.scale >= whole.scale ||
        now.size > whole.size
      ) {
        whole = now;
        return false;
      }
      if (!isRigid(whole, now, target)) return false;
      refused = whole.size;
      whole = undefined;
      return true;
    },
    forget: (): void => {
      whole = undefined;
      refused = undefined;
    },
  };
}
