import { createHash } from 'node:crypto';
import { present } from '@platform/assert-shared/present';
import { publicAnswerPath } from '@platform/sync-engine-results-shared/public-answers';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import { PUBLIC_QUESTIONS } from '@product/app-shell-shared/public-questions';
import type { Row } from '@product/command-contents-harness/database';
import { rowsOf } from '@product/command-contents-harness/database';
import { NOBODY } from '@product/command-contents-harness/people';
import {
  liveHeartbeatSchema,
  liveSessionIdSchema,
} from '@product/observatory-shared/live-session';
import * as z from 'zod';
import { fieldsOf } from './commands';
import type { Door, Visitor } from './door';
import { findingOf, isOpened, named, posts, reads } from './door';
import { LIVE_DOORS } from './live-doors';
import { uploadsOf } from './requests';
import { DEVICE_DETAILS } from './starting-point';

const NOTHING = z.strictObject({});

const AS_BEFORE = 'the person this device belonged to';

const startsTheApp: Door = {
  schema: z.strictObject({ appVersion: z.enum(['1.0', '2.0']) }),
  isPersonal: false,
  mayNoteIn: ['auth_devices', 'auth_external_accounts', 'auth_users'],
  knock: async (visitor, params) => {
    const { device, token } = visitor;
    const app_version = named(params, 'appVersion');
    const answer =
      token === null
        ? await posts(visitor, '/identity/anon/ensure', {})
        : await posts(visitor, '/identity/refresh', {
            device: { ...DEVICE_DETAILS, app_version },
          });
    if (!isOpened(answer)) return findingOf(visitor, answer);
    const person = named(JSON.parse(answer.text), 'userId');
    const isKnown = device.name === NOBODY || person === device.member;
    return findingOf(visitor, answer, isKnown ? AS_BEFORE : person);
  },
  expects: () => AS_BEFORE,
};

const health: Door = {
  schema: NOTHING,
  isPersonal: false,
  knock: async (visitor) =>
    findingOf(visitor, await reads(visitor, '/api/health')),
};

const publicQuestion = (params: unknown) =>
  present(PUBLIC_QUESTIONS[Number(named(params, 'index'))], 'a question');

const publicAnswer: Door = {
  schema: z.strictObject({
    index: z
      .number()
      .int()
      .min(0)
      .max(PUBLIC_QUESTIONS.length - 1),
  }),
  isPersonal: false,
  knock: async (visitor, params) => {
    const path = publicAnswerPath(publicQuestion(params));
    const answer = await reads(visitor, path);
    const finding = findingOf(visitor, answer);
    return answer.status === 200
      ? {
          ...finding,
          response: { status: 'ok', ...fieldsOf(JSON.parse(answer.text)) },
        }
      : finding;
  },
  sameAs: (asked) => {
    const { name: question, params } = publicQuestion(asked);
    return { question, params: assertJsonValue(params) };
  },
};

const reporterTrust: Door = {
  schema: NOTHING,
  isPersonal: false,
  knock: async (visitor) =>
    findingOf(
      visitor,
      await reads(visitor, '/api/feedback/bug-reporter-trust')
    ),
};

const uploadAt = (blobId: string): string =>
  `/api/blobs/${encodeURIComponent(blobId)}`;

const uploadState: Door = {
  schema: z.strictObject({ blobId: z.string().min(1) }),
  isPersonal: true,
  knock: async (visitor, params) =>
    findingOf(visitor, await reads(visitor, uploadAt(named(params, 'blobId')))),
};

const COMPLETE = JSON.stringify({ state: 'ready', received: [0] });

const ownId = (deviceId: string, text: string): string =>
  createHash('sha256').update(`${deviceId} ${text}`).digest('hex');

const uploads: Door = {
  schema: z.strictObject({
    blobId: z.string().min(1).max(80).optional(),
    text: z.string().min(1).max(200),
  }),
  isPersonal: true,
  mayNoteIn: ['sync_engine_blob_chunks', 'sync_engine_blobs'],
  knock: async (visitor, params) => {
    const { device, token, ask } = visitor;
    const text = named(params, 'text');
    const { blobId = ownId(device.id, text) } = fieldsOf(params);
    const sender = { id: device.id, token };
    const bytes = new TextEncoder().encode(text);
    for (const part of uploadsOf(sender, String(blobId), bytes)) {
      const answer = await ask(part);
      if (!isOpened(answer)) return findingOf(visitor, answer);
    }
    return findingOf(visitor, await reads(visitor, uploadAt(String(blobId))));
  },
  expects: () => COMPLETE,
};

const REPORTS = 'population_live_sessions';
const WHAT_IS_REPORTED = Object.keys(liveHeartbeatSchema.shape);

const reportIn = (value: unknown): string =>
  JSON.stringify(WHAT_IS_REPORTED.map((name) => fieldsOf(value)[name] ?? null));

function reportOf({ stage, device }: Visitor): Row | undefined {
  return [...rowsOf(stage.place.database, REPORTS).values()].find(
    (row) => row['device_id'] === device.id && row['deleted_at'] === null
  );
}

const NOT_ONLINE = 'is not online';

const saysWhereItIs: Door = {
  schema: liveHeartbeatSchema,
  isPersonal: true,
  mayNoteIn: [REPORTS],
  knock: async (visitor, params) => {
    const answer = await posts(visitor, '/observatory-live/heartbeat', params);
    const report = reportOf(visitor);
    const shown = report === undefined ? NOT_ONLINE : reportIn(report);
    return findingOf(visitor, answer, shown);
  },
  expects: reportIn,
};

const saysGoodbye: Door = {
  schema: z.strictObject({}),
  isPersonal: true,
  mayNoteIn: [REPORTS],
  knock: async (visitor, params) => {
    const answer = await posts(visitor, '/observatory-live/end', params);
    const report = reportOf(visitor);
    const shown = report === undefined ? NOT_ONLINE : reportIn(report);
    return findingOf(visitor, answer, shown);
  },
  expects: () => NOT_ONLINE,
};

const watchesSomebody: Door = {
  schema: z.strictObject({ liveSessionId: liveSessionIdSchema }),
  isPersonal: true,
  knock: async (visitor, params) => {
    const sessionId = named(params, 'liveSessionId');
    return findingOf(
      visitor,
      await posts(visitor, '/observatory-live/watch', { sessionId })
    );
  },
};

const OBSERVATORY_DOORS: readonly (readonly [string, Door])[] = [
  ['saysWhereItIs', saysWhereItIs],
  ['saysGoodbye', saysGoodbye],
  ['watchesSomebody', watchesSomebody],
];

const watchMatch: Door = {
  schema: z.strictObject({
    multiplayerGameId: z.string().min(1).max(256),
    spaceId: z.string().min(1).max(256),
  }),
  isPersonal: true,
  knock: async (visitor, params) => {
    const query = new URLSearchParams({
      game: named(params, 'multiplayerGameId'),
      space: named(params, 'spaceId'),
    }).toString();
    return findingOf(
      visitor,
      await reads(visitor, `/api/watch-match?${query}`)
    );
  },
};

export const DOORS: ReadonlyMap<string, Door> = new Map([
  ...LIVE_DOORS,
  ...OBSERVATORY_DOORS,
  ['startsTheApp', startsTheApp],
  ['health', health],
  ['publicAnswer', publicAnswer],
  ['reporterTrust', reporterTrust],
  ['uploadState', uploadState],
  ['uploads', uploads],
  ['watchMatch', watchMatch],
]);

export const doorNamed = (name: string): Door =>
  present(DOORS.get(name), `a door named ${name}`);
