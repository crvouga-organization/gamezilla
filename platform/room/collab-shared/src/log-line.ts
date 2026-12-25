import type { LocalizedString } from '@platform/i18n-shared/localized-string';
import type { RoomActor } from '@platform/room-shared/types';

export type LogLine = {
  readonly seq: number;
  readonly ts: number;
  readonly actor: RoomActor | null;
  readonly text: LocalizedString;
  readonly icon?: string;
  readonly targetKeys?: readonly string[];
};

export type LogLineDraft = {
  readonly text: LocalizedString;
  readonly icon?: string;
  readonly targetKeys?: readonly string[];
};

export type LogLineContext = {
  readonly resolveParticipantLabel?: (actorId: string) => LocalizedString;
};
