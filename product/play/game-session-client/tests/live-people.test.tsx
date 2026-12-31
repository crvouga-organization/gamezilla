import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import {
  FrameDrawOfferLine,
  FrameStageConditionLine,
} from '@product/game-session-client/game-frame-status-view';
import { FrameSeatChipView } from '@product/game-session-client/game-frame-table-view';
import { LIVE_PEOPLE } from '@product/game-session-client/live-people';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { cleanup, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { playSeat } from './frame-fixture';
import { readingFrom } from './history-sql';

afterEach(cleanup);

const KIWI = { person: 'kiwi-id', plainName: 'an older name' };

async function mount(shown: () => JSX.Element) {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await db.run(
    sql`CREATE TABLE profile (id TEXT PRIMARY KEY, created_at TEXT, username TEXT, username_changed_at TEXT, avatar_config TEXT, account_kind TEXT, deleted_at TEXT)`
  );
  await db.run(
    sql`INSERT INTO profile (id, username, account_kind) VALUES (${KIWI.person}, 'BrightKiwi505', 'account')`
  );
  const device = readingFrom(db);
  const time = createHarnessClock();
  renderWithI18n(() => (
    <SyncEngineProvider value={device.engine}>
      <ModerationProvider rules={shippedModerationRules()}>
        <ClockProvider clock={time.clock} timers={time.timers}>
          <TaskContext scope="content">{shown()}</TaskContext>
        </ClockProvider>
      </ModerationProvider>
    </SyncEngineProvider>
  ));
  await device.settled();
  await db.disconnect();
}

function ownType(words: Element): string[] {
  const found: string[] = [];
  let at = screen.getByText('BrightKiwi505');
  for (let depth = 0; depth < 20 && at !== words; depth++) {
    const type = /\btext[A-Z]\w*/.exec(at.className)?.[0];
    if (at.tagName !== 'SPAN') found.push(at.tagName);
    if (type !== undefined) found.push(type);
    at = at.parentElement ?? at;
  }
  return found;
}

// regression: names-of-people-break-the-line-in-games
test('who offers a draw or is away is named inside the sentence, in the type of the sentence', async () => {
  await mount(() => (
    <FrameDrawOfferLine
      play={{ ...FRAME_NO_PLAY, canAnswerDraw: true, drawOfferer: KIWI }}
      people={LIVE_PEOPLE}
    />
  ));
  const offer = screen.getByText('offered you a draw.', { exact: false });
  expect(offer.textContent).toBe('BrightKiwi505 offered you a draw.');
  expect(ownType(offer)).toEqual([]);
  cleanup();
  await mount(() => (
    <FrameStageConditionLine
      stopped={false}
      connection="online"
      play={{ ...FRAME_NO_PLAY, away: { ...KIWI, twoSided: false } }}
      people={LIVE_PEOPLE}
    />
  ));
  const away = screen.getByText('is away.', { exact: false });
  expect(away.textContent).toBe('BrightKiwi505 is away.');
  expect(ownType(away)).toEqual([]);
});

test('a person on a player card is named in the type of the card, as a bot is', async () => {
  const seat = playSeat('white', 'kiwi');
  await mount(() => <FrameSeatChipView seat={seat} people={LIVE_PEOPLE} />);
  const card = screen.getByTestId('game-session-white-person');
  expect(card.textContent).toBe('BrightKiwi505');
  expect(ownType(card)).toEqual([]);
});
