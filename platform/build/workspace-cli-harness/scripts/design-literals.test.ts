import { describe, expect, test } from 'bun:test';
import { literalViolations } from './design-literals';
import { designVocabularyViolations } from './design-vocabulary';

function board(
  css: string,
  profile: 'component' | 'design-system' = 'component'
) {
  return designVocabularyViolations(
    [{ path: 'src/board.css', text: css }],
    profile
  );
}

describe('stylesheet literals outside the design system', () => {
  test('type, radius, spacing and motion literals are rejected', () => {
    const found = board(`
      .a { font-size: 14px; font-weight: 600; font-family: system-ui, sans-serif; }
      .b { border-radius: 2px; padding: 0 16px; gap: 8px; }
      .c { transition: transform 120ms cubic-bezier(0.2, 0.7, 0.3, 1); }
      .d { animation: settle var(--ui-duration-fast) ease-out; }
      .e { font: 400 15px / 22px var(--ui-font-sans); }
    `);
    expect(found.map((line) => line.split(': ')[1])).toEqual([
      'raw type size "font-size',
      'raw font weight "font-weight',
      'raw font face "font-family',
      'raw radius "border-radius',
      'raw spacing "padding',
      'raw spacing "gap',
      'raw motion "transition',
      'raw motion "animation',
      'raw font shorthand "font',
    ]);
  });

  test('token reads, zero and round corners pass', () => {
    expect(
      board(`
        .a { font-size: var(--ui-font-size-sm); font-weight: var(--ui-font-weight-bold); }
        .b { font-family: var(--ui-font-display); line-height: var(--ui-line-height-none); border-radius: 50%; }
        .c { padding: 0; margin: calc(var(--ui-space-1) / 2); font-size: 0; }
        .d { transition: transform var(--ui-duration-fast) var(--ui-easing-spring); }
        .e { --local-gap: 8px; }
      `)
    ).toEqual([]);
  });

  test('leading and partial visibility use the scale while fully hidden and visible endpoints stay explicit', () => {
    expect(
      board('.cell { opacity: .46; stroke-opacity: 0.23; line-height: 1.3; }')
    ).toHaveLength(3);
    expect(
      board(
        '.a { opacity: 0; } .b { opacity: 1; } .c { opacity: var(--ui-opacity-muted); }'
      )
    ).toEqual([]);
  });
});

describe('shared board metrics and motion', () => {
  test('keylines and text spacing come from shared metrics even inside a board', () => {
    const raw = board(
      `
      .tile { border-inline-end: 1px solid currentColor; outline: 2px dashed currentColor; }
      .active { outline-offset: -3px; letter-spacing: -0.02em; border-width: clamp(1px, 1cqw, 4px); }
    `,
      'design-system'
    );
    expect(raw).toHaveLength(5);
    expect(
      board(`
      .tile { border: var(--ui-ring-edge) solid currentColor; outline-offset: calc(-1 * var(--ui-ring-focus)); }
      .label { letter-spacing: var(--ui-tracking-label); }
    `)
    ).toEqual([]);
  });

  test('stepped indicators use the shared cycle', () => {
    expect(
      board('.spin { animation: activity-step 1000ms steps(8, end) infinite; }')
    ).toHaveLength(1);
    expect(
      board(
        '.spin { animation: activity-step var(--ui-activity-cycle) infinite; }'
      )
    ).toEqual([]);
  });

  test('the design system reads its own tokens too', () => {
    expect(board('.a { font-size: 14px; }', 'design-system')).toHaveLength(1);
  });

  test('font files, relative em and zero are not literals', () => {
    expect(
      board(`
        @font-face { font-family: "Google Sans"; font-weight: 500; }
        .a { font-size: max(var(--ui-font-size-base), 1em); margin: 0; }
      `)
    ).toEqual([]);
  });
});

describe('stylesheet literals: linear-time font-face blanking', () => {
  test('blanks font-face rules in linear time even when unclosed', () => {
    const pump = `@font-face{{`.repeat(50_000);
    expect(literalViolations('src/a.css', pump)).toEqual([]);
    expect(
      literalViolations(
        'src/a.css',
        '@font-face {\n  font-family: "X";\n  font-size: 14px;\n}\n.a { font-size: 16px; }'
      )
    ).toEqual([
      'src/a.css:5: raw type size "font-size: 16px" — use `var(--ui-font-size-*)` / `var(--ui-leading-*)`',
    ]);
    expect(
      literalViolations('src/a.css', '@font-face missing-brace { color: red; }')
    ).toEqual([]);
    expect(
      literalViolations(
        'src/a.css',
        '@font-face { font-size: 14px;\n.a { font-weight: 600; }'
      )
    ).toEqual([]);
  });
});
