import { describe, expect, test } from 'bun:test';
import { designProfile, designVocabularyViolations } from './design-vocabulary';

function hits(text: string, path = 'src/screen.tsx'): readonly string[] {
  return designVocabularyViolations([{ path, text }]);
}

describe('designVocabularyViolations', () => {
  // regression: game-ui-status-type-role
  test('game status uses the shared caption role', () => {
    expect(
      hits("const status = 'text-sm text-text-secondary';", 'src/s.ts').some(
        (violation) => violation.includes('ad-hoc type "text-sm"')
      )
    ).toBe(true);
    expect(
      hits("const status = 'text textCaption text-text-secondary';", 'src/s.ts')
    ).toEqual([]);
  });

  test('a violation names the role to use instead', () => {
    const out = hits("const tone = 'text-xs';", 'src/tone.ts');
    expect(out).toEqual([
      'src/tone.ts:1: ad-hoc type "text-xs" — use a type role (`P` / `Text` `variant`, `H1`–`H6` `size`, or `text textTitle | textHeading | textBody | textLabel | textCaption` inside the design system)',
    ]);
  });

  test('variants do not hide a banned utility', () => {
    expect(hits("const c = 'md:text-xs';", 'src/c.ts')).toHaveLength(1);
    expect(hits("const c = 'md:gap-1.5';", 'src/c.ts')).toHaveLength(1);
    expect(hits("const c = 'dark:bg-surface';", 'src/c.ts')).toHaveLength(1);
  });

  test('steps off the 4px grid are rejected, whole steps are not', () => {
    for (const token of [
      'gap-1.5',
      'px-2.5',
      'w-0.25',
      '-mt-0.75',
      'inset-x-0.5',
    ]) {
      expect(hits(`const c = '${token}';`, 'src/c.ts')).toHaveLength(1);
    }
    for (const token of ['gap-2', 'px-3', 'w-full', 'h-px', 'opacity-50']) {
      expect(hits(`const c = '${token}';`, 'src/c.ts')).toEqual([]);
    }
  });

  test('raw colors are rejected in stylesheets, but not in comments', () => {
    const css =
      '/* #fff is white */\n.a { color: #fff; background: rgba(0, 0, 0, 0.5); }';
    expect(hits(css, 'src/a.module.css')).toEqual([
      'src/a.module.css:2: raw color "#fff" — use a color token (`var(--ui-color-*)`)',
      'src/a.module.css:2: raw color "rgba(" — use a color token (`var(--ui-color-*)`)',
    ]);
    expect(hits('.a { color: var(--ui-color-text); }', 'src/a.css')).toEqual(
      []
    );
  });
});

describe('designVocabularyViolations: chrome and paint', () => {
  test('the viewport owns the page gradient', () => {
    const canvas =
      'background: var(--ui-finish-canvas) var(--ui-color-background);';
    expect(
      hits(`html[data-app-shell], .themeHost { ${canvas} }`, 'skin.css')
    ).toEqual([]);
    expect(
      hits(`.shell { ${canvas} }`, 'src/space-shell.module.css')
    ).toHaveLength(1);
  });

  test('shared components cannot paint local lighting, even with token colors', () => {
    const path = 'src/game-menu/menu.module.css';
    const text = [
      '/* Local CSS can read shared finishes and depths. */',
      '.menu { background-image: var(--ui-finish-surface); box-shadow: var(--ui-elev-card); }',
      '.selected { background-image:',
      '  linear-gradient(var(--ui-color-surface), var(--ui-color-background));',
      '  box-shadow: var(--ui-elev-button),',
      '    0 4px 8px var(--ui-color-shadow-color); }',
      '.menu { --ui-finish-local: none; filter: drop-shadow(0 4px 3px currentColor); }',
    ].join('\n');
    for (const profile of ['design-system', 'component', 'product'] as const) {
      expect(
        designVocabularyViolations([{ path, text }], profile).map(
          (message) => message.split(' — ')[0]
        )
      ).toEqual([
        `${path}:3: local surface gradient`,
        `${path}:5: local surface shadow`,
        `${path}:7: local material definition`,
        `${path}:7: local drop shadow`,
      ]);
    }
  });

  test('a drawn board mark exempts only its drawing rule', () => {
    const mark =
      'radial-gradient(circle, var(--chess-legal-dot) 25%, transparent 28%)';
    const path = 'src/chess-board/chess-board.module.css';
    expect(hits(`.hint { background-image: ${mark}; }`, path)).toEqual([]);
    expect(hits(`.clock { background-image: ${mark}; }`, path)).toHaveLength(1);
    expect(
      hits(`.hint { background-image: ${mark}; }`, 'src/menu.css')
    ).toHaveLength(1);
    expect(
      hits(
        '.cell { box-shadow: inset 0 0 0 var(--ui-ring-edge) var(--ui-color-focus-ring), var(--ui-elev-inset); }',
        path
      )
    ).toEqual([]);
  });
});

