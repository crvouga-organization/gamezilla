import { expect } from 'bun:test';
import {
  numberlinkDefinitionUnchanged,
  numberlinkEmpty,
  numberlinkGaps,
  numberlinkPairConnected,
  numberlinkPath,
  numberlinkPathsUnchanged,
  numberlinkRefusal,
  numberlinkStatus,
  pathHint,
} from '@product/numberlink-harness/numberlink-observations';
import {
  clearNumberlink,
  drawNumberlinkPath,
  openNumberlink,
  removeNumberlinkPath,
} from '@product/numberlink-harness/numberlink-system';
import { Given, Then, When } from './world';

Given('Alice has the Numberlink puzzle {string}', async (w, name: string) => {
  await w.s.apply(openNumberlink, name);
});

Given(
  'Alice has drawn Numberlink pair {string} through {string}',
  async (w, label: string, path: string) => {
    await w.s.apply(drawNumberlinkPath, label, path);
    expect(await w.s.read(numberlinkRefusal)).toBeNull();
  }
);

When('Alice follows the Numberlink hint', async (w) => {
  const hint = await w.s.read(pathHint);
  if (!hint) throw new Error('Expected a path to draw');
  await w.s.apply(drawNumberlinkPath, hint.label, hint.path);
  expect(await w.s.read(numberlinkRefusal)).toBeNull();
});

Then('Numberlink offers no more hints', async (w) => {
  expect(await w.s.read(pathHint)).toBeNull();
});

Then(
  'the Numberlink check finds {int} gaps starting at {word} and suggests redrawing only pair {string}',
  async (w, remaining: number, cell: string, redraw: string) => {
    expect(await w.s.read(numberlinkGaps)).toMatchObject({
      cell,
      remaining,
      redraw: { label: redraw },
    });
  }
);

Then(
  'the Numberlink check names the gap at {word} without promising a single redraw',
  async (w, cell: string) => {
    expect(await w.s.read(numberlinkGaps)).toMatchObject({
      cell,
      redraw: null,
    });
  }
);

When(
  'Alice draws Numberlink pair {string} through {string}',
  async (w, label: string, path: string) => {
    await w.s.apply(drawNumberlinkPath, label, path);
  }
);

When('Alice removes Numberlink path {string}', async (w, label: string) => {
  await w.s.apply(removeNumberlinkPath, label);
});

When('Alice clears the Numberlink board', async (w) => {
  await w.s.apply(clearNumberlink);
});

Then('Numberlink pair {string} is connected', async (w, label: string) => {
  expect(await w.s.read(numberlinkPairConnected, label)).toBe(true);
});

Then(
  'Numberlink pair {string} has the path {string}',
  async (w, label: string, path: string) => {
    expect(await w.s.read(numberlinkPath, label)).toBe(path);
  }
);

Then('Numberlink pair {string} has no path', async (w, label: string) => {
  expect(await w.s.read(numberlinkPath, label)).toBeNull();
});

Then('Numberlink is complete', async (w) => {
  expect((await w.s.read(numberlinkStatus)).complete).toBe(true);
});

Then('Numberlink is unfinished', async (w) => {
  expect((await w.s.read(numberlinkStatus)).complete).toBe(false);
});

Then('Numberlink is unfinished because cells remain uncovered', async (w) => {
  const status = await w.s.read(numberlinkStatus);
  expect(status.complete).toBe(false);
  expect(status.pairsConnected).toBe(status.pairsTotal);
  expect(status.uncovered).toBeGreaterThan(0);
});

Then('the Numberlink paths are unchanged', async (w) => {
  expect(await w.s.read(numberlinkPathsUnchanged)).toBe(true);
});

Then('every Numberlink path is removed', async (w) => {
  expect(await w.s.read(numberlinkEmpty)).toBe(true);
});

Then('the Numberlink endpoints and coverage are unchanged', async (w) => {
  expect(await w.s.read(numberlinkDefinitionUnchanged)).toBe(true);
});

Then(
  'Alice is told to start the Numberlink path at a matching endpoint',
  async (w) => {
    expect(await w.s.read(numberlinkRefusal)).toBe('start_at_endpoint');
  }
);

Then(
  'Alice is told to join neighboring Numberlink cells horizontally or vertically',
  async (w) => {
    expect(await w.s.read(numberlinkRefusal)).toBe('path_gap');
  }
);

Then('Alice is told a Numberlink path cannot revisit a cell', async (w) => {
  expect(await w.s.read(numberlinkRefusal)).toBe('path_collision');
});

Then(
  'Alice is told that Numberlink endpoint belongs to another pair',
  async (w) => {
    expect(await w.s.read(numberlinkRefusal)).toBe('other_endpoint');
  }
);

Then(
  'Alice is told to stop the Numberlink path at its matching endpoint',
  async (w) => {
    expect(await w.s.read(numberlinkRefusal)).toBe('past_endpoint');
  }
);
