import { useTimers } from '@pkgs/clock-client-ts/solid';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Divider } from '@pkgs/ui-root-client-ts/divider';
import { useRelativeTimeLabel } from '@pkgs/ui-root-client-ts/relative-time';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  type Option,
  Options,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, onCleanup, Show } from 'solid-js';
import {
  nonEmptyCardFact,
  type SpaceCardDetailsData,
  type SpaceCardQuickActions,
} from './space-card-types';

export const SpaceCardTestIds = {
  game: (spaceId: string) => `space-lobby-game-${spaceId}`,
  startedAt: (spaceId: string) => `space-lobby-started-at-${spaceId}`,
  menu: (spaceId: string) => `space-lobby-menu-${spaceId}`,
  stop: (spaceId: string) => `space-lobby-stop-${spaceId}`,
  leave: (spaceId: string) => `space-lobby-leave-${spaceId}`,
  rename: (spaceId: string) => `space-lobby-rename-${spaceId}`,
  copyLink: (spaceId: string) => `space-lobby-copy-link-${spaceId}`,
} as const;

function SpaceStartedFact(props: {
  readonly spaceId: string;
  readonly at: string;
}): JSX.Element {
  const { t } = useLingui();
  const ago = useRelativeTimeLabel(() => props.at);
  return (
    <Narrative
      purpose="byline"
      testId={SpaceCardTestIds.startedAt(props.spaceId)}
    >
      {t`Started ${ago()}`}
    </Narrative>
  );
}

/**
 * The game being played and when the space started, on one quiet line.
 * Renders nothing when neither fact is known.
 */
export function SpaceCardFacts(props: {
  readonly space: SpaceCardDetailsData;
}): JSX.Element {
  const game = (): string | null => nonEmptyCardFact(props.space.gameTitle);
  const startedAt = (): string | null =>
    nonEmptyCardFact(props.space.startedAt);
  return (
    <Show when={game() !== null || startedAt() !== null}>
      <Section purpose="identity">
        <Show when={game()} keyed>
          {(title) => (
            <Narrative
              purpose="byline"
              testId={SpaceCardTestIds.game(props.space.spaceId)}
            >
              {title}
            </Narrative>
          )}
        </Show>
        <Show when={startedAt()} keyed>
          {(at) => <SpaceStartedFact spaceId={props.space.spaceId} at={at} />}
        </Show>
      </Section>
    </Show>
  );
}

const COPY_CONFIRM_MS = 1200;

function CopySpaceLinkButton(props: {
  readonly spaceId: string;
  readonly onCopyLink: (spaceId: string) => Promise<void> | void;
}): JSX.Element {
  const { t } = useLingui();
  const timers = useTimers();
  const [copied, setCopied] = createSignal(false);
  let timer: ReturnType<typeof timers.setTimeout> = null;
  let active = true;
  onCleanup(() => {
    active = false;
    if (timer !== null) timers.clearTimeout(timer);
  });
  const handleCopy = (): void => {
    void Promise.resolve(props.onCopyLink(props.spaceId)).then(
      () => {
        if (!active) return;
        setCopied(true);
        if (timer !== null) timers.clearTimeout(timer);
        timer = timers.setTimeout(() => setCopied(false), COPY_CONFIRM_MS);
      },
      () => {
        if (active) setCopied(false);
      }
    );
  };
  return (
    <Action
      scope="item"
      purpose="support"
      label={copied() ? t`Copied` : t`Copy link`}
      task="copy"
      run={handleCopy}
      dataSet={{ testid: SpaceCardTestIds.copyLink(props.spaceId) }}
    />
  );
}

type CardActionFlags = {
  readonly showCopy: boolean;
  readonly showRename: boolean;
  readonly showStop: boolean;
  readonly showLeave: boolean;
  readonly any: boolean;
};

function cardActionFlags(
  space: SpaceCardDetailsData,
  actions: SpaceCardQuickActions | undefined
): CardActionFlags {
  const showCopy = actions?.onCopyLink !== undefined;
  const showRename =
    space.canRename === true && actions?.onRename !== undefined;
  const showStop = space.canStop === true && actions?.onStop !== undefined;
  const showLeave =
    !showStop && space.canLeave === true && actions?.onLeave !== undefined;
  return {
    showCopy,
    showRename,
    showStop,
    showLeave,
    any: showCopy || showRename || showStop || showLeave,
  };
}

