import { expect, test } from 'bun:test';
import { anatomy } from '../src/anatomy';
import { NEUTRAL_DINOSAUR as base, type DinosaurParts } from '../src/catalog';
import { costume } from '../src/costume';
import { presenter } from '../src/display';
import { face } from '../src/face';
import { frameBudget, quality } from '../src/motion';
import { performanceFrame } from '../src/performance';
import { Sculpture } from '../src/sculpture';

function model(patch: Partial<DinosaurParts>, happy = false) {
  const s = new Sculpture({ ...base, ...patch }, happy);
  anatomy(s);
  face(s);
  costume(s);
  return s;
}
function checkMesh(s: Sculpture) {
  const count = s.vertices.length / 11;
  expect(Number.isInteger(count)).toBe(true);
  expect(s.vertices.every(Number.isFinite)).toBe(true);
  expect(s.indices.length % 3).toBe(0);
  expect(
    s.indices.every(
      (index) => index >= 0 && index < count && Number.isInteger(index)
    )
  ).toBe(true);
}
test('each dinosaur produces a distinct, finite indexed mesh in every style', () => {
  const styles = ['soft', 'classic', 'bold'] as const;
  const speciesList = [
    'rex',
    'brontosaurus',
    'triceratops',
    'stegosaurus',
    'raptor',
    'dragon',
  ] as const;
  for (const style of styles) {
    const shapes = new Set<number>();
    for (const species of speciesList) {
      const s = model({ style, species });
      checkMesh(s);
      shapes.add(Bun.hash.crc32(new Float32Array(s.vertices)));
    }
    expect(shapes.size).toBe(speciesList.length);
  }
});
test('wardrobe, expressions and touch reactions stay in the same coordinate system', () => {
  const hats = [
    'cap',
    'flower',
    'party',
    'crown',
    'beanie',
    'sprout',
    'horns',
  ] as const;
  const charms = ['die', 'balloon', 'leaf', 'star', 'heart'] as const;
  const collars = ['bell', 'bow', 'scarf', 'armor', 'bandana'] as const;
  const markings = ['heartPatch', 'stars', 'dots', 'stripes', 'scars'] as const;
  const baseline = model({}).indices.length;
  for (const hat of hats) checkMesh(model({ hat }));
  for (const toy of charms) checkMesh(model({ toy, expression: 'wink' }));
  for (const neck of collars) checkMesh(model({ neck, expression: 'sleepy' }));
  for (const mark of markings)
    checkMesh(model({ markings: mark, expression: 'happy' }));
  const reaction = model({}, true);
  checkMesh(reaction);
  expect(reaction.indices.length).not.toBe(baseline);
});

test('a greeting takes a step before the reply and both return to rest', () => {
  const greeting = { action: 'hello', facing: 0.98 } as const;
  const reply = { action: 'wave', facing: -0.98, delay: 0.64 } as const;
  expect(performanceFrame(base, greeting, 0, 0.4).step[0]).toBeGreaterThan(0);
  expect(performanceFrame(base, reply, 0, 0.4).pose[0]).toBe(0);
  expect(performanceFrame(base, reply, 0, 1).pose[0]).toBeGreaterThan(0);
  expect(performanceFrame(base, greeting, 0, 4).step).toEqual([0, 0, 0, 0]);
});
test('a duet has a shared beat, mirrored turns and individual breathing', () => {
  const a = performanceFrame(base, { action: 'play', facing: 1 }, 2, 1);
  const b = performanceFrame(
    { ...base, personality: 'sleepy' },
    { action: 'play', facing: -1 },
    2,
    1
  );
  expect(a.pose).toEqual(b.pose);
  expect(a.spin).toBe(-b.spin);
  expect(b.head[0]).toBeLessThan(a.head[0]);
});
test('extreme feature settings still yield finite, distinct meshes', () => {
  const sizes = new Set<number>();
  for (const k of [-4, 0, 4]) {
    const s = model({
      species: 'triceratops',
      features: {
        eyeSize: k,
        eyeGap: k,
        eyeHeight: k,
        eyeTilt: k,
        browAngle: k,
        browHeight: k,
        snoutWidth: k,
        snoutHeight: k,
        snoutLength: k,
        hornSize: k,
        crestSize: k,
        tailLength: k,
        headSize: k,
        build: k,
      },
    });
    checkMesh(s);
    sizes.add(Bun.hash.crc32(new Float32Array(s.vertices)));
  }
  expect(sizes.size).toBe(3);
});

