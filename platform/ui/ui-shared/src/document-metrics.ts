import tokens from './design-tokens.json' with { type: 'json' };
import {
  readFontStack,
  readGroup,
  readNumber,
  readPx,
  resolveTokenValue,
} from './design-tokens.ts';
import { visualMetrics } from './visual-metrics.ts';

type DeclarationFrame = {
  readonly source: string;
  readonly remaining: Iterator<string>;
};

function selectDeclarations(
  css: string,
  declarations: readonly string[]
): Set<string> {
  const selected = new Set<string>();
  const frames: DeclarationFrame[] = [
    { source: css, remaining: declarations.values() },
  ];
  const iterationBound = (declarations.length + 1) ** 2;
  for (let iteration = 0; iteration < iterationBound; iteration++) {
    const frame = frames.at(-1);
    if (frame === undefined) return selected;
    const next = frame.remaining.next();
    if (next.done === true) {
      frames.pop();
      continue;
    }
    const declaration = next.value;
    const colon = declaration.indexOf(':');
    const name = declaration.slice(0, colon);
    if (selected.has(declaration) || !frame.source.includes(`var(${name}`)) {
      continue;
    }
    selected.add(declaration);
    frames.push({
      source: declaration.slice(colon + 1),
      remaining: declarations.values(),
    });
  }
  throw new Error('document metrics did not settle');
}

export function documentMetrics(css: string): string {
  const groups = [
    [
      'space',
      readGroup(tokens, tokens.space.scale, (value) => `${readPx(value)}px`),
    ],
    [
      'control-size',
      readGroup(tokens, tokens.size.control, (value) => `${readPx(value)}px`),
    ],
    [
      'ring',
      readGroup(tokens, tokens.size.ring, (value) => `${readPx(value)}px`),
    ],
    ['font', readGroup(tokens, tokens.font.family, readFontStack)],
    ['font-weight', readGroup(tokens, tokens.font.weight, readNumber)],
    [
      'font-size',
      readGroup(tokens, tokens.font.size, (value) => `${readPx(value)}px`),
    ],
    [
      'leading',
      readGroup(tokens, tokens.font.leading, (value) => `${readPx(value)}px`),
    ],
    [
      'radius',
      readGroup(tokens, tokens.radius.role, (value) => `${readPx(value)}px`),
    ],
    [
      'space',
      readGroup(tokens, tokens.space.size, (value) => `${readPx(value)}px`),
    ],
    [
      'space',
      readGroup(tokens, tokens.space.role, (value) => `${readPx(value)}px`),
    ],
  ] as const;
  const declarations = groups.flatMap(([prefix, values]) =>
    Object.entries(values).map(
      ([key, value]) => `--ui-${prefix}-${key}:${value}`
    )
  );
  for (const [name, value] of Object.entries(visualMetrics)) {
    declarations.push(`${name}:${value}`);
  }
  for (const [name, style] of Object.entries(tokens.typography)) {
    if (typeof style !== 'object' || !('$value' in style)) continue;
    const value = style.$value;
    declarations.push(
      `--ui-text-${name}-weight:${readNumber(resolveTokenValue(tokens, value.fontWeight))}`,
      `--ui-text-${name}-size:${readPx(resolveTokenValue(tokens, value.fontSize))}px`,
      `--ui-text-${name}-leading:${readPx(resolveTokenValue(tokens, value.lineHeight))}px`
    );
  }
  const selected = selectDeclarations(css, declarations);
  return `:root{${[...selected].join(';')}}`;
}