function SpaceCardExitButton(props: {
  readonly spaceId: string;
  readonly flags: CardActionFlags;
  readonly actions?: SpaceCardQuickActions | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Show when={props.flags.showStop}>
        <Action
          scope="item"
          purpose="request-removal"
          label={t`Stop`}
          name={t`Stop space`}
          task="stop"
          run={() => props.actions?.onStop?.(props.spaceId)}
          dataSet={{ testid: SpaceCardTestIds.stop(props.spaceId) }}
        />
      </Show>
      <Show when={props.flags.showLeave}>
        <Action
          scope="item"
          purpose="request-removal"
          label={t`Leave`}
          name={t`Leave space`}
          task="leave"
          run={() => props.actions?.onLeave?.(props.spaceId)}
          dataSet={{ testid: SpaceCardTestIds.leave(props.spaceId) }}
        />
      </Show>
    </>
  );
}

/**
 * Quick-action footer for a desktop space card: Copy link and Rename on the
 * leading side, Stop or Leave on the trailing side. Sits outside the card's
 * Pressable so clicking a quick action never opens the space.
 */
export function SpaceCardActionsBar(props: {
  readonly space: SpaceCardDetailsData;
  readonly actions?: SpaceCardQuickActions | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const flags = createMemo(() => cardActionFlags(props.space, props.actions));
  return (
    <Show when={flags().any}>
      <Divider />
      <Section purpose="resourceActions">
        <Section purpose="attributes">
          <Show when={props.actions?.onCopyLink} keyed>
            {(onCopyLink) => (
              <CopySpaceLinkButton
                spaceId={props.space.spaceId}
                onCopyLink={onCopyLink}
              />
            )}
          </Show>
          <Show when={flags().showRename}>
            <Action
              scope="item"
              purpose="support"
              label={t`Rename`}
              task="edit"
              run={() => props.actions?.onRename?.(props.space.spaceId)}
              dataSet={{
                testid: SpaceCardTestIds.rename(props.space.spaceId),
              }}
            />
          </Show>
        </Section>
        <SpaceCardExitButton
          spaceId={props.space.spaceId}
          flags={flags()}
          actions={props.actions}
        />
      </Section>
    </Show>
  );
}

type CardMenuLabels = {
  readonly copyLink: string;
  readonly renameSpace: string;
  readonly leaveSpace: string;
  readonly stopSpace: string;
};

function buildSpaceCardMenuActions(
  spaceId: string,
  flags: CardActionFlags,
  actions: SpaceCardQuickActions | undefined,
  labels: CardMenuLabels
): readonly Option[] {
  const leading: Option[] = [];
  if (flags.showCopy) {
    leading.push({
      task: 'copy-link',
      label: labels.copyLink,
      run: () => {
        void actions?.onCopyLink?.(spaceId);
      },
      dataSet: { testid: SpaceCardTestIds.copyLink(spaceId) },
    });
  }
  if (flags.showRename) {
    leading.push({
      task: 'rename',
      label: labels.renameSpace,
      run: () => actions?.onRename?.(spaceId),
      dataSet: { testid: SpaceCardTestIds.rename(spaceId) },
    });
  }
  const exit: Option[] = [];
  if (flags.showLeave) {
    exit.push({
      task: 'leave',
      label: labels.leaveSpace,
      run: () => actions?.onLeave?.(spaceId),
      dataSet: { testid: SpaceCardTestIds.leave(spaceId) },
    });
  }
  if (flags.showStop) {
    exit.push({
      task: 'stop',
      label: labels.stopSpace,
      run: () => actions?.onStop?.(spaceId),
      dataSet: { testid: SpaceCardTestIds.stop(spaceId) },
    });
  }
  return [...leading, ...exit];
}

/** Offer the commands available for this space using its current permissions. */
export function SpaceCardActionsMenu(props: {
  readonly space: SpaceCardDetailsData;
  readonly actions?: SpaceCardQuickActions | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const menuActions = createMemo(() =>
    buildSpaceCardMenuActions(
      props.space.spaceId,
      cardActionFlags(props.space, props.actions),
      props.actions,
      {
        copyLink: t`Copy link`,
        renameSpace: t`Rename`,
        leaveSpace: t`Leave space`,
        stopSpace: t`Stop space`,
      }
    )
  );
  return (
    <Show when={menuActions().length > 0}>
      <Section purpose="more">
        <Options
          scope="entry"
          name={t`More`}
          actions={menuActions()}
          dataSet={{ testid: SpaceCardTestIds.menu(props.space.spaceId) }}
        />
      </Section>
    </Show>
  );
}
