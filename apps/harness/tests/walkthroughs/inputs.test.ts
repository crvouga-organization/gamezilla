import { expect, test } from 'bun:test';
import {
  type InputMark,
  inputs,
} from '@platform/experience-harness/input-contracts';
import { annotations, project } from '@platform/experience-harness/inputs';

const canvas = { width: 1280, height: 720, offset: 1.25 };
const press: InputMark = {
  kind: 'press',
  actor: 'B',
  at: 2,
  x: 450,
  y: 180,
  width: 1920,
  height: 1080,
  w: 0,
  h: 0,
};

test('a press is projected into the correct frame of its actor video', () => {
  const p = project(press, canvas);
  expect(p).toMatchObject({ at: 3.25, x: 300, y: 120 });
  const script = annotations([press], canvas);
  expect(script).toContain('Dialogue: 2,0:00:03.25,0:00:03.84');
  expect(script).toContain('\\pos(300,120)');
  expect(script).toContain('\\move(300,120,300,120');
});
test('smaller viewports remain top-left aligned when the browser pads the recording', () => {
  expect(project({ ...press, width: 600, height: 450 }, canvas)).toMatchObject({
    x: 450,
    y: 180,
  });
  expect(
    project({ ...press, width: 800, height: 1440, w: 90, h: 120 }, canvas)
  ).toMatchObject({ x: 225, y: 90, w: 45, h: 60 });
});
test('glide between actual targets, follow drag samples, then stop at release', () => {
  const script = annotations(
    [
      press,
      { ...press, at: 3, x: 600 },
      { ...press, kind: 'drag', x: 750, at: 3.2 },
      { ...press, kind: 'release', x: 900, at: 3.3 },
    ],
    canvas
  );
  expect(script).toContain('\\move(300,120,400,120');
  expect(script).toContain('\\move(400,120,500,120,0,200)');
  expect(script).toContain('\\move(500,120,600,120,0,100)');
  expect(script.match(/Dialogue: 2,/g)).toHaveLength(2);
});
test('touch and wheel get a visible pulse, idle observers have no cues', () => {
  expect(annotations([], canvas)).not.toContain('Dialogue:');
  for (const kind of ['wheel', 'tap'] as const) {
    const script = annotations([{ ...press, kind }], canvas);
    expect(script).toContain('\\pos(300,120)');
    expect(script).toContain('\\t(0,325,');
  }
});
test('focused controls are outlined without recording values, selectors or keystrokes', () => {
  const events = inputs.parse({
    schema: 1,
    events: [
      {
        ...press,
        kind: 'focus',
        w: 300,
        h: 60,
        value: 'private',
        key: 'secret',
        selector: '#email',
      },
    ],
  }).events;
  expect(events).toEqual([{ ...press, kind: 'focus', w: 300, h: 60 }]);
  const script = annotations(events, canvas);
  expect(script).toContain('206 0 206 46 0 46');
  expect(script).not.toContain('\\move');
  expect(script).not.toContain('private');
});
