import type { Keyword } from '@platform/keyword-shared/keyword';
import { asKeyword } from '@platform/keyword-shared/keyword';
import type { RoomModuleName } from '@platform/room-shared/types';

const SEQ_KEY_PAD = 16;

export const DO_KV_MULTI_KEY_LIMIT = 128;

export type RoomDoKeyNs = {
  everything: string;
  liveState: string;
  meta: string;
  topic: string;
  missingSince: string;
  eventPrefix: string;
  singleLog: string;
  dedupPrefix: string;
  legacyBlob: Keyword;
};

export function roomDoKeyNs(moduleName?: RoomModuleName): RoomDoKeyNs {
  const scope = moduleName !== undefined ? String(moduleName) : '_';
  const base = `room.do.v3.${scope}`;
  const legacy =
    moduleName !== undefined
      ? asKeyword(`room.do/state-v2-${String(moduleName)}`)
      : asKeyword('room.do/state-v2');
  return {
    everything: `${base}.`,
    liveState: `${base}.live-checkpoint`,
    meta: `${base}.meta`,
    topic: `${base}.topic`,
    missingSince: `${base}.missing-since`,
    eventPrefix: `${base}.e.`,
    singleLog: `${base}.log`,
    dedupPrefix: `${base}.d.`,
    legacyBlob: legacy,
  };
}

export function eventKey(ns: RoomDoKeyNs, seq: number): string {
  return `${ns.eventPrefix}${String(seq).padStart(SEQ_KEY_PAD, '0')}`;
}

export function dedupKey(ns: RoomDoKeyNs, commandId: string): string {
  return `${ns.dedupPrefix}${commandId}`;
}
