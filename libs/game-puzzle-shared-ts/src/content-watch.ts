import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import type { GameCommandContext } from '@libs/spaces-shared-ts/game';
import { GameScreenShown, GameSelected } from '@libs/spaces-shared-ts/games';
import { SpaceEnded } from '@libs/spaces-shared-ts/space-log-messages';
import { createAttrNamespace } from '@pkgs/attribute-shared-ts/attribute';
import {
  createMessageNamespace,
  isPlainRecord,
  type Message,
} from '@pkgs/message-shared-ts/message';
import { createMessageRouter } from '@pkgs/message-shared-ts/router';
import type { HandleResult, RoomState } from '@pkgs/room-root-shared-ts/types';

export type WatchedContentPack = {
  readonly title: string;
  readonly position: number;
  readonly total: number;
};

export type WatchedContentAttempt = {
  readonly game: string;
  readonly attemptId: string;
  readonly sourceId: string;
  readonly packRevisionId: string | null;
  readonly positionId: string;
  readonly definition: string;
  readonly state: string;
  readonly title: string;
  readonly difficulty: string;
  readonly description: string;
  readonly complete: boolean;
  readonly packComplete: boolean;
  readonly playtest: boolean;
  readonly hintsUsed: number;
  readonly pack: WatchedContentPack | null;
};

const GAME_KEY = /^[a-z][a-z0-9-]{0,63}$/;
const ID_LIMIT = 160;
const SHORT_TEXT_LIMIT = 256;
const DESCRIPTION_LIMIT = 4096;
const BOARD_TEXT_LIMIT = 65_536;

const CONTENT_PLAY_SCREENS: ReadonlySet<string> = new Set([
  'puzzle-packs-home',
  'puzzle-build-home',
]);

function isGameKey(value: unknown): value is string {
  return typeof value === 'string' && GAME_KEY.test(value);
}

function isNonEmptyBounded(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= limit;
}

function isBoundedString(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.length <= limit;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

function isWatchedContentPack(value: unknown): value is WatchedContentPack {
  return (
    isPlainRecord(value) &&
    isBoundedString(value['title'], SHORT_TEXT_LIMIT) &&
    isPositiveInt(value['position']) &&
    isPositiveInt(value['total'])
  );
}

function isWatchedContentAttempt(
  value: unknown
): value is WatchedContentAttempt {
  return (
    isPlainRecord(value) &&
    isGameKey(value['game']) &&
    isNonEmptyBounded(value['attemptId'], ID_LIMIT) &&
    isNonEmptyBounded(value['sourceId'], ID_LIMIT) &&
    (value['packRevisionId'] === null ||
      isNonEmptyBounded(value['packRevisionId'], ID_LIMIT)) &&
    isNonEmptyBounded(value['positionId'], ID_LIMIT) &&
    isBoundedString(value['definition'], BOARD_TEXT_LIMIT) &&
    isBoundedString(value['state'], BOARD_TEXT_LIMIT) &&
    isBoundedString(value['title'], SHORT_TEXT_LIMIT) &&
    isBoundedString(value['difficulty'], SHORT_TEXT_LIMIT) &&
    isBoundedString(value['description'], DESCRIPTION_LIMIT) &&
    typeof value['complete'] === 'boolean' &&
    typeof value['packComplete'] === 'boolean' &&
    typeof value['playtest'] === 'boolean' &&
    isNonNegativeInt(value['hintsUsed']) &&
    (value['pack'] === null || isWatchedContentPack(value['pack']))
  );
}

function readWatchedContentAttempt(
  value: unknown
): WatchedContentAttempt | null {
  return isWatchedContentAttempt(value) ? value : null;
}

export function sameWatchedContentAttempt(
  a: WatchedContentAttempt | null,
  b: WatchedContentAttempt | null
): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return (
    a.game === b.game &&
    a.attemptId === b.attemptId &&
    a.sourceId === b.sourceId &&
    a.packRevisionId === b.packRevisionId &&
    a.positionId === b.positionId &&
    a.definition === b.definition &&
    a.state === b.state &&
    a.title === b.title &&
    a.difficulty === b.difficulty &&
    a.description === b.description &&
    a.complete === b.complete &&
    a.packComplete === b.packComplete &&
    a.playtest === b.playtest &&
    a.hintsUsed === b.hintsUsed &&
    a.pack?.title === b.pack?.title &&
    a.pack?.position === b.pack?.position &&
    a.pack?.total === b.pack?.total
  );
}

