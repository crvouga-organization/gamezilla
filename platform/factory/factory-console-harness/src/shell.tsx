import {
  ArrowRotateLeft,
  ArrowsRotateRight,
  ArrowUpRightFromSquare,
  ClockArrowRotateLeft,
  CodePullRequest,
  Factory,
  Gear,
  LayoutCellsLarge,
  LayoutColumns3,
  ListCheck,
  Magnifier,
  Pause,
  Play,
  Pulse,
} from '@gravity-ui/icons';
import { Button, Kbd, Separator, Tooltip } from '@heroui/react';
import { Sidebar } from '@heroui-pro/react/sidebar';
import type { Overview } from '@platform/factory-console-shared/overview';
import { countRuns } from '@platform/factory-console-shared/runs';
import {
  relativeTime,
  utcTime,
} from '@platform/factory-console-shared/time-text';
import type { PageId } from '@platform/factory-console-shared/view-state';
import type { ReactNode } from 'react';
import { ActionButton, type IconType } from './layout-parts';
import { HealthChip, Tag, type Tone } from './status-chips';
import { useConsole } from './use-console';

export const PAGE_INFO: Readonly<
  Record<PageId, { readonly title: string; readonly icon: IconType }>
> = {
  overview: { title: 'Overview', icon: LayoutCellsLarge },
  board: { title: 'Board', icon: LayoutColumns3 },
  'pull-requests': { title: 'Pull requests', icon: CodePullRequest },
  'work-items': { title: 'Work items', icon: ListCheck },
  runs: { title: 'Runs', icon: Pulse },
  settings: { title: 'Settings', icon: Gear },
};

const MAIN_PAGES: readonly PageId[] = [
  'overview',
  'board',
  'pull-requests',
  'work-items',
  'runs',
];

type Badge = { readonly text: string; readonly tone: Tone };

function badges(
  overview: Overview | undefined
): Partial<Record<PageId, Badge>> {
  if (!overview) return {};
  const failed = countRuns(overview.runs).failed;
  const items = (overview.queue?.length ?? 0) + (overview.triage?.length ?? 0);
  return {
    'pull-requests': {
      text: String(overview.requests?.length ?? 0),
      tone: 'default',
    },
    'work-items': { text: String(items), tone: 'default' },
    ...(failed > 0 ? { runs: { text: String(failed), tone: 'danger' } } : {}),
  };
}

function NavItem({
  page,
  badge,
}: {
  readonly page: PageId;
  readonly badge: Badge | undefined;
}) {
  const view = useConsole();
  const { title, icon: Icon } = PAGE_INFO[page];
  return (
    <Sidebar.MenuItem
      id={page}
      textValue={title}
      isCurrent={view.page === page}
      onAction={() => view.navigate(page)}
    >
      <Sidebar.MenuIcon>
        <Icon width={16} height={16} aria-hidden="true" />
      </Sidebar.MenuIcon>
      <Sidebar.MenuLabel>{title}</Sidebar.MenuLabel>
      {badge && (
        <Sidebar.MenuChip>
          <Tag tone={badge.tone}>{badge.text}</Tag>
        </Sidebar.MenuChip>
      )}
    </Sidebar.MenuItem>
  );
}

function Brand() {
  const { title, data } = useConsole();
  return (
    <Sidebar.Header className="px-3 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-accent/25 bg-accent/15 text-accent">
          <Factory width={16} height={16} aria-hidden="true" />
        </div>
        <div
          data-sidebar="label"
          className="flex min-w-0 flex-1 flex-col gap-0.5"
        >
          <span className="truncate text-sm font-semibold text-foreground">
            {title}
          </span>
          <span className="truncate text-xs text-muted">
            {data.overview?.name ?? 'Connecting…'}
          </span>
        </div>
      </div>
    </Sidebar.Header>
  );
}

function HomeLink() {
  const { data, health } = useConsole();
  const home = data.overview?.links['home'];
  return (
    <Sidebar.Footer className="border-t border-separator p-3">
      <div
        data-sidebar="label"
        className="flex min-w-0 flex-col items-start gap-2"
      >
        <HealthChip health={health} />
        {home && (
          <a
            href={home}
            target="_blank"
            rel="noopener noreferrer"
            className="flex max-w-full min-w-0 items-center gap-1.5 text-xs text-muted transition-colors hover:text-foreground"
          >
            <span className="truncate">{data.overview?.name}</span>
            <ArrowUpRightFromSquare
              width={12}
              height={12}
              aria-hidden="true"
              className="shrink-0"
            />
          </a>
        )}
      </div>
    </Sidebar.Footer>
  );
}