test('identical dinosaurs show initiative and hesitation by temperament alone', () => {
  const frame = (
    personality: DinosaurParts['personality'],
    other: DinosaurParts['personality'],
    t: number,
    repeat = 0
  ) =>
    performanceFrame(
      { ...base, personality },
      {
        other,
        action: 'idle',
        encounter: 'ambient',
        facing: personality === 'shy' ? -1 : 1,
        repeat,
      },
      t,
      t
    );
  const curious = frame('curious', 'shy', 1.25);
  const shy = frame('shy', 'curious', 1.25);
  expect(curious.step[1]).toBeGreaterThan(0.2);
  expect(shy.step[1]).toBe(0);
  expect(curious.pose[0]).toBeGreaterThan(0);
  expect(shy.pose[0]).toBe(0);
  expect(frame('shy', 'curious', 3).pose[0]).toBeGreaterThan(0);
  expect(frame('bouncy', 'shy', 1.35).pose[3]).toBeGreaterThan(0);
  expect(frame('shy', 'curious', 3, 3).pose[0]).toBeLessThan(
    frame('shy', 'curious', 3).pose[0]
  );
  expect(frame('curious', 'shy', 6.8).step).toEqual([0, 0, 0, 0]);
});
test('resetting an idle view turns the pet, so the tap is visible', () => {
  const before = performanceFrame(base, { action: 'idle', turn: 0 }, 0, 0);
  const after = performanceFrame(base, { action: 'idle', turn: 1 }, 0, 0);
  expect(after.spin).not.toBe(before.spin);
  expect(performanceFrame(base, { action: 'idle', turn: 1 }, 0, 0).spin).toBe(
    after.spin
  );
});
test('a pending invitation never performs the requested move or assumes an answer', () => {
  const cue = { action: 'dance', other: 'bouncy', facing: -1 } as const;
  expect(
    performanceFrame(base, { ...cue, encounter: 'asked' }, 1, 1).pose
  ).toEqual([0, 0, 0, 0]);
  expect(
    performanceFrame(base, { ...cue, encounter: 'playing' }, 1, 1).pose[1]
  ).toBeGreaterThan(0);
  expect(
    performanceFrame(base, { ...cue, encounter: 'declined' }, 1, 1).pose
  ).toEqual([0, 0, 0, 0]);
});

test('unknown capabilities keep 3D available and constrained devices skip it or scale down', () => {
  expect(quality({})).toBe('full');
  expect(quality({ hardwareConcurrency: 0, deviceMemory: 0 })).toBe('full');
  expect(quality({ hardwareConcurrency: 12, deviceMemory: 2 })).toBe('flat');
  expect(quality({ hardwareConcurrency: 1 })).toBe('flat');
  expect(quality({ connection: { saveData: true } })).toBe('flat');
  expect(quality({ hardwareConcurrency: 4 })).toBe('light');
  expect(quality({ deviceMemory: 4 })).toBe('light');
  expect(quality({ deviceMemory: 8 }, 'flat')).toBe('flat');
  expect(quality({ deviceMemory: 1 }, 'retry')).toBe('light');
});

test('a temporary GPU stall recovers but sustained delays slow and then retire 3D', () => {
  const budget = frameBudget('full');
  expect(frameBudget('light').interval()).toBeGreaterThan(budget.interval());
  expect(budget.presented(200)).toBe(true);
  expect(budget.presented(10)).toBe(true);
  for (let n = 0; n < 5; n++) expect(budget.presented(180)).toBe(true);
  expect(budget.interval()).toBe(100);
  expect(budget.presented(150)).toBe(false);
});

function delayedDisplay(opened?: Promise<void>) {
  const calls: (string | number)[] = [];
  const first = Promise.withResolvers<boolean>();
  const stage = {
    sculpt(look: DinosaurParts) {
      calls.push(look.body);
    },
    draw(yaw: number) {
      calls.push(yaw);
    },
    dispose() {
      calls.push('dispose');
    },
  };
  const screen = presenter(
    stage,
    () => first.promise,
    () => {
      calls.push('lost');
    },
    opened
  );
  return { calls, screen, first };
}

test('a busy GPU coalesces slider edits, camera changes and poses to the newest frame', async () => {
  const { calls, screen, first } = delayedDisplay();
  screen.sculpt(base, false);
  screen.draw(1, 0);
  screen.sculpt({ ...base, body: 'berry' }, false);
  screen.draw(2, 0);
  screen.sculpt({ ...base, body: 'mint' }, true);
  screen.draw(3, 0);
  expect(calls).toEqual(['stone', 1]);
  first.resolve(true);
  await first.promise;
  expect(calls).toEqual(['stone', 1, 'mint', 3]);
  screen.dispose();
});

// regression: first-pet-freezes-opening-screen
test('the first pet is shaped in a later turn than the one that compiles its shaders', async () => {
  const opened = Promise.withResolvers<undefined>();
  const { calls, screen } = delayedDisplay(opened.promise);
  screen.sculpt(base, false);
  screen.draw(1, 0);
  screen.sculpt({ ...base, body: 'mint' }, false);
  screen.draw(2, 0);
  expect(calls).toEqual([]);
  opened.resolve(undefined);
  await opened.promise;
  expect(calls).toEqual(['mint', 2]);
  screen.dispose();
});

test('a pet that leaves before its first turn is never shaped', async () => {
  const opened = Promise.withResolvers<undefined>();
  const { calls, screen } = delayedDisplay(opened.promise);
  screen.sculpt(base, false);
  screen.draw(1, 0);
  screen.dispose();
  opened.resolve(undefined);
  await opened.promise;
  expect(calls).toEqual(['dispose']);
});

test('a late frame cannot paint or report a failure after leaving the screen', async () => {
  const { calls, screen, first } = delayedDisplay();
  screen.draw(1, 0);
  screen.draw(2, 0);
  screen.dispose();
  first.resolve(false);
  await first.promise;
  expect(calls).toEqual([1, 'dispose']);
});

test('a failed readback switches to artwork without draining queued frames', async () => {
  const { calls, screen, first } = delayedDisplay();
  screen.draw(1, 0);
  screen.draw(2, 0);
  first.resolve(false);
  await first.promise;
  expect(calls).toEqual([1, 'lost']);
  screen.dispose();
});
