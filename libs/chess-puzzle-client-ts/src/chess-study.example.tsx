import { type Entry, isBook } from '@libs/chess-study-client-ts/study-book';
import { START } from '@libs/chess-study-client-ts/study-lines';
import { ClipboardProvider } from '@pkgs/device-client-ts/solid';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import type { JSX } from '@solidjs/web';
import { userEvent, within } from 'storybook/test';
import { chessSavedKv } from './chess-saved-preferences.example';
import { ChessStudy } from './chess-study';

const STORY_NOW = 1_700_000_000_000;
const DAY_MS = 86_400_000;
const LINES_KEY = asKeyword('chess.study/lines-v1');
const linesCodec = jsonKvCodec(asKeyword('chess.study/entries'), isBook);

const recordsCodec = jsonKvCodec(
  asKeyword('chess.study/records'),
  (value): value is object => typeof value === 'object' && value !== null
);

const line = (...actions: string[]): Entry => ({
  position: START,
  actions,
  result: 'branch',
});

/** Two games' worth of openings: named, annotated, mastered, due and new. */
export const STORY_REPERTOIRE: readonly Entry[] = [
  {
    ...line('e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4'),
    lineName: 'Italian Game',
    notes: {
      5: {
        comment: 'Aims at f7 and clears the way to castle.',
        nags: [1],
        marks: ['Gc4f7', 'Rf7'],
      },
    },
    training: { white: 'mastered' },
    schedule: { white: { days: 3, due: STORY_NOW + 2 * DAY_MS } },
  },
  {
    ...line('e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5'),
    lineName: 'Ruy Lopez',
    training: { white: 'review' },
  },
  {
    ...line('e2e4', 'e7e6', 'd2d4', 'd7d5'),
    lineName: 'French Defense',
    training: { black: 'mastered' },
    schedule: { black: { days: 7, due: STORY_NOW + 5 * DAY_MS } },
  },
  line('e2e4', 'c7c5', 'g1f3', 'd7d6', 'd2d4'),
  line('d2d4', 'd7d5', 'c2c4'),
  { ...line('d2d4', 'g8f6'), result: 'retry' },
];

/** Two replies to 1. e4, each one move long. */
export const STORY_REPLIES: readonly Entry[] = [
  line('e2e4', 'e7e5'),
  line('e2e4', 'c7c5'),
];

export function studyKv(lines: readonly Entry[] = []): Kv {
  const kv = chessSavedKv({});
  if (lines.length > 0) void kv.put(LINES_KEY, linesCodec.encode(lines));
  return kv;
}

/** A device where today's tactic is solved and both challenges have a best. */
export function challengedStudyKv(): Kv {
  const kv = studyKv();
  void kv.put(
    asKeyword('chess.study/run-records-v1'),
    recordsCodec.encode({
      timed: 12,
      survival: 9,
      daily: Math.floor(STORY_NOW / DAY_MS),
      streak: 4,
    })
  );
  return kv;
}

/** Saved lines the device cannot read back. */
export function unreadableStudyKv(): Kv {
  const kv = studyKv();
  return {
    ...kv,
    get: (key) =>
      key === LINES_KEY
        ? Promise.reject(new Error('Storage unavailable'))
        : kv.get(key),
  };
}

/** A device with no room left for another change to the saved lines. */
export function fullStudyKv(lines: readonly Entry[]): Kv {
  const kv = studyKv(lines);
  return {
    ...kv,
    put: (key, value) =>
      key === LINES_KEY
        ? Promise.reject(new Error('Storage full'))
        : kv.put(key, value),
  };
}

export function StoryStudy(props: {
  readonly kv: Kv;
  readonly position?: string | undefined;
}): JSX.Element {
  return (
    <KvProvider value={props.kv}>
      <ClipboardProvider value={{ writeText: () => Promise.resolve() }}>
        <IdProvider createId={() => 'story-study'} random={() => 0.5}>
          <ChessStudy position={props.position} onExit={() => undefined} />
        </IdProvider>
      </ClipboardProvider>
    </KvProvider>
  );
}

const button = (page: Page, name: string | RegExp) =>
  page.findByRole('button', { name });

type Page = ReturnType<typeof within>;

/** Drives the study as a person does: its panel, its commands and its board. */
export function studyPage(canvasElement: HTMLElement) {
  const page = within(canvasElement.ownerDocument.body);
  const press = async (name: string | RegExp) =>
    userEvent.click(await button(page, name));
  return {
    page,
    press,
    openLines: async () =>
      userEvent.click(await page.findByTestId('study-lines')),
    move: async (from: string, to: string) => {
      for (const square of [from, to]) {
        (await button(page, new RegExp(`^${square},`))).focus();
        await userEvent.keyboard('{Enter}');
      }
    },
    paste: async (field: string, text: string) => {
      const box = await page.findByRole('textbox', { name: field });
      await userEvent.clear(box);
      await userEvent.click(box);
      await userEvent.paste(text);
    },
    wait: (ms: number) =>
      canvasElement.dispatchEvent(
        new CustomEvent('advance-story-time', { detail: ms })
      ),
  };
}
