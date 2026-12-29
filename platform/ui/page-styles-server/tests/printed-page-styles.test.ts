import { expect, test } from 'bun:test';
import { printedPageStyles } from '../src/printed-page-styles';

const MARKUP =
  '<div data-page><button class="btn md:p-2" data-face="primary" style="color:var(--ink)">Play &amp; win</button></div>';

function printed(css: string, markup = MARKUP) {
  return printedPageStyles({
    stylesheets: [css],
    markup,
    around: ['html', '[data-theme=dark]'],
    withoutFonts: '[data-late]',
  });
}

test.each([
  '.btn{top:0}',
  'button{top:0}',
  '*{top:0}',
  '.md\\:p-2{top:0}',
  '[data-face=primary]{top:0}',
  '[data-face="primary"]{top:0}',
  '[data-face^=other]{top:0}',
  'html[data-theme=dark] .btn:hover:after{top:0}',
  '.btn:not(.absent){top:0}',
  '.btn:nth-child(2n + 1){top:0}',
  ':is(.absent,.btn)>button{top:0}',
  'div:has(>.absent,>.btn){top:0}',
  '@media (min-width:64rem){.btn{top:0}}',
  '@supports (color:red){@media print{.btn{top:0}}}',
  '.btn:after{content:"}.absent{"}',
])('keeps a rule the page can match: %s', (rule) => {
  expect(printed(rule).rules).toBe(rule);
});

test.each([
  '.absent{top:0}',
  'section{top:0}',
  '.btn .absent{top:0}',
  '[data-face=danger]{top:0}',
  '[data-absent]{top:0}',
  '#btn{top:0}',
  '.btn:is(.absent,section){top:0}',
  '.btn:has([data-absent]){top:0}',
  '@media (min-width:64rem){.absent{top:0}}',
  '@page{margin:0}',
])('drops a rule the page can never match: %s', (rule) => {
  expect(printed(rule).rules).toBe('');
});

test('keeps rules in order and every layer in its first position', () => {
  const { rules } = printedPageStyles({
    stylesheets: [
      '@layer ui;/* } */@layer base{.absent{top:0}@layer deep{.btn{top:1px}}}.absent,.btn{top:2px}',
      '@layer base{.btn{top:3px}}@layer last{.absent{top:0}}',
    ],
    markup: MARKUP,
    around: ['html', '[data-theme=dark]'],
    withoutFonts: '[data-late]',
  });
  expect(rules).toBe(
    '@layer ui,base,base.deep,last;' +
      '@layer base{@layer deep{.btn{top:1px}}}.btn{top:2px}@layer base{.btn{top:3px}}'
  );
});

test('keeps the custom properties, registrations and animations in use', () => {
  const { rules } = printed(
    [
      '@property --gap{syntax:"*";inherits:false}',
      '@property --unused{syntax:"*";inherits:false}',
      ':root{--ink:var(--violet);--violet:#60f;--gap:1px;--unused:var(--more);--more:0}',
      '.btn{gap:var(--gap);animation:pop 1s}',
      '@keyframes pop{to{top:0}}@keyframes spin{to{top:0}}',
    ].join('')
  );
  expect(rules).toBe(
    [
      '@property --gap{syntax:"*";inherits:false}',
      ':root{--ink:var(--violet);--violet:#60f;--gap:1px}',
      '.btn{gap:var(--gap);animation:pop 1s}',
      '@keyframes pop{to{top:0}}',
    ].join('')
  );
});

const FONTS = [
  '@font-face{font-family:Round;font-display:optional;src:url(/a.woff2);unicode-range:U+??}',
  '@font-face{font-family:Round;font-display:optional;src:url(/b.woff2);unicode-range:U+100-2BA,U+400}',
  '@font-face{font-family:"Other";src:url(/c.woff2)}',
  ':root{--display:"Round",serif;--title:var(--display);--size:1rem}',
  '.btn{font:var(--size) var(--title)}',
].join('');

test('picks the font faces its text needs, also behind other properties', () => {
  const { rules, fonts } = printed(FONTS);
  expect(rules).not.toContain('@font-face');
  expect(fonts.faces).toEqual([
    '@font-face{font-family:Round;font-display:optional;src:url(/a.woff2);unicode-range:U+??}',
  ]);
  expect(fonts.without).toBe('[data-late]{--display:serif}');
});

test('a page without fonts of its own changes nothing', () => {
  expect(printed('.btn{top:0}').fonts).toEqual({ faces: [], without: '' });
});
