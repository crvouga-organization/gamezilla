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

function drawnHeight(content: HTMLElement): number {
  let top = Number.POSITIVE_INFINITY;
  let bottom = 0;
  for (const child of content.children) {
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

type Shares = { readonly follows: number; readonly stays: number };

function sharesOf(whole: DrawnSize, now: DrawnSize): Shares | undefined {
  const zoomedOut = whole.scale - now.scale;
  if (zoomedOut <= 0) return undefined;
  if (whole.size * zoomedOut * LEAST_SHARE_THAT_FOLLOWS < 1) return undefined;
  const follows = (whole.size - now.size) / zoomedOut;
  return { follows, stays: now.size - follows * now.scale };
}

function isRigid(shares: Shares | undefined, target: number): boolean {
  return shares !== undefined && Math.ceil(shares.stays) >= target;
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
      if (!isRigid(sharesOf(whole, now), target)) return false;
      refused = whole.size;
      whole = undefined;
      return true;
    },
    fitting(now: DrawnSize, room: number): number {
      const shares = whole === undefined ? undefined : sharesOf(whole, now);
      if (shares === undefined || shares.follows <= 0) return now.scale;
      return (room - 1 - shares.stays) / shares.follows;
    },
    forget: (): void => {
      whole = undefined;
      refused = undefined;
    },
  };
}

const MOST_STEPS_AHEAD = 2.5;

export function scaleAhead(
  scale: number,
  step: number,
  fitting: number
): number {
  return Math.min(
    step,
    Math.max(fitting, scale - (scale - step) * MOST_STEPS_AHEAD)
  );
}