describe('designVocabularyViolations: tokens and type', () => {
  test('generated tokens and brand marks may name colors', () => {
    expect(
      designVocabularyViolations(
        [
          { path: 'src/tokens.css', text: ':root { --a: #fff; }' },
          { path: 'src/brand-logos/index.tsx', text: "const g = '#4285F4';" },
        ],
        'design-system'
      )
    ).toEqual([]);
  });

  test('the design system may write type utilities; components may not', () => {
    const file = { path: 'src/strong.tsx', text: "const c = 'font-semibold';" };
    expect(designVocabularyViolations([file], 'design-system')).toEqual([]);
    expect(designVocabularyViolations([file], 'component')).toHaveLength(1);
  });

  test('token var references and text-color tokens are allowed', () => {
    expect(
      hits(
        "const paint = { 'border-color': 'var(--ui-color-tint)', tone: 'text-tint text-destructive' };",
        'src/paint.ts'
      )
    ).toEqual([]);
  });
});

describe('product composition', () => {
  test('raw elements and restyling attributes are reported', () => {
    const out = hits(
      [
        'export const A = () => (',
        '  <div class="box">',
        '    <P variant="caption" style={{ color: "red" }}>Hi</P>',
        '  </div>',
        ');',
      ].join('\n')
    );
    expect(out.map((line) => line.split(' — ')[0])).toEqual([
      'src/screen.tsx:2: raw element <div>',
      'src/screen.tsx:2: restyling attribute "class"',
      'src/screen.tsx:3: restyling attribute "style"',
    ]);
  });

  test('components, generics and fragments are composition', () => {
    expect(
      hits(
        [
          "const [v] = createSignal<string>('');",
          'export const A = () => (',
          '  <>',
          '    <StackVertical gap="sm"><P>{v()}</P></StackVertical>',
          '  </>',
          ');',
        ].join('\n')
      )
    ).toEqual([]);
  });

  test('component packages may draw their own primitives', () => {
    const file = { path: 'src/board.tsx', text: 'const B = () => <svg />;' };
    expect(designVocabularyViolations([file], 'component')).toEqual([]);
    expect(designVocabularyViolations([file], 'product')).toHaveLength(1);
  });
});

describe('designProfile', () => {
  test('names the profile of each kind of UI package', () => {
    expect(designProfile('platform/ui/ui-client')).toBe('design-system');
    expect(designProfile('product/spaces/spaces-client')).toBe('product');
    expect(designProfile('apps/client')).toBe('product');
    expect(designProfile('product/feedback/feedback-client')).toBe('product');
    expect(designProfile('product/games/chess/chess-board-client')).toBe(
      'design-system'
    );
    expect(designProfile('platform/device/device-client')).toBe('component');
    expect(designProfile('product/spaces/spaces-shared')).toBeNull();
  });
});

test.each(['design-system', 'product'] as const)(
  'forbids test selectors in %s CSS',
  (profile) => {
    const files = [
      {
        path: 'src/content.module.css',
        text: '/* [data-testid] */\n[ DATA-TESTID$="notice"] { display: grid }',
      },
    ];
    expect(designVocabularyViolations(files, profile)).toEqual([
      'src/content.module.css:2: test identifiers cannot select presentation',
    ]);
  }
);

