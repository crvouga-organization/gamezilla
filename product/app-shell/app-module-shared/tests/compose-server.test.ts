import { describe, expect, test } from 'bun:test';
import { createInMemorySqlClient } from '@platform/sql-client-shared/impl-in-memory';
import { composeSubServers } from '@product/app-module-shared/compose-server';
import {
  defineSubServer,
  type RoomGrantsCtx,
  type SubServer,
} from '@product/app-module-shared/server';

const ctx: RoomGrantsCtx = {
  db: createInMemorySqlClient(),
  topic: 'spaces:test',
  actor: { memberId: 'member-1', deviceId: 'device-1', accountId: null },
  nowMs: 0,
};

function server(name: string, grant: string): SubServer {
  return defineSubServer({
    name,
    roomGrants: () => Promise.resolve([grant]),
  });
}

describe('composeSubServers', () => {
  test('a flat pair keeps list order and unions room grants', async () => {
    const folded = composeSubServers([
      server('widget', 'widget-grant'),
      server('gadget', 'gadget-grant'),
    ]);
    expect(folded.subNames).toEqual(['widget', 'gadget']);
    expect(await folded.roomGrants(ctx)).toEqual([
      'gadget-grant',
      'widget-grant',
    ]);
  });

  test('a parent fold includes the child grant and excludes the sibling', async () => {
    const child = server('child', 'child-grant');
    const sibling = server('sibling', 'sibling-grant');
    const parent = defineSubServer({
      name: 'parent',
      roomGrants: () => Promise.resolve(['parent-grant']),
      subs: [child],
    });
    const folded = composeSubServers([parent]);
    expect(folded.subNames).toEqual(['parent', 'child']);
    expect(await folded.roomGrants(ctx)).toEqual([
      'child-grant',
      'parent-grant',
    ]);
    const withSibling = composeSubServers([parent, sibling]);
    expect(withSibling.subNames).toEqual(['parent', 'child', 'sibling']);
    expect(await withSibling.roomGrants(ctx)).toContain('sibling-grant');
  });

  test('a room has ended when any server that knows it says so', async () => {
    const ending = (name: string, ended: boolean): SubServer =>
      defineSubServer({ name, roomEnded: () => Promise.resolve(ended) });
    const silent = server('silent', 'grant');
    expect(await composeSubServers([silent]).roomEnded(ctx)).toBe(false);
    expect(
      await composeSubServers([silent, ending('live', false)]).roomEnded(ctx)
    ).toBe(false);
    const parent = defineSubServer({
      name: 'parent',
      subs: [ending('stopped', true)],
    });
    expect(
      await composeSubServers([ending('live', false), parent]).roomEnded(ctx)
    ).toBe(true);
  });

  test('a repeated name fails and a walk that re-enters a node fails', () => {
    expect(() =>
      composeSubServers([server('twin', 'a'), server('twin', 'b')])
    ).toThrow(/duplicate sub 'twin'/);
    const loop: SubServer = defineSubServer({
      name: 'loop',
      get subs() {
        return [loop];
      },
    });
    expect(() => composeSubServers([loop])).toThrow(/re-enters 'loop'/);
  });
});
