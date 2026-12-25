import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { spaceRoomTopic } from '@libs/spaces-shared-ts/space-room-topic';
import { ApplySpaceMembership } from '@libs/spaces-shared-ts/space-service-command';
import {
  spaceRoomFounded,
  spaceRoomJoined,
  spaceRoomMembershipChanged,
} from '@libs/spaces-shared-ts/space-withdrawal';
import type { KnownDefect } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { defineOutboxPassOn } from '@pkgs/outbox-shared-ts/define-consumer';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { SPACE_CHANGES } from '../src/space-changes';
import {
  SPACE_MEMBERSHIP_TARGET,
  spaceMembershipTarget,
} from '../src/space-membership-target';
import type { RoomRights } from '../src/space-rights';
import { roomRights } from '../src/space-rights';
import type { SpaceParts } from '../src/space-world';
import { PRODUCTION_PARTS } from '../src/space-world';

type RoomCommand = Parameters<RoomServicePort['send']>[2];
type Change = ReturnType<typeof ApplySpaceMembership>['payload'];
type News = ReturnType<typeof spaceRoomMembershipChanged>['payload'];

function defect(
  name: string,
  breaks: readonly string[],
  replaced: Partial<SpaceParts>
): readonly KnownDefect[] {
  const faulty = spaceMembershipTarget({ ...PRODUCTION_PARTS, ...replaced });
  return breaks.map((claim) => ({
    name,
    breaks: `space-membership.${claim}`,
    faulty,
    correct: SPACE_MEMBERSHIP_TARGET,
  }));
}

function through(
  replaced: (rooms: RoomServicePort) => Partial<RoomServicePort>
): Partial<SpaceParts> {
  return {
    register: (registry, rooms) =>
      PRODUCTION_PARTS.register(registry, { ...rooms, ...replaced(rooms) }),
  };
}

function passingOn(rewrite: (change: Change) => Change): Partial<SpaceParts> {
  const rewritten = (command: RoomCommand): RoomCommand =>
    ApplySpaceMembership.is(command)
      ? ApplySpaceMembership(rewrite(command.payload))
      : command;
  return through((rooms) => ({
    send: (topic, id, command) => rooms.send(topic, id, rewritten(command)),
    sendAndDisconnect: (topic, id, command, identity) =>
      rooms.sendAndDisconnect(topic, id, rewritten(command), identity),
  }));
}

const believesOldNews: SpaceParts['register'] = (registry, rooms) => {
  const passOn = async ({ id, spaceId, ...news }: News): Promise<void> => {
    const sent = [
      spaceRoomTopic(spaceId),
      `space-membership:${id}`,
      ApplySpaceMembership(news),
    ] as const;
    if (news.change === 'joined') await rooms.send(...sent);
    else
      await rooms.sendAndDisconnect(
        ...sent,
        news.change === 'left' ? news.memberId : null
      );
  };
  registry.register({
    id: 'spaces-room-founding',
    delivery: 'unshared',
    on: spaceRoomFounded,
    handler: (_ctx, founded) => passOn({ ...founded, change: 'joined' }),
  });
  registry.register(
    defineOutboxPassOn({
      id: 'spaces-room-join',
      on: spaceRoomJoined,
      passOn: (_ctx, joined) => passOn({ ...joined, change: 'joined' }),
    })
  );
  registry.register(
    defineOutboxPassOn({
      id: 'spaces-room-membership',
      on: spaceRoomMembershipChanged,
      passOn: (_ctx, news) => passOn(news),
    })
  );
};

const everybodyTakesPart: RoomRights = async (ctx) => [
  ...(await roomRights(ctx)),
  PERMISSION.spacesParticipate,
];

const noSecondChance: RoomRights = async (ctx) => {
  const rights = await roomRights(ctx);
  const departed = await ctx.db.query(sql<{ id: string }>`
    SELECT id FROM spaces_users
    WHERE user_id = ${ctx.actor.memberId} AND participation_revision > ${0}
  `);
  return departed.length === 0
    ? rights
    : rights.filter((right) => right !== PERMISSION.spacesParticipate);
};

export const OLD_NEWS_DEFECTS: readonly KnownDefect[] = [
  ...defect(
    'a consumer that passes on what was true when the news was written',
    ['seats-are-the-members'],
    { register: believesOldNews }
  ),
  ...defect(
    'a consumer that reads the membership but sends no revision',
    ['seats-are-the-members'],
    passingOn(({ revision: _revision, ...change }) => change)
  ),
  ...defect(
    'a consumer that sends no revision for somebody who never came in',
    ['seats-are-the-members'],
    passingOn((change) => {
      const { revision, ...unnumbered } = change;
      return revision === 0 ? unnumbered : change;
    })
  ),
];

export const DELIVERY_DEFECTS: readonly KnownDefect[] = [
  ...defect(
    'a consumer that takes a refusal for a failed call',
    ['every-change-arrives'],
    through((rooms) => ({
      sendAndDisconnect: async (...sent) => {
        const receipt = await rooms.sendAndDisconnect(...sent);
        if (!receipt.ok) throw new Error(receipt.error.type);
        return receipt;
      },
    }))
  ),
  ...defect(
    'a consumer that gives every attempt a new name',
    ['departure-is-told-once'],
    through((rooms) => {
      const attempts: string[] = [];
      return {
        sendAndDisconnect: (topic, id, command, identity) => {
          attempts.push(id);
          const attempt = `${id}:${String(attempts.length)}`;
          return rooms.sendAndDisconnect(topic, attempt, command, identity);
        },
      };
    })
  ),
];

export const PLACE_DEFECTS: readonly KnownDefect[] = [
  ...defect(
    'a removal that names the host as the one who left',
    ['host-keeps-the-seat', 'only-a-departure-ends-a-game'],
    passingOn((change) => ({
      ...change,
      memberId: change.by ?? change.memberId,
    }))
  ),
  ...defect(
    'a stop passed on as the host leaving',
    ['stopped-space-stays-empty'],
    passingOn((change) =>
      change.change === 'stopped' ? { ...change, change: 'left' } : change
    )
  ),
  ...defect(
    'an addition that brings back the old participation',
    ['database-keeps-who-is-in'],
    {
      changes: {
        ...SPACE_CHANGES,
        add: async (ctx, person) => {
          await SPACE_CHANGES.add(ctx, person);
          await ctx.tx.run(sql`
            UPDATE spaces_users SET joined = ${true}
            WHERE user_id = ${person} AND participation_revision > ${0}
          `);
        },
      },
    }
  ),
];

export const ACCESS_DEFECTS: readonly KnownDefect[] = [
  ...defect(
    'a departure that leaves the connection open',
    ['departed-lose-their-connection'],
    through((rooms) => ({
      sendAndDisconnect: (topic, id, command) => rooms.send(topic, id, command),
    }))
  ),
  ...defect(
    'a door whose second look repeats its first answer',
    ['departed-lose-their-connection'],
    { lookAgain: (first) => Promise.resolve(first) }
  ),
  ...defect('a door that lets everybody take part', ['departed-cannot-act'], {
    rights: everybodyTakesPart,
  }),
  ...defect(
    'a door that never lets a departed person take part again',
    ['members-are-let-in'],
    { rights: noSecondChance }
  ),
];

export const SPACE_DEFECTS: readonly KnownDefect[] = [
  ...OLD_NEWS_DEFECTS,
  ...DELIVERY_DEFECTS,
  ...PLACE_DEFECTS,
  ...ACCESS_DEFECTS,
];
