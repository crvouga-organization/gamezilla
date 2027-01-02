import {
  type ComponentDataSet,
  dataAttrs,
} from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { dynamicComponent, For, Show } from 'solid-js';
import barStyles from '../app-bar/bar-surface.module.css';
import { Bar } from '../app-frame-chrome/index';
import { AppLogo } from '../app-logo/index';
import { BottomTabBar, type BottomTabBarItem } from '../bottom-tab-bar/index';
import { Button } from '../button/index';
import { SdkButton } from '../button-parts/index';
import edgeStyles from '../content-edge-padding/content-edge-padding.module.css';
import { type IconComponent, iconPixels, PlusIcon } from '../create-icon/index';
import screenStyles from '../screen-layouts.module.css';
import {
  StateBlock,
  StateBlockActions,
  StateBlockIcon,
} from '../state-block/index';
import { type TabItem, Tabs } from '../tabs/index';
import { useUiCue } from '../theme-context/index';
import { TopBar } from '../top-bar/index';
import { TopBarTitle } from '../top-bar-title/index';
import { useLayoutMode } from '../use-layout-mode';

const ART_SIZE = 24;
const PRIMARY_ICON_SIZE = 18;

const FLUSH_EDGE_VARS: JSX.CSSProperties = {
  '--ui-flush-edge-x': '16px',
  '--ui-flush-inset-x': '16px',
  '--ui-flush-edge-b': '16px',
};

type OpeningNavItem = {
  readonly id: string;
  readonly label: string;
  readonly icon: IconComponent;
  readonly active: boolean;
  readonly onClick: () => void;
  readonly dataSet?: ComponentDataSet | undefined;
};

export type OpeningTopic = TabItem;

export type OpeningEmptyAction = {
  readonly label: string;
  readonly testId: string;
  readonly onPress: () => void;
};

type OpeningPart = 'body' | 'panel' | 'action' | 'navigation';

export type DrawOpeningPart = (
  part: OpeningPart,
  render: () => JSX.Element
) => JSX.Element;

export type OpeningDirectoryProps = {
  readonly product: string;
  readonly mark?: string | undefined;
  readonly navLabel: string;
  readonly breadcrumbLabel: string;
  readonly title: JSX.Element;
  readonly actionLabel: string;
  readonly showAction?: boolean | undefined;
  readonly actionTestId?: string | undefined;
  readonly onAction: () => void;
  readonly topicsLabel: string;
  readonly topics: readonly OpeningTopic[];
  readonly currentTopic: string;
  readonly activeTopic?: string | undefined;
  readonly onSelectTopic: (value: string) => void;
  readonly emptyIcon: IconComponent;
  readonly emptyTitle: JSX.Element;
  readonly emptyBody: JSX.Element;
  /** What the empty list offers to do at once, quieter than the main action. */
  readonly emptyAction?: OpeningEmptyAction | undefined;
  readonly listReadyTestId?: string | undefined;
  readonly navItems: readonly OpeningNavItem[];
  readonly tabItems: readonly BottomTabBarItem[];
  readonly account?: JSX.Element | undefined;
  readonly drawPart?: DrawOpeningPart | undefined;
};

function OpeningNavItemView(props: {
  readonly item: OpeningNavItem;
}): JSX.Element {
  const cue = useUiCue();
  const Art = dynamicComponent(() => props.item.icon);
  return (
    <SdkButton
      type="button"
      class={barStyles['appBarItem']}
      aria-label={props.item.label}
      aria-current={props.item.active ? 'page' : undefined}
      onClick={() => {
        if (!props.item.active) cue('tab');
        props.item.onClick();
      }}
      {...dataAttrs({ component: 'AppBarItem', ...props.item.dataSet })}
    >
      <span class={barStyles['appBarArt']}>
        <Art
          size={iconPixels(ART_SIZE)}
          color={props.item.active ? 'onPrimary' : 'textSecondary'}
        />
      </span>
      <span
        class={barStyles['appBarItemLabel']}
        data-slot="label"
        data-label={props.item.label}
      >
        {props.item.label}
      </span>
    </SdkButton>
  );
}

