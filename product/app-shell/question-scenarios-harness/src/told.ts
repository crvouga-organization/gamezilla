import { present } from '@platform/assert-shared/present';
import type { LiveHub } from '@platform/device-model-harness/live-hub';
import type { QueryRegistry } from '@platform/sync-engine-shared/queries-types';
import { rowDifference } from '@product/command-contents-harness/row-difference';
import type { Rows } from './news';
import {
  concerns,
  hearsOfEveryChange,
  makesAskAgain,
  rowsHeld,
  topicsOf,
} from './news';
import type { Asked } from './questions';
import { keyOf } from './questions';
import type { AskingWorld, Reader, Surprise } from './readers';
import type { ShownRow } from './replies';
import { rowsToShow } from './replies';
import { isReadWhenOpened } from './strangers';

type News = LiveHub['announced'];

export type Untold = Surprise & { readonly missing: readonly string[] };

type Listener = {
  readonly queries: QueryRegistry;
  readonly reader: Reader;
  readonly known: Rows;
  readonly news: News;
};

const newsFor = ({ reader, known, news }: Listener, one: Asked): News => {
  const { device, seen } = reader;
  const sources = seen.get(keyOf(one))?.current.sources ?? null;
  return news.filter(concerns(one, topicsOf(one, device, known), sources));
};

function asksAgain(listener: Listener, one: Asked): boolean {
  const { queries, reader } = listener;
  const query = present(queries[one.question], 'a question of the app');
  return newsFor(listener, one).some((message) =>
    makesAskAgain(query, reader.device, message)
  );
}

const listensAmong = ({ device, open }: Reader): readonly Asked[] =>
  [...open.values()].filter((one) => hearsOfEveryChange(one, device));

function followsMore(
  { reader, known }: Listener,
  one: Asked,
  learnt: Rows
): boolean {
  const { device } = reader;
  const followed = new Set(
    listensAmong(reader).flatMap((other) => [...topicsOf(other, device, known)])
  );
  return !topicsOf(one, device, learnt).isSubsetOf(followed);
}

const isIn = (answers: readonly Rows[], { table, id, row }: ShownRow) =>
  answers.some((tables) => {
    const last = tables[table]?.findLast((known) => String(known['id']) === id);
    return last !== undefined && rowDifference(last, row) === null;
  });

const isBrought = (news: News, { table, id }: ShownRow): boolean =>
  news.some(({ rows }) => rows[table]?.some((row) => String(row['id']) === id));

function isAboutStrangers(surprise: Surprise): boolean {
  const { asked, before, after } = surprise;
  const shown = rowsToShow(asked, after.tables);
  const changed = shown.filter((one) => !isIn([before.tables], one));
  return (
    changed.length > 0 &&
    rowsToShow(asked, before.tables).length <= shown.length &&
    changed.every((one) => isReadWhenOpened(surprise, one))
  );
}

export function untoldOf(
  world: AskingWorld,
  reader: Reader,
  surprise: Surprise
): readonly Untold[] {
  const { asked, seen, after } = surprise;
  const listener: Listener = {
    queries: world.parts.app.queries,
    reader,
    known: rowsHeld(seen.answers),
    news: world.stage.place.hub.announced.slice(seen.announcements),
  };
  if (asksAgain(listener, asked) || isAboutStrangers(surprise)) return [];
  const listening = listensAmong(reader);
  const readAgain = listening
    .filter((one) => asksAgain(listener, one))
    .map((one) => reader.held.get(keyOf(one))?.tables ?? {});
  const brought = listener.news.filter((message) =>
    listening.some((one) => newsFor(listener, one).includes(message))
  );
  const learnt = rowsHeld([
    ...seen.answers,
    ...readAgain,
    ...brought.map(({ rows }) => rows),
  ]);
  if (followsMore(listener, asked, learnt)) return [];
  const missing = rowsToShow(asked, after.tables).filter(
    (shown) =>
      !isBrought(brought, shown) &&
      !isIn([...seen.answers, ...readAgain], shown)
  );
  const isReached = newsFor(listener, asked).length > 0;
  return isReached && missing.length === 0
    ? []
    : [
        {
          ...surprise,
          missing: missing.map(({ table, id }) => `${table} ${id}`),
        },
      ];
}
