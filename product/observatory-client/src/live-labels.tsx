import type {
  LiveActivity,
  LiveKind,
  LivePlace,
  OnlineNowFilter,
} from '@product/observatory-shared/live-session';
import type { OnlineNowEntry } from '@product/observatory-shared/online-now-query';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@platform/lingui-solid-client/macro';

export type LiveDescription = {
  readonly kind: LiveKind;
  readonly place: LivePlace;
  readonly activity: LiveActivity;
  readonly game: string | null;
};

export function useLiveLabels() {
  const { t } = useLingui();
  const places: Record<LivePlace, () => string> = {
    spaces: () => t`Spaces`,
    space: () => t`In a space`,
    'people-search': () => t`People search`,
    'sign-in-methods': () => t`Sign-in methods`,
    settings: () => t`Settings`,
    profile: () => t`Profile`,
    notifications: () => t`Notifications`,
    observatory: () => t`User Observatory`,
    other: () => t`Elsewhere in the app`,
  };
  const place = (value: LivePlace) => places[value]();
  const kind = (value: LiveKind) =>
    value === 'synthetic' ? t`Synthetic User` : t`Person`;
  const activity = (value: LiveDescription) => {
    const game = value.game;
    if (value.activity === 'looking')
      return game === null
        ? t`Looking for a multiplayer opponent`
        : t`Looking for a multiplayer opponent for ${game}`;
    if (value.activity === 'playing')
      return game === null ? t`Playing a game` : t`Playing ${game}`;
    return t`Browsing`;
  };
  return { place, kind, activity };
}

export type OnlineNowTally = {
  readonly total: number;
  readonly people: number;
  readonly synthetic: number;
  readonly playing: number;
  readonly looking: number;
};

export function tallyOnlineNow(
  entries: readonly OnlineNowEntry[]
): OnlineNowTally {
  const count = (keep: (entry: OnlineNowEntry) => boolean) =>
    entries.filter(keep).length;
  return {
    total: entries.length,
    people: count((entry) => entry.kind === 'person'),
    synthetic: count((entry) => entry.kind === 'synthetic'),
    playing: count((entry) => entry.activity === 'playing'),
    looking: count((entry) => entry.activity === 'looking'),
  };
}

export type OnlineNowGlance =
  | { readonly state: 'loading' }
  | { readonly state: 'failed' }
  | { readonly state: 'ready'; readonly tally: OnlineNowTally };

export function useOnlineNowSummary() {
  const { t } = useLingui();
  const people = (count: number) =>
    plural(count, { one: '# person', other: '# people' });
  const synthetic = (count: number) =>
    plural(count, { one: '# Synthetic User', other: '# Synthetic Users' });
  const headline = (tally: OnlineNowTally, filter: OnlineNowFilter) => {
    if (filter === 'people') {
      const shown = people(tally.total);
      return t`${shown} online now`;
    }
    if (filter === 'synthetic') {
      const shown = synthetic(tally.total);
      return t`${shown} online now`;
    }
    const total = tally.total;
    if (total === 0) return t`Nobody online now`;
    const persons = people(tally.people);
    const synthetics = synthetic(tally.synthetic);
    return t`${total} online now: ${persons}, ${synthetics}`;
  };
  const activity = (tally: OnlineNowTally) => {
    const playing = tally.playing;
    const looking = tally.looking;
    return t`${playing} playing, ${looking} looking for an opponent`;
  };
  const sentence = (tally: OnlineNowTally, filter: OnlineNowFilter) =>
    tally.total === 0
      ? headline(tally, filter)
      : `${headline(tally, filter)} · ${activity(tally)}`;
  const glance = (online: OnlineNowGlance) => {
    if (online.state === 'loading') return t`Counting who is online now…`;
    if (online.state === 'failed')
      return t`Who is online now could not be counted. Open the list to try again.`;
    return sentence(online.tally, 'everyone');
  };
  return { headline, activity, sentence, glance };
}