function OpeningWideHeader(props: {
  readonly product: string;
  readonly mark?: string | undefined;
  readonly navLabel: string;
  readonly navItems: readonly OpeningNavItem[];
  readonly account?: JSX.Element | undefined;
}): JSX.Element {
  return (
    <div class="box shrink-0 w-full" data-region="header">
      <Bar as="header" frame="wide" dataSet={{ component: 'AppBar' }}>
        <div class={barStyles['appBarBrand']}>
          <AppLogo name={props.product} markSrc={props.mark} size="lg" />
        </div>
        <Show when={props.navItems.length > 0}>
          <nav class={barStyles['appBarNav']} aria-label={props.navLabel}>
            <For each={props.navItems}>
              {(item) => <OpeningNavItemView item={item} />}
            </For>
          </nav>
        </Show>
        <div class={barStyles['appBarEnd']}>
          <Show when={props.account}>
            {(node) => (
              <div class={barStyles['appBarAccount']}>
                <div class="box flex-row items-center gap-ui-sm">{node()}</div>
              </div>
            )}
          </Show>
        </div>
      </Bar>
    </div>
  );
}

function OpeningEmptyButton(props: {
  readonly action: OpeningEmptyAction;
}): JSX.Element {
  return (
    <StateBlockActions>
      <Button
        title={props.action.label}
        intent="neutral"
        variant="outline"
        size="md"
        onClick={() => props.action.onPress()}
        dataSet={{ testid: props.action.testId }}
      />
    </StateBlockActions>
  );
}

function OpeningEmptyPanel(props: {
  readonly wide: boolean;
  readonly active: boolean;
  readonly icon: IconComponent;
  readonly title: JSX.Element;
  readonly body: JSX.Element;
  readonly action?: OpeningEmptyAction | undefined;
}): JSX.Element {
  const scroller = (
    <div class="scroll flex-1" data-component="ScreenBodyScrollView">
      <div
        class={[
          'scrollContent grow',
          { [edgeStyles['content'] ?? '']: !props.wide },
        ]}
        data-component="ScrollViewContent"
      >
        <Show when={props.active}>
          <StateBlock
            anchored
            variant="fill"
            align="center"
            dataSet={{ component: 'EmptyState' }}
          >
            <StateBlockIcon icon={props.icon} variant="fill" />
            <p class="text w-full textHeading text-center">{props.title}</p>
            <p class="text text-text-secondary w-full text-balance textBody text-center">
              {props.body}
            </p>
            <Show when={props.action}>
              {(action) => <OpeningEmptyButton action={action()} />}
            </Show>
          </StateBlock>
        </Show>
      </div>
    </div>
  );
  return (
    <div class="box flex-1 min-h-0">
      <Show when={!props.wide} fallback={scroller}>
        <div
          class={`${edgeStyles['wrapper'] ?? ''} flex-1 min-h-0`}
          style={FLUSH_EDGE_VARS}
        >
          {scroller}
        </div>
      </Show>
    </div>
  );
}

function OpeningTopicsBody(props: {
  readonly listReadyTestId?: string | undefined;
  readonly topicsLabel: string;
  readonly topics: readonly OpeningTopic[];
  readonly currentTopic: string;
  readonly onSelectTopic: (value: string) => void;
  readonly panel: (topic: string) => JSX.Element;
}): JSX.Element {
  return (
    <div class="box flex-1 gap-ui-md" data-testid={props.listReadyTestId}>
      <Show
        when={props.topics.length > 0}
        fallback={props.panel(props.currentTopic)}
      >
        <Tabs
          aria-label={props.topicsLabel}
          fill
          items={props.topics}
          value={props.currentTopic}
          onValueChange={props.onSelectTopic}
        >
          {(value) => props.panel(value)}
        </Tabs>
      </Show>
    </div>
  );
}