describe('designVocabularyViolations: layout invariants', () => {
  test('forbids overriding [data-region="column"], [data-region="header"], or [data-region="content"] width in any CSS', () => {
    expect(
      hits(
        '[data-region="column"]:has(.railed) { max-width: max(var(--ui-max-width-wide), 100dvh + 28rem); }',
        'src/game-session-layout/side-rail.module.css'
      )
    ).toHaveLength(1);
    expect(
      hits(
        '[data-region="header"] { width: 100%; max-width: var(--ui-max-width-wide); }',
        'src/custom/bar.module.css'
      )
    ).toHaveLength(1);
    expect(
      hits(
        '[data-region="content"]:has(.board) { max-width: max(var(--ui-max-width-wide), 100dvh + 28rem); }',
        'skin.css'
      )
    ).toHaveLength(1);
    expect(
      hits(
        '[data-region="column"] { max-width: var(--ui-max-width-wide); }',
        'src/app-frame/app-frame.module.css'
      )
    ).toHaveLength(1);
    expect(
      hits(
        '.appBarFrame { width: 100%; max-width: var(--ui-max-width-wide); }',
        'src/app-bar/bar-surface.module.css'
      )
    ).toEqual([]);
  });

  test('forbids CSS zoom property', () => {
    expect(hits('.face { zoom: 0.8; }', 'src/face.module.css')).toEqual([
      'src/face.module.css:1: non-standard CSS "zoom" — use token dimensions or transform: scale(...)',
    ]);
    expect(
      hits('.face { transform: scale(0.8); }', 'src/face.module.css')
    ).toEqual([]);
  });
});

describe('designVocabularyViolations: theme and container invariants', () => {
  test('forbids hardcoded data-theme on non-theme product/component tsx', () => {
    expect(
      designVocabularyViolations(
        [
          {
            path: 'src/speech-bubble/index.tsx',
            text: 'export const B = () => <div data-theme="light" />;',
          },
        ],
        'design-system'
      )
    ).toHaveLength(1);
    expect(
      designVocabularyViolations(
        [
          {
            path: 'src/theme-context/index.tsx',
            text: 'export const B = () => <div data-theme="light" />;',
          },
          {
            path: 'src/bubble.stories.tsx',
            text: 'export const B = () => <div data-theme="dark" />;',
          },
        ],
        'design-system'
      )
    ).toEqual([]);
  });

  test('rejects raw container max-width literals', () => {
    expect(hits('.stage { max-width: 1040px; }', 'src/s.module.css')).toEqual([
      'src/s.module.css:1: raw container max-width "max-width: 1040px" — use `var(--ui-max-width-*)`',
    ]);
    expect(hits('.dock { max-width: 34rem; }', 'src/l.module.css')).toEqual([
      'src/l.module.css:1: raw container max-width "max-width: 34rem" — use `var(--ui-max-width-*)`',
    ]);
    expect(
      hits(
        '.stage { max-width: var(--ui-max-width-space); } .rail { max-width: 16rem; }',
        'src/s.module.css'
      )
    ).toEqual([]);
  });
});

function violationHeads(
  text: string,
  path = 'src/screen.tsx'
): readonly string[] {
  return hits(text, path).map((line) => line.split(' — ')[0] ?? line);
}

