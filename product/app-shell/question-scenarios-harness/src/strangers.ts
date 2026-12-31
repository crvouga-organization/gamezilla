import { present } from '@platform/assert-shared/present';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import { APP } from '@product/app-shell-shared/app-subs';
import { hearsOf } from '@product/command-contents-harness/acquaintances';
import type { Contents } from '@product/command-contents-harness/database';
import type { Device } from '@product/command-contents-harness/people';
import type { Asked } from './questions';
import type { ShownRow } from './replies';

const NAMES_AND_PICTURES = 'profile';

type Onlooker = {
  readonly device: Device;
  readonly asked: Asked;
  readonly contents: Contents;
};

export function trustedForMs({ question }: Asked): number | null {
  const query = present(APP.queries[question], `a question named ${question}`);
  return isResultQuery(query) ? null : (query.trustedForMs ?? null);
}

export const isReadWhenOpened = (
  { device, asked, contents }: Onlooker,
  { table, id }: ShownRow
): boolean =>
  trustedForMs(asked) !== null &&
  table === NAMES_AND_PICTURES &&
  !hearsOf(contents, device.member, id);