function OpeningCollectionFrame(props: {
  readonly body: JSX.Element;
}): JSX.Element {
  return (
    <div class={screenStyles['collectionSplit']}>
      <div class={screenStyles['collection']}>
        <div class={screenStyles['collection']} data-component="CollectionBody">
          <div class={screenStyles['collection']}>{props.body}</div>
        </div>
      </div>
    </div>
  );
}

function OpeningWideScreen(props: {
  readonly props: OpeningDirectoryProps;
  readonly body: JSX.Element;
}): JSX.Element {
  return (
    <div
      class="box flex-1 min-h-0 gap-2"
      data-component="ScreenBase"
      data-mode="wide"
      data-screen="spaces"
    >
      <header
        class="box flex-row gap-3 shrink-0 min-h-17 pt-2 pb-4 w-full items-center"
        data-component="ScreenBaseHeader"
      >
        <nav
          class="box flex-1 min-w-0 gap-1"
          data-component="ScreenBreadcrumbTrail"
          aria-label={props.props.breadcrumbLabel}
        >
          <h1 class="text textTitle truncate min-w-0 max-w-full">
            {props.props.title}
          </h1>
        </nav>
        <Show when={props.props.showAction !== false}>
          <div
            class="box flex-row items-center gap-3"
            data-component="ScreenBaseHeaderActions"
          >
            <Button
              intent="primary"
              title={props.props.actionLabel}
              onClick={() => props.props.onAction()}
              startIcon={<PlusIcon size={iconPixels(PRIMARY_ICON_SIZE)} />}
              dataSet={{
                component: 'ScreenBasePrimaryAction',
                ...(props.props.actionTestId === undefined
                  ? {}
                  : { testid: props.props.actionTestId }),
              }}
            />
          </div>
        </Show>
      </header>
      <div class="box flex-1 min-h-0 gap-2 w-full">
        <OpeningCollectionFrame body={props.body} />
      </div>
    </div>
  );
}

function OpeningCompactFooter(props: {
  readonly label: string;
  readonly testId?: string | undefined;
  readonly onAction: () => void;
}): JSX.Element {
  return (
    <div class="box bg-transparent safeBottom" data-component="ScreenFooter">
      <div class="box px-4 py-3">
        <Button
          intent="primary"
          title={props.label}
          icon={PlusIcon}
          size="lg"
          fullWidth
          onClick={() => props.onAction()}
          dataSet={
            props.testId === undefined ? undefined : { testid: props.testId }
          }
        />
      </div>
    </div>
  );
}

function OpeningCompactScreen(props: {
  readonly props: OpeningDirectoryProps;
  readonly body: JSX.Element;
  readonly footer: JSX.Element;
}): JSX.Element {
  return (
    <div
      class="box flex-1 min-h-0"
      data-component="ScreenBase"
      data-mode="compact"
      data-screen="spaces"
    >
      <TopBar
        centerAlign="start"
        divider={false}
        dataSet={{ component: 'ScreenBaseHeader' }}
        center={<TopBarTitle label={props.props.title} size="large" />}
        trailing={
          <Show when={props.props.account}>
            {(node) => (
              <div class="box shrink-0 flex-row items-center">
                <div class="box flex-row items-center gap-ui-sm">{node()}</div>
              </div>
            )}
          </Show>
        }
      />
      <div class="box flex-1 min-h-0 relative">
        <div class="box flex-1 min-h-0">
          <div
            class="box gap-3 px-4 pb-4 flex-1 min-h-0 pt-4"
            data-component="ScreenBody"
          >
            <OpeningCollectionFrame body={props.body} />
          </div>
        </div>
        <Show when={props.props.showAction !== false}>{props.footer}</Show>
      </div>
    </div>
  );
}

