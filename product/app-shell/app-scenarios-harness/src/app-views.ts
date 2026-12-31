import { canonicalJson } from '@platform/sync-engine-shared/canonical';
import {
  drawRegion,
  queryRegion,
} from '@platform/sync-engine-snapshots-client/query-region';
import type { QueryState } from '@platform/sync-engine-snapshots-client/query-state';
import type { Contents } from '@product/command-contents-harness/database';
import {
  meansTheSame,
  rowDifference,
  short,
} from '@product/command-contents-harness/row-difference';
import type { Breach } from '@product/command-scenarios-harness/cases';
import { questionNamed } from '@product/question-scenarios-harness/questions';
import { rowsToShow } from '@product/question-scenarios-harness/replies';
import { isReadWhenOpened } from '@product/question-scenarios-harness/strangers';
import type { View } from './app-world';

const wrongRowsIn = ({ rows, current, asked }: View) =>
  rowsToShow(asked, current.tables).flatMap((shown) => {
    const { table, id, row } = shown;
    const difference = rowDifference(rows.get(table)?.get(id), row);
    return difference === null ? [] : [{ shown, difference }];
  });

function wrongRow(view: View): Breach {
  const [first] = wrongRowsIn(view);
  if (first === undefined) return null;
  const { asked, device } = view;
  const { shown, difference } = first;
  return {
    place: `${asked.question} ${shown.table}.${difference.at}`,
    text: `${device.name} has for ${asked.question} ${JSON.stringify(asked.params)} in ${shown.table} ${shown.id}: ${difference.text}`,
  };
}

export function showsOldNamesOnly(view: View, contents: Contents): boolean {
  const wrong = wrongRowsIn(view);
  return (
    wrong.length > 0 &&
    wrong.every(({ shown }) => isReadWhenOpened({ ...view, contents }, shown))
  );
}

const shownBy = (state: QueryState<unknown>): string =>
  drawRegion(queryRegion(state, canonicalJson), {
    reading: () => 'reading',
    notDownloaded: () => 'not_downloaded',
    denied: () => 'denied',
    ready: ({ values }) => values,
  });

function wrongValue({ state, current, asked, device }: View): Breach {
  if (state === null) return null;
  const shown = shownBy(state);
  const wanted = current.content ?? current.status;
  return meansTheSame(shown, wanted)
    ? null
    : {
        place: asked.question,
        text: `${device.name} shows for ${asked.question} ${JSON.stringify(asked.params)}: ${short(shown)} and not ${short(wanted)}`,
      };
}

export const wrongIn = (view: View): Breach =>
  questionNamed(view.asked.question).isComputed
    ? wrongValue(view)
    : wrongRow(view);
