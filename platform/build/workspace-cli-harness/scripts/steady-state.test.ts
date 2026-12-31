import { expect, test } from 'bun:test';
import { steadyStateViolations } from './steady-state';

const SCREEN = 'product/play/example-client/src/screen.tsx';

function linesWithProblems(path: string, lines: readonly string[]): number[] {
  return steadyStateViolations([{ path, text: lines.join('\n') }]).map(
    (violation) => Number(violation.slice(path.length + 1).split(':')[0])
  );
}

const PLAIN_EFFECTS = [
  'createEffect(waiting, (now) => { const timer = timers.setTimeout(ring, 5000); return () => timers.clearTimeout(timer); });',
  'createEffect(() => props.attempt.id, () => setDismissed(false));',
  'createEffect(() => search(), renew, { defer: true });',
  'createEffect<Search>(() => search(), renew);',
  'createRenderEffect(() => visible(), (shown) => shown && register());',
  'createRenderEffect<boolean>(() => visible(), (shown) => shown && register());',
];

test('an effect starts over only when what it looks at has changed', () => {
  expect(
    linesWithProblems(SCREEN, [
      ...PLAIN_EFFECTS,
      'createSteadyEffect(waiting, () => { const timer = timers.setTimeout(ring, 5000); return () => timers.clearTimeout(timer); });',
      'createSteadyRenderEffect(() => visible(), (shown) => shown && register());',
      'const timer = timers.setTimeout(ring, 5000);',
    ])
  ).toEqual([1, 2, 3, 4, 5, 6]);
});

test('a signal never starts as a function, which any news would make it forget', () => {
  expect(
    linesWithProblems(SCREEN, [
      'const [move, setMove] = createSignal(() => props.move);',
      'const [place, setPlace] = createSignal<Place>(() => props.place);',
      'const [seen, setSeen] = createSignal(() => null, { equals: false });',
      'const [tool, setTool] = createSignal<Tool | null>(function () { return null; });',
      'const [best, setBest] = createSignal<Best>((earlier) => better(earlier, props.score));',
      'const [open, setOpen] = createSignal(false);',
      'const [choice, choose] = createSignal<Choice>(props.choice);',
      'const [size, setSize] = createSignal(untrack(() => props.size));',
      'const [names, setNames] = createSignal(people.map((person) => person.name));',
      'const [offer, setOffer] = createSignal({ open: () => close() });',
      'const [answer, setAnswer] = createSteadySignal(() => props.question, () => null);',
      'const [later, setLater] = createSignal();',
    ])
  ).toEqual([1, 2, 3, 4, 5]);
});

test.each([
  'apps/stack/src/main.tsx',
  'platform/ui/ui-client/src/toaster/index.tsx',
  'product/games/chess/chess-client/src/board.ts',
])('the rule holds in %s', (path) => {
  expect(linesWithProblems(path, PLAIN_EFFECTS)).toHaveLength(6);
});

test.each([
  'platform/std/clock-client/src/steady.ts',
  'platform/ui/ui-client/tests/toaster.test.tsx',
  'platform/ui/ui-client/src/toaster/toaster.stories.tsx',
  'platform/ui/ui-client/src/toaster/toaster.example.tsx',
])('%s may try out what the library itself does', (path) => {
  expect(linesWithProblems(path, PLAIN_EFFECTS)).toEqual([]);
});

test('the pet keeps the effects of Solid, since it runs without our packages', () => {
  expect(
    linesWithProblems(
      'platform/ui/dinosaur-pet-client/src/model.tsx',
      PLAIN_EFFECTS
    )
  ).toEqual([]);
});