function OpeningDirectoryFrame(props: {
  readonly mode: string;
  readonly wide: boolean;
  readonly header: JSX.Element;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <main
      class={
        props.wide
          ? 'box flex-1 min-h-0 min-w-0 w-full max-w-full overflow-clip safeTop safeBottom'
          : 'box flex-1 min-h-0'
      }
      data-component="AppFrame"
      data-mode={props.mode}
    >
      <div
        class={
          props.wide
            ? 'box flex-1 min-h-0 min-w-0 w-full mx-auto max-w-ui-wide px-4 pt-4 pb-4 gap-4'
            : 'contents'
        }
        data-region={props.wide ? 'column' : undefined}
      >
        {props.header}
        <div
          class={
            props.wide
              ? 'box flex-1 min-h-0 min-w-0 w-full'
              : 'box flex-1 min-h-0 min-w-0'
          }
          data-region="content"
        >
          <div class="box flex-1">{props.children}</div>
        </div>
      </div>
    </main>
  );
}

function useOpeningParts(props: OpeningDirectoryProps, wide: () => boolean) {
  const draw: DrawOpeningPart = (part, render) =>
    props.drawPart ? props.drawPart(part, render) : render();
  const panel = (topic: string): JSX.Element =>
    draw('panel', () => (
      <OpeningEmptyPanel
        wide={wide()}
        active={topic === (props.activeTopic ?? 'active')}
        icon={props.emptyIcon}
        title={props.emptyTitle}
        body={props.emptyBody}
        action={props.emptyAction}
      />
    ));
  const body = (): JSX.Element =>
    draw('body', () => (
      <OpeningTopicsBody
        listReadyTestId={props.listReadyTestId}
        topicsLabel={props.topicsLabel}
        topics={props.topics}
        currentTopic={props.currentTopic}
        onSelectTopic={props.onSelectTopic}
        panel={panel}
      />
    ));
  const footer = (): JSX.Element =>
    draw('action', () => (
      <OpeningCompactFooter
        label={props.actionLabel}
        testId={props.actionTestId}
        onAction={props.onAction}
      />
    ));
  const navigation = (): JSX.Element =>
    draw('navigation', () => (
      <BottomTabBar
        aria-label={props.navLabel}
        items={props.tabItems}
        dataSet={{ component: 'AppTabBar' }}
      />
    ));
  return { body, footer, navigation };
}

/** Lightweight opening directory shell matching the application frame geometry without loading full-runtime chrome or routing. */
export function OpeningDirectory(props: OpeningDirectoryProps): JSX.Element {
  const mode = useLayoutMode();
  const wide = (): boolean => mode() === 'wide';
  const { body, footer, navigation } = useOpeningParts(props, wide);
  return (
    <OpeningDirectoryFrame
      mode={mode()}
      wide={wide()}
      header={
        <Show when={wide()}>
          <OpeningWideHeader
            product={props.product}
            mark={props.mark}
            navLabel={props.navLabel}
            navItems={props.navItems}
            account={props.account}
          />
        </Show>
      }
    >
      <Show
        when={wide()}
        fallback={
          <>
            <OpeningCompactScreen
              props={props}
              body={body()}
              footer={footer()}
            />
            {navigation()}
          </>
        }
      >
        <OpeningWideScreen props={props} body={body()} />
      </Show>
    </OpeningDirectoryFrame>
  );
}

export type OverflowMenuTriggerProps = {
  readonly 'aria-label': string;
  readonly onClick: () => void;
  readonly onPreload?: (() => void) | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
  readonly children: JSX.Element;
};

/** Lightweight button face that opens an anchored overflow menu on press. */
export function OverflowMenuTrigger(
  props: OverflowMenuTriggerProps
): JSX.Element {
  return (
    <div class="box shrink max-w-full" data-component="OverflowMenuButton">
      <SdkButton
        class="clickable clickableTint rounded-full overflow-hidden"
        {...dataAttrs(props.dataSet)}
        type="button"
        aria-label={props['aria-label']}
        aria-haspopup="menu"
        aria-expanded="false"
        onClick={() => props.onClick()}
        onPointerEnter={() => props.onPreload?.()}
        onFocus={() => props.onPreload?.()}
      >
        {props.children}
      </SdkButton>
    </div>
  );
}
