import { expect, test } from 'bun:test';
import { decideResourceGrant } from '@product/permissions-shared/decide-resource-grant';
import {
  PERMISSION,
  ROLE,
} from '@product/permissions-shared/permission-catalog';
import { resolveResourceRoles } from '@product/permissions-shared/resource-roles';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';

test('only a nonempty matching actor holds the target-specific puzzle roles', () => {
  assertProperty(
    'resource-specific roles',
    fc.property(
      fc.string(),
      fc.string(),
      fc.string(),
      (actor, author, player) => {
        const roles = resolveResourceRoles(actor, {
          puzzleOwnerId: author,
          puzzlePlayerId: player,
        });
        expect(roles.includes(ROLE.puzzleAuthor)).toBe(
          actor.trim().length > 0 && actor === author
        );
        expect(roles.includes(ROLE.puzzlePlayer)).toBe(
          actor.trim().length > 0 && actor === player
        );
      }
    )
  );
  expect(
    resolveResourceRoles('', { puzzleOwnerId: '', puzzlePlayerId: '' })
  ).toEqual([]);
  expect(resolveResourceRoles('alice', { spacePresence: 'host' })).toEqual([
    ROLE.spaceHost,
  ]);
  expect(
    resolveResourceRoles('alice', {
      spacePresence: 'guest',
      puzzleOwnerId: 'alice',
    })
  ).toEqual([ROLE.spaceMember, ROLE.puzzleAuthor]);
});

test('only the actor who created a game session holds its creator role', () => {
  assertProperty(
    'game session creator role',
    fc.property(fc.string(), fc.string(), (actor, creator) => {
      expect(
        resolveResourceRoles(actor, {
          gameSessionCreatorId: creator,
        }).includes(ROLE.gameSessionCreator)
      ).toBe(actor.trim().length > 0 && actor === creator);
    })
  );
});

test('a game session creator may set up and run their game, and nobody else may', () => {
  for (const key of [
    PERMISSION.gameSessionConfigure,
    PERMISSION.gameSessionInvite,
    PERMISSION.gameSessionBot,
    PERMISSION.gameSessionStart,
    PERMISSION.gameSessionCancel,
    PERMISSION.gameSessionRunLocal,
  ]) {
    expect(
      decideResourceGrant({
        actorId: 'alice',
        key,
        scope: { gameSessionCreatorId: 'alice' },
      }).allowed
    ).toBe(true);
    expect(
      decideResourceGrant({
        actorId: 'bob',
        key,
        scope: { spacePresence: 'host', gameSessionCreatorId: 'alice' },
      }).allowed
    ).toBe(false);
  }
});

test('resource grants stay with their own actor even when the room host differs', () => {
  const grants = [
    [PERMISSION.friendsCancelRequest, 'sender'],
    [PERMISSION.friendsAnswerRequest, 'recipient'],
    [PERMISSION.puzzlesEditAttempt, 'player'],
    [PERMISSION.puzzlesEditContent, 'author'],
    [PERMISSION.puzzlesPlaytestContent, 'author'],
    [PERMISSION.puzzlesPublishContent, 'author'],
    [PERMISSION.gameSessionStart, 'creator'],
  ] as const;
  const scope = {
    friendRequest: { fromUserId: 'sender', toUserId: 'recipient' },
    puzzleOwnerId: 'author',
    puzzlePlayerId: 'player',
    gameSessionCreatorId: 'creator',
    spacePresence: 'host',
  } as const;
  const actors = new Set(['visitor', ...grants.map(([, id]) => id)]);
  for (const [key, owner] of grants) {
    for (const actorId of actors) {
      expect({
        actorId,
        key,
        allowed: decideResourceGrant({ actorId, key, scope }).allowed,
      }).toEqual({ actorId, key, allowed: actorId === owner });
    }
    for (const actorId of ['', ' ', '\t']) {
      const unknown = {
        friendRequest: { fromUserId: actorId, toUserId: actorId },
        puzzleOwnerId: actorId,
        puzzlePlayerId: actorId,
        gameSessionCreatorId: actorId,
      };
      expect(
        decideResourceGrant({ actorId, key, scope: unknown }).allowed
      ).toBe(false);
    }
  }
});
