import { createAttrNamespace } from '@platform/attribute-shared/attribute';
import { parseUnsaved } from '@platform/room-shared/unsaved';

const Committed = createAttrNamespace('room', 'client', 'committed');
const Queue = createAttrNamespace('room', 'client', 'queue');
export function isNonNegativeInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

export const RoomStorageAttr = {
  lastSeq: Committed.integer('last-seq', (v): number =>
    isNonNegativeInt(v) ? v : 0
  ),
  segments: Committed.integer('segments', (v): number =>
    isNonNegativeInt(v) ? v : 0
  ),
  unsaved: Committed.jsonOrNull('unsaved', parseUnsaved),
  entries: Committed.array('entries', (v): unknown[] =>
    Array.isArray(v) ? v : []
  ),
  commands: Queue.array('commands', (v): unknown[] =>
    Array.isArray(v) ? v : []
  ),
} as const;
