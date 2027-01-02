import { createAttrNamespace } from '@platform/attribute-shared/attribute';
import { isPlainRecord } from '@platform/message-shared/message';

export function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

export function validateMemberPayload(
  p: unknown
): p is { readonly memberId: string } {
  return isPlainRecord(p) && isNonEmptyString(p['memberId']);
}

type SpaceSeat = {
  readonly joinedAt: string;
};

export type SpaceSeatsMap = Readonly<Record<string, SpaceSeat>>;

function parseSeats(v: unknown): SpaceSeatsMap {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Record<string, SpaceSeat> = {};
  for (const [memberId, seat] of Object.entries(v)) {
    if (!isNonEmptyString(memberId)) continue;
    if (!isPlainRecord(seat)) continue;
    const joinedAt = seat['joinedAt'];
    if (!isNonEmptyString(joinedAt)) continue;
    out[memberId] = { joinedAt };
  }
  return out;
}

export function isWholeNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

type PersonNumbers = Readonly<Record<string, number>>;

export function parsePersonNumbers(v: unknown): PersonNumbers {
  if (!isPlainRecord(v)) return {};
  const out: Record<string, number> = {};
  for (const [memberId, value] of Object.entries(v))
    if (isNonEmptyString(memberId) && isWholeNumber(value))
      out[memberId] = value;
  return out;
}

export type SpaceAwayMap = PersonNumbers;

type ArrivedPeople = Readonly<Record<string, true>>;

function parseArrived(v: unknown): ArrivedPeople {
  if (!isPlainRecord(v)) return {};
  const out: Record<string, true> = {};
  for (const [memberId, arrived] of Object.entries(v))
    if (isNonEmptyString(memberId) && arrived === true) out[memberId] = true;
  return out;
}

export type SpaceRestrictions = readonly (readonly [string, string])[];

export function isPair(v: unknown): v is readonly [string, string] {
  return (
    Array.isArray(v) &&
    v.length === 2 &&
    isNonEmptyString(v[0]) &&
    isNonEmptyString(v[1])
  );
}

function parseRestrictions(v: unknown): SpaceRestrictions {
  return Array.isArray(v) ? v.filter(isPair) : [];
}

export function spaceRestrictionPairs(
  blocks: readonly (readonly [string, string])[]
): SpaceRestrictions {
  const keys = new Set(
    blocks.map(([a, b]) => (a < b ? `${a}\n${b}` : `${b}\n${a}`))
  );
  return [...keys].sort().map((key) => {
    const [low = '', high = ''] = key.split('\n');
    return [low, high] as const;
  });
}

const seatsNs = createAttrNamespace('space', 'members');

export const SpaceMembersRoomAttr = {
  hostMemberId: seatsNs.textOrNull('host', (value) =>
    typeof value === 'string' && value.length > 0 ? value : null
  ),
  seats: seatsNs.json('seats', parseSeats),
  revisions: seatsNs.json('revisions', parsePersonNumbers),
  stopped: seatsNs.boolean('ended', (value) => value === true),
  away: seatsNs.json('away', parsePersonNumbers),
  arrived: seatsNs.json('arrived', parseArrived),
  restrictions: seatsNs.array('restrictions', parseRestrictions),
} as const;