describe('designVocabularyViolations: linear-time scanning', () => {
  test('handles unclosed string literals with repeated escaped quotes in linear time', () => {
    const singleUnclosed = `const a = '${"\\'".repeat(50_000)}`;
    const doubleUnclosed = `const b = "${'\\"'.repeat(50_000)}`;
    const templateUnclosed = `const c = \`${'\\`'.repeat(50_000)}`;

    expect(hits(singleUnclosed, 'src/a.ts')).toEqual([]);
    expect(hits(doubleUnclosed, 'src/a.ts')).toEqual([]);
    expect(hits(templateUnclosed, 'src/a.ts')).toEqual([]);
    expect(violationHeads(`${singleUnclosed} "text-xs"`, 'src/a.ts')).toEqual([
      'src/a.ts:1: ad-hoc type "text-xs"',
    ]);
    expect(violationHeads(`${doubleUnclosed} 'text-xs'`, 'src/a.ts')).toEqual([
      'src/a.ts:1: ad-hoc type "text-xs"',
    ]);
    expect(violationHeads(`${templateUnclosed} "text-xs"`, 'src/a.ts')).toEqual(
      ['src/a.ts:1: ad-hoc type "text-xs"']
    );
    expect(violationHeads(`const ok = 'it\\'s text-xs';`, 'src/a.ts')).toEqual([
      'src/a.ts:1: ad-hoc type "text-xs"',
    ]);
  });

  test('checks product markup paths with repeated /src/ segments in linear time', () => {
    const prefix = `src/${'/src/'.repeat(50_000)}`;
    const markup = 'export const A = () => <div />;';

    expect(hits(markup, `${prefix}screen.ts`)).toEqual([]);
    expect(violationHeads(markup, `${prefix}screen.tsx`)).toEqual([
      `${prefix}screen.tsx:1: raw element <div>`,
    ]);
    expect(hits(markup, 'mysrc/screen.tsx')).toEqual([]);
  });

  test('strips CSS block comments in linear time even when unclosed', () => {
    const unclosed = `/*${'a/*'.repeat(50_000)}`;
    const tokensCss = (text: string) =>
      designVocabularyViolations(
        [{ path: 'src/tokens.css', text }],
        'design-system'
      );

    expect(tokensCss(unclosed)).toEqual([]);
    expect(
      tokensCss(
        `/* [data-testid]\n[data-testid] */\n[data-testid="x"] { color: red; }\n${unclosed}`
      )
    ).toEqual([
      'src/tokens.css:3: test identifiers cannot select presentation',
    ]);
    expect(
      violationHeads('/*/*/ .a { color: #fff; }', 'src/a.module.css')
    ).toEqual(['src/a.module.css:1: raw color "#fff"']);
    expect(violationHeads('/*/#fff', 'src/a.module.css')).toEqual([
      'src/a.module.css:1: raw color "#fff"',
    ]);
  });
});

describe('designVocabularyViolations: polynomial regex pumps', () => {
  test('scans material markers after many --ui-drop- repeats in linear time', () => {
    const pump = `--ui-elev-${'--ui-drop-'.repeat(50_000)}`;
    expect(hits(pump, 'src/a.module.css')).toEqual([]);
    expect(
      violationHeads(
        `${pump}\n.a { --ui-elev-card: 0 1px 2px; }`,
        'src/a.module.css'
      )
    ).toEqual(['src/a.module.css:2: local material definition']);
  });

  test('scans CSS declarations after -: and many tabs in linear time', () => {
    const tabs = '\t'.repeat(50_000);
    expect(hits(`box-shadow:none;-:${tabs}`, 'src/a.module.css')).toEqual([]);
    expect(
      violationHeads(
        `.a { box-shadow: none; -:${tabs} }\n.b { box-shadow: 0 4px 8px black; }`,
        'src/a.module.css'
      )
    ).toEqual(['src/a.module.css:2: local surface shadow']);
  });

  test('scans shell region selectors with many repeated [data-region="column"] prefixes in linear time', () => {
    const repeated = '[data-region="column"]'.repeat(50_000);
    const nested = '[data-region="column"]{{'.repeat(50_000);
    expect(hits(repeated, 'src/a.module.css')).toEqual([]);
    expect(hits(nested, 'src/a.module.css')).toEqual([]);
    expect(
      violationHeads(`${repeated} { width: 1px; }`, 'src/a.module.css')
    ).toEqual(['src/a.module.css:1: shell region width override']);
    expect(
      violationHeads(`${nested} width: 1px; }`, 'src/a.module.css')
    ).toEqual(['src/a.module.css:1: shell region width override']);
  });
});
