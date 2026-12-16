import type { IconProps } from '@pkgs/ui-root-client-ts/create-icon';
import {
  CircleAlertIcon,
  ClockIcon,
  HouseIcon,
  InfoIcon,
  KeyRoundIcon,
  LockIcon,
  WifiOffIcon,
} from '@pkgs/ui-root-client-ts/icons-opening';
import { GamesArt } from '@pkgs/ui-root-client-ts/illustration-nav';
import { iconSize } from '@pkgs/ui-root-shared-ts/sizes';
import type { JSX } from '@solidjs/web';
import { type Component, createSignal, dynamicComponent } from 'solid-js';

type IllustrationProps = Pick<IconProps, 'size' | 'dataSet'>;
type IllustrationComponent = Component<IllustrationProps>;

function IllustrationPlaceholder(props: IllustrationProps): JSX.Element {
  const edge = (): number =>
    typeof props.size === 'number' ? props.size : iconSize[props.size ?? 'xl'];
  return (
    <svg width={edge()} height={edge()} class="shrink-0" aria-hidden="true" />
  );
}

function deferredArt(
  load: () => Promise<IllustrationComponent>
): IllustrationComponent {
  let cached: IllustrationComponent | undefined;
  let pending: Promise<IllustrationComponent> | undefined;
  return function DeferredArt(props: IllustrationProps): JSX.Element {
    const [loaded, setLoaded] = createSignal<{
      readonly component: IllustrationComponent;
    } | null>(cached === undefined ? null : { component: cached });
    if (cached === undefined) {
      pending ??= load().then((component) => {
        cached = component;
        return component;
      });
      void pending.then((component) => {
        setLoaded({ component });
      });
    }
    const Mark = dynamicComponent(
      () => loaded()?.component ?? IllustrationPlaceholder
    );
    return <Mark {...props} />;
  };
}

type IllustrationModule = typeof import('@pkgs/ui-root-client-ts/illustration');
type IllustrationName = {
  [K in keyof IllustrationModule]: IllustrationModule[K] extends IllustrationComponent
    ? K
    : never;
}[keyof IllustrationModule];

const art = (name: IllustrationName): IllustrationComponent =>
  deferredArt(() =>
    import('@pkgs/ui-root-client-ts/illustration').then((m) => m[name])
  );

export const SearchArt = /* @__PURE__ */ art('SearchArt');

export const stateTopics = {
  home: HouseIcon,
  friends: /* @__PURE__ */ art('FriendsArt'),
  games: GamesArt,
  device: /* @__PURE__ */ art('DeviceArt'),
  history: /* @__PURE__ */ art('HistoryArt'),
  profile: /* @__PURE__ */ art('ProfileArt'),
  search: SearchArt,
  matchmaking: /* @__PURE__ */ art('MatchmakingArt'),
  stats: /* @__PURE__ */ art('StatsArt'),
  archive: /* @__PURE__ */ art('ArchiveArt'),
  notifications: /* @__PURE__ */ art('NotificationsArt'),
  books: /* @__PURE__ */ art('BooksArt'),
  puzzle: /* @__PURE__ */ art('PuzzleArt'),
  tournaments: /* @__PURE__ */ art('TournamentsArt'),
  automation: /* @__PURE__ */ art('AutomationArt'),
  rewards: /* @__PURE__ */ art('RewardsArt'),
  victory: /* @__PURE__ */ art('VictoryArt'),
  settings: /* @__PURE__ */ art('SettingsArt'),
  theme: /* @__PURE__ */ art('ThemeArt'),
  rules: /* @__PURE__ */ art('RulesArt'),
  'time-control': /* @__PURE__ */ art('TimeControlArt'),
  locked: LockIcon,
  offline: WifiOffIcon,
  information: InfoIcon,
  permission: KeyRoundIcon,
  quota: ClockIcon,
  failure: CircleAlertIcon,
} as const;

export type StateSubject = keyof typeof stateTopics;

/** Identify a subject at its point of use. The subject has no independent interaction or accessibility label. */
export function Subject(props: {
  subject: StateSubject;
  use?: 'entry' | 'reward' | 'destination' | 'preview';
}): JSX.Element {
  const Mark = dynamicComponent(() => stateTopics[props.subject]);
  return (
    <Mark
      size={
        props.use === 'reward' || props.use === 'destination'
          ? '2xl'
          : props.use === 'preview'
            ? '3xl'
            : undefined
      }
    />
  );
}
