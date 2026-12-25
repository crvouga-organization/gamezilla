import { plural } from '@lingui/core/macro';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type {
  LiveActivity,
  LivePlace,
} from '@product/observatory-shared/live-session';
import type { OnlineNowEntry } from '@product/observatory-shared/online-now-query';

export type LiveDescription = {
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
  return { place, activity };
}

export type OnlineNowTally = {
  readonly total: number;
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
  const headline = (tally: OnlineNowTally) => {
    if (tally.total === 0) return t`Nobody online now`;
    const shown = people(tally.total);
    return t`${shown} online now`;
  };
  const activity = (tally: OnlineNowTally) => {
    const playing = tally.playing;
    const looking = tally.looking;
    return t`${playing} playing, ${looking} looking for an opponent`;
  };
  const sentence = (tally: OnlineNowTally) =>
    tally.total === 0
      ? headline(tally)
      : `${headline(tally)} · ${activity(tally)}`;
  const glance = (online: OnlineNowGlance) => {
    if (online.state === 'loading') return t`Counting who is online now…`;
    if (online.state === 'failed')
      return t`Who is online now could not be counted. Open the list to try again.`;
    return sentence(online.tally);
  };
  return { headline, activity, sentence, glance };
}