const watchNs = createAttrNamespace('puzzle-content', 'watch');

export const ContentWatchAttr = {
  active: watchNs.jsonOrNull('active', readWatchedContentAttempt),
} as const;

export type PublishContentAttemptPayload = {
  readonly attempt: WatchedContentAttempt;
};

export type ClearContentAttemptPayload = {
  readonly game?: string | undefined;
};

function validatePublishPayload(
  payload: unknown
): payload is PublishContentAttemptPayload {
  return isPlainRecord(payload) && isWatchedContentAttempt(payload['attempt']);
}

function validateClearPayload(
  payload: unknown
): payload is ClearContentAttemptPayload {
  return (
    isPlainRecord(payload) &&
    (payload['game'] === undefined || isGameKey(payload['game']))
  );
}

function validateEmptyPayload(
  payload: unknown
): payload is Record<string, never> {
  return isPlainRecord(payload);
}

export const contentWatchCmdNs = createMessageNamespace('content-watch-cmd');
export const PublishContentAttempt = contentWatchCmdNs(
  'publish',
  validatePublishPayload
);
export const ClearContentAttempt = contentWatchCmdNs(
  'clear',
  validateClearPayload
);

export const contentWatchEvtNs = createMessageNamespace('content-watch-evt');
export const ContentAttemptPublished = contentWatchEvtNs(
  'published',
  validatePublishPayload
);
export const ContentAttemptCleared = contentWatchEvtNs(
  'cleared',
  validateEmptyPayload
);

export const contentWatchCommandRouter = createMessageRouter<
  RoomState,
  GameCommandContext,
  HandleResult
>(contentWatchCmdNs)
  .on(PublishContentAttempt, (state, _ctx, cmd) =>
    sameWatchedContentAttempt(
      ContentWatchAttr.active.from(state),
      cmd.payload.attempt
    )
      ? { ok: true, events: [] }
      : {
          ok: true,
          events: [ContentAttemptPublished({ attempt: cmd.payload.attempt })],
        }
  )
  .on(ClearContentAttempt, (state, _ctx, cmd) => {
    const active = ContentWatchAttr.active.from(state);
    if (
      active === null ||
      (cmd.payload.game !== undefined && active.game !== cmd.payload.game)
    )
      return { ok: true, events: [] };
    return { ok: true, events: [ContentAttemptCleared({})] };
  });

export const contentWatchEventReducer = createMessageRouter<
  RoomState,
  void,
  RoomState
>(contentWatchEvtNs)
  .on(ContentAttemptPublished, (state, _ctx, ev) => ({
    ...state,
    ...ContentWatchAttr.active(ev.payload.attempt),
  }))
  .on(ContentAttemptCleared, (state) => ({
    ...state,
    ...ContentWatchAttr.active(null),
  }));

export function contentWatchCommandPermission(message: Message) {
  if (!contentWatchCmdNs.owns(message)) return null;
  return {
    key: PERMISSION.spacesLeadPuzzle,
    reason: 'only the host leads the puzzle',
  };
}

export function reactContentWatchToSpaceEvent(
  state: RoomState,
  _ctx: GameCommandContext,
  event: Message
): HandleResult | null {
  const active = ContentWatchAttr.active.from(state);
  if (active === null) return null;
  if (SpaceEnded.is(event))
    return { ok: true, events: [ContentAttemptCleared({})] };
  if (GameSelected.is(event) && event.payload.game !== active.game)
    return { ok: true, events: [ContentAttemptCleared({})] };
  if (
    GameScreenShown.is(event) &&
    !CONTENT_PLAY_SCREENS.has(event.payload.screen)
  )
    return { ok: true, events: [ContentAttemptCleared({})] };
  return null;
}
