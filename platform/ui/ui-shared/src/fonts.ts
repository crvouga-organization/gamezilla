import { fontWeight } from './scale';
import { resolvedFonts } from './sizes.ts';

export type FontStacks = {
  sans: string;
  display: string;
  mono: string;
};

export const fonts: FontStacks = resolvedFonts;

export const OPENING_FONT_WAIT_MS = 400;

export type OpeningTimers<Handle = unknown> = {
  readonly setTimeout: (fn: () => void, ms: number) => Handle;
  readonly clearTimeout: (id: Handle) => void;
};

type OpeningFonts = Pick<FontFaceSet, 'load' | 'ready'> & {
  readonly check?: FontFaceSet['check'];
};

type OpeningFontSpec = {
  readonly font: string;
  readonly sample?: string | undefined;
};

function openingFontSpecs(): readonly OpeningFontSpec[] {
  const [body, symbols] = fonts.sans.split(',').map((part) => part.trim());
  const [display] = fonts.display.split(',', 1);
  return [
    ...Object.values(fontWeight).map((weight) => ({
      font: `${weight} 16px ${body}`,
    })),
    { font: `${fontWeight.semibold} 16px ${display}` },
    ...(symbols?.includes('Board Symbols') === true
      ? [{ font: `${fontWeight.regular} 16px ${symbols}`, sample: '★' }]
      : []),
  ];
}

function allFontsLoaded(
  faces: OpeningFonts,
  specs: readonly OpeningFontSpec[]
): boolean {
  if (typeof faces.check !== 'function') return false;
  return specs.every(({ font, sample }) =>
    sample === undefined
      ? faces.check?.(font) === true
      : faces.check?.(font, sample) === true
  );
}

export function finishOpeningAfterFonts<Handle>(options: {
  readonly fonts: OpeningFonts | undefined;
  readonly timers: OpeningTimers<Handle>;
  readonly finish: () => void;
}): (() => void) | undefined {
  if (options.fonts === undefined) {
    options.finish();
    return undefined;
  }
  const faces = options.fonts;
  const specs = openingFontSpecs();
  if (allFontsLoaded(faces, specs)) {
    options.finish();
    return undefined;
  }
  let settled = false;
  const finish = (): void => {
    if (settled) return;
    settled = true;
    options.finish();
  };
  const requested = specs.map(({ font, sample }) =>
    sample === undefined ? faces.load(font) : faces.load(font, sample)
  );
  const giveUp = options.timers.setTimeout(finish, OPENING_FONT_WAIT_MS);
  const finishAndStopWaiting = (): void => {
    options.timers.clearTimeout(giveUp);
    finish();
  };
  void Promise.allSettled(requested).then(
    finishAndStopWaiting,
    finishAndStopWaiting
  );
  return () => {
    settled = true;
    options.timers.clearTimeout(giveUp);
  };
}
