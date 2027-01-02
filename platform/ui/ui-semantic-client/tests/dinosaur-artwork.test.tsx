import { afterEach, expect, test } from 'bun:test';
import type { DisplayLoader } from '@platform/dinosaur-pet-client/renderer';
import {
  DinosaurDesigner,
  DinosaurFace,
  DinosaurIllustration,
  type DinosaurParts,
  type Features,
  type Performance,
  PetSettings,
} from '@platform/dinosaur-pet-client/solid';
import { cleanup, fireEvent, render } from '@solidjs/testing-library';
import { createSignal, flush, untrack } from 'solid-js';

afterEach(cleanup);

const look: DinosaurParts = {
  personality: 'curious',
  style: 'soft',
  species: 'triceratops',
  body: 'mint',
  accent: 'berry',
  eyes: 'jade',
  markings: 'stars',
  expression: 'happy',
  hat: 'crown',
  neck: 'bow',
  toy: 'die',
  backdrop: 'lagoon',
};
function drawing() {
  const [features, tune] = createSignal<Features>({});
  const [cue, play] = createSignal<Performance>({ action: 'idle' });
  const view = render(() => (
    <DinosaurIllustration
      look={{ ...look, features: features() }}
      cue={cue()}
      fullBody
      delighted={false}
    />
  ));
  const geometry = () => {
    flush();
    return [...view.container.querySelectorAll('[transform], path')]
      .map((node) =>
        [node.getAttribute('transform'), node.getAttribute('d')].join()
      )
      .join(' ');
  };
  return { tune, play, geometry, container: view.container };
}

test('every shape slider changes the illustration without a graphics context', () => {
  const { tune, geometry } = drawing();
  const neutral = geometry();
  const sliders: (keyof Features)[] = [
    'headSize',
    'build',
    'eyeSize',
    'eyeGap',
    'eyeHeight',
    'eyeTilt',
    'browHeight',
    'browAngle',
    'snoutLength',
    'snoutWidth',
    'snoutHeight',
    'hornSize',
    'crestSize',
    'tailLength',
  ];
  for (const key of sliders) {
    tune({ [key]: -4 });
    const small = geometry();
    tune({ [key]: 4 });
    const large = geometry();
    expect(small + large).not.toMatch(/NaN|Infinity|undefined/);
    expect(new Set([small, large, neutral]).size, key).toBe(3);
  }
});
test('each action, mirrored partner and zoom produce distinct still poses', () => {
  const { play, geometry, container } = drawing();
  const neutral = geometry();
  const actions = [
    'wave',
    'walk',
    'play',
    'dance',
    'celebrate',
    'rest',
    'hello',
    'pet',
  ] as const;
  const poses = new Set([neutral]);
  for (const action of actions) {
    play({ action });
    poses.add(geometry());
  }
  play({ action: 'idle', zoom: 1.7 });
  poses.add(geometry());
  play({ action: 'idle', facing: 1 });
  poses.add(geometry());
  expect(poses.size).toBe(actions.length + 3);
  play({ action: 'idle' });
  expect(geometry()).toBe(neutral);
  expect(
    container.querySelector('canvas, animate, animateTransform')
  ).toBeNull();
});

test('the illustrated pair performs the requested gesture only after acceptance', () => {
  const { play, geometry } = drawing();
  for (const facing of [-1, 1]) {
    const pair = { facing, other: 'shy' as const };
    play({ ...pair, action: 'dance', encounter: 'asked' });
    const pending = geometry();
    play({ ...pair, action: 'celebrate', encounter: 'asked' });
    expect(geometry()).toBe(pending);
    play({ ...pair, action: 'dance', encounter: 'playing' });
    expect(geometry()).not.toBe(pending);
    play({ ...pair, action: 'dance', encounter: 'declined' });
    const declined = geometry();
    play({ ...pair, action: 'idle', encounter: 'declined' });
    expect(geometry()).toBe(declined);
  }
});

test('the standalone designer edits a look without app providers or a graphics context', () => {
  const [current, change] = createSignal(look);
  const ui = render(() => (
    <DinosaurDesigner
      accessibleName="Pet Rowan"
      look={current()}
      change={change}
    />
  ));
  const select = ui.getByRole('combobox', { name: 'Customize' });
  expect(select).toHaveValue('style');
  ui.getByRole('radio', { name: 'Bold' }).click();
  flush();
  expect(untrack(current).style).toBe('bold');
  fireEvent.change(select, { target: { value: 'features' } });
  flush();
  fireEvent.input(ui.getByRole('slider', { name: 'Eye size' }), {
    target: { value: '3' },
  });
  flush();
  expect(untrack(current).features?.eyeSize).toBe(3);
  ui.getByRole('button', { name: 'Next preset' }).click();
  flush();
  expect(untrack(current).style).toBe('soft');
  expect(untrack(current).features).toBeUndefined();
  expect(ui.getByRole('button', { name: /Pet Rowan, Soft/ })).toBeDefined();
});

function thumbnail(loadDisplay: DisplayLoader) {
  const view = render(() => (
    <PetSettings value={{ loadDisplay }}>
      <DinosaurFace look={look} />
    </PetSettings>
  ));
  flush();
  const root = view.container.querySelector('[data-dinosaur-root]');
  return {
    arriving: () => root?.getAttribute('data-arriving') ?? null,
    renderer: () => root?.getAttribute('data-renderer'),
  };
}

test('a face without a graphics context shows its drawing at once', () => {
  const face = thumbnail(() => new Promise(() => undefined));
  expect(face.arriving()).toBeNull();
  expect(face.renderer()).toBe('static');
});

test('the drawing waits while the 3D face is on its way, and stays if that fails', async () => {
  const observer = Object.getOwnPropertyDescriptor(
    globalThis,
    'IntersectionObserver'
  );
  Object.defineProperty(globalThis, 'IntersectionObserver', {
    configurable: true,
    value: undefined,
  });
  Object.defineProperty(globalThis, 'WebGL2RenderingContext', {
    configurable: true,
    value: class {},
  });
  try {
    const face = thumbnail(() => Promise.reject(new Error('offline')));
    expect(face.arriving()).toBe('drawing');
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    flush();
    expect(face.arriving()).toBeNull();
    expect(face.renderer()).toBe('static');
  } finally {
    Reflect.deleteProperty(globalThis, 'WebGL2RenderingContext');
    if (observer)
      Object.defineProperty(globalThis, 'IntersectionObserver', observer);
    else Reflect.deleteProperty(globalThis, 'IntersectionObserver');
  }
});
