import { describe, expect, it } from 'bun:test';

import {
  isSpaceMiniplayerHidden,
  resolveMiniplayerMode,
} from '@libs/spaces-client-ts/space-miniplayer-layout';

describe('isSpaceMiniplayerHidden', () => {
  it('hides when there are no active spaces', () => {
    expect(isSpaceMiniplayerHidden({ activeSpaceCount: 0 })).toBe(true);
  });

  it('hides on the Spaces lobby route even with active spaces', () => {
    expect(
      isSpaceMiniplayerHidden({ activeSpaceCount: 1, pathname: '/' })
    ).toBe(true);
    expect(
      isSpaceMiniplayerHidden({ activeSpaceCount: 2, pathname: '/' })
    ).toBe(true);
  });

  it('shows with at least one active space outside the Spaces lobby', () => {
    expect(isSpaceMiniplayerHidden({ activeSpaceCount: 1 })).toBe(false);
    expect(isSpaceMiniplayerHidden({ activeSpaceCount: 2 })).toBe(false);
    expect(
      isSpaceMiniplayerHidden({ activeSpaceCount: 1, pathname: '/profile' })
    ).toBe(false);
  });
});

describe('resolveMiniplayerMode', () => {
  it('returns hidden for an empty list', () => {
    expect(resolveMiniplayerMode([])).toEqual({
      mode: 'hidden',
      spaceIds: [],
    });
  });

  it('returns hidden on the Spaces lobby route', () => {
    expect(resolveMiniplayerMode(['a'], { pathname: '/' })).toEqual({
      mode: 'hidden',
      spaceIds: [],
    });
    expect(resolveMiniplayerMode(['a', 'b'], { pathname: '/' })).toEqual({
      mode: 'hidden',
      spaceIds: [],
    });
  });

  it('returns single for one space', () => {
    expect(resolveMiniplayerMode(['a'])).toEqual({
      mode: 'single',
      spaceIds: ['a'],
      primarySpaceId: 'a',
    });
    expect(resolveMiniplayerMode(['a'], { pathname: '/search' })).toEqual({
      mode: 'single',
      spaceIds: ['a'],
      primarySpaceId: 'a',
    });
  });

  it('returns stack for two or more spaces', () => {
    expect(resolveMiniplayerMode(['a', 'b', 'c'])).toEqual({
      mode: 'stack',
      spaceIds: ['a', 'b', 'c'],
      primarySpaceId: 'a',
    });
    expect(
      resolveMiniplayerMode(['a', 'b'], { pathname: '/notifications' })
    ).toEqual({
      mode: 'stack',
      spaceIds: ['a', 'b'],
      primarySpaceId: 'a',
    });
  });
});
