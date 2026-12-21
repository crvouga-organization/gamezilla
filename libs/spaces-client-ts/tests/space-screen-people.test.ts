import { describe, expect, test } from 'bun:test';
import {
  spaceScreenPeople,
  spaceScreenPresence,
} from '@libs/spaces-client-ts/space-screen-people';

describe('spaceScreenPeople', () => {
  test('host first, the viewer marked, a quiet person away, art kept', () => {
    const people = spaceScreenPeople({
      faces: [
        { id: 'ana', name: 'ana', svg: undefined },
        { id: 'bob', name: 'bob', svg: '<svg/>' },
        { id: 'cy', name: null, svg: undefined },
      ],
      hostId: 'bob',
      myId: 'ana',
      idle: new Set(['cy']),
    });
    expect(people.map((person) => person.id)).toEqual(['bob', 'ana', 'cy']);
    expect(people[0]).toMatchObject({ host: true, you: false, svg: '<svg/>' });
    expect(people[1]).toMatchObject({ you: true, host: false, name: 'ana' });
    expect(people[2]).toMatchObject({
      kind: 'person',
      name: '',
      status: 'away',
      id: 'cy',
    });
  });
});

describe('spaceScreenPresence', () => {
  test('host first, the viewer marked, active and idle flags set without portraits', () => {
    const people = spaceScreenPresence({
      faces: [
        { id: 'ana', name: 'ana' },
        { id: 'bob', name: 'bob' },
        { id: 'cy', name: null },
      ],
      hostId: 'bob',
      myId: 'ana',
      idle: new Set(['cy']),
    });
    expect(people).toEqual([
      { id: 'bob', name: 'bob', host: true, you: false, active: true },
      { id: 'ana', name: 'ana', host: false, you: true, active: true },
      { id: 'cy', name: '', host: false, you: false, active: false },
    ]);
  });
});