function Navigation() {
  const { data } = useConsole();
  const shown = badges(data.overview);
  return (
    <>
      <Brand />
      <Sidebar.Content>
        <Sidebar.Group>
          <Sidebar.Menu aria-label="Pages">
            {MAIN_PAGES.map((page) => (
              <NavItem key={page} page={page} badge={shown[page]} />
            ))}
          </Sidebar.Menu>
        </Sidebar.Group>
        <Sidebar.Separator />
        <Sidebar.Group>
          <Sidebar.Menu aria-label="Configuration">
            <NavItem page="settings" badge={undefined} />
          </Sidebar.Menu>
        </Sidebar.Group>
      </Sidebar.Content>
      <HomeLink />
    </>
  );
}

function IconAction({
  icon: Icon,
  label,
  spin = false,
  isDisabled = false,
  onPress,
}: {
  readonly icon: IconType;
  readonly label: string;
  readonly spin?: boolean;
  readonly isDisabled?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Tooltip delay={400}>
      <Tooltip.Trigger>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label={label}
          isDisabled={isDisabled}
          onPress={onPress}
        >
          <Icon
            width={15}
            height={15}
            aria-hidden="true"
            className={spin ? 'animate-spin' : ''}
          />
        </Button>
      </Tooltip.Trigger>
      <Tooltip.Content>{label}</Tooltip.Content>
    </Tooltip>
  );
}

function SearchButton() {
  const { open } = useConsole();
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        aria-label="Search"
        className="hidden lg:inline-flex"
        onPress={() => open('palette')}
      >
        <span className="inline-flex items-center gap-2 text-muted">
          <Magnifier width={14} height={14} aria-hidden="true" />
          <span className="text-xs">Search</span>
          <Kbd className="gap-1">
            <Kbd.Abbr keyValue="command" />
            <Kbd.Content>K</Kbd.Content>
          </Kbd>
        </span>
      </Button>
      <span className="lg:hidden">
        <IconAction
          icon={Magnifier}
          label="Search"
          onPress={() => open('palette')}
        />
      </span>
    </>
  );
}

function FactoryControls() {
  const { data, actions, open } = useConsole();
  const blocked = actions.busy || !data.overview;
  return (
    <div className="flex shrink-0 items-center gap-2">
      {data.overview?.status?.paused ? (
        <ActionButton
          icon={ArrowRotateLeft}
          label="Resume"
          isDisabled={blocked}
          onPress={actions.resume}
        />
      ) : (
        <ActionButton
          icon={Pause}
          label="Pause"
          tone="danger-soft"
          isDisabled={blocked}
          onPress={() => open('pause')}
        />
      )}
      <ActionButton
        icon={Play}
        label="Start run"
        tone="primary"
        isDisabled={blocked}
        onPress={actions.startRun}
      />
    </div>
  );
}

function TopBar() {
  const { page, data, now, health, actions, open } = useConsole();
  const updated = data.overview
    ? `Updated ${relativeTime(data.overview.fetchedAt, now)} · ${utcTime(data.overview.fetchedAt)}`
    : 'Refresh';
  return (
    <header className="sticky top-0 z-30 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-separator bg-background/85 px-4 py-2 backdrop-blur-md sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <Sidebar.Trigger aria-label="Toggle navigation" />
        <Separator orientation="vertical" className="h-4" />
        <h1 className="truncate text-base font-semibold text-foreground">
          {PAGE_INFO[page].title}
        </h1>
        <span className="hidden sm:inline-flex">
          <HealthChip health={health} />
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <SearchButton />
        <IconAction
          icon={ClockArrowRotateLeft}
          label={`Activity (${actions.activity.length})`}
          onPress={() => open('activity')}
        />
        <IconAction
          icon={ArrowsRotateRight}
          label={updated}
          spin={data.refreshing}
          isDisabled={data.refreshing}
          onPress={data.refresh}
        />
        <Separator
          orientation="vertical"
          className="mx-1 hidden h-4 sm:block"
        />
        <FactoryControls />
      </div>
    </header>
  );
}

export function Shell({ children }: { readonly children: ReactNode }) {
  return (
    <Sidebar.Provider variant="inset" collapsible="icon" toggleShortcut="mod+b">
      <Sidebar>
        <Navigation />
        <Sidebar.Rail />
      </Sidebar>
      <Sidebar.Mobile>
        <Navigation />
      </Sidebar.Mobile>
      <Sidebar.Main className="flex min-w-0 flex-1 flex-col bg-background">
        <TopBar />
        <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </div>
      </Sidebar.Main>
    </Sidebar.Provider>
  );
}
