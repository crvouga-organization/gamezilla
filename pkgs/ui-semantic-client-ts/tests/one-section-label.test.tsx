import { expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { MenuSectionLayoutProvider } from '@pkgs/ui-root-client-ts/menu-section';
import type { JSX } from '@solidjs/web';
import type { HeadingPurpose } from '../src/content-policy';
import { confirmationPolicy } from '../src/interaction-policy';
import { Collection, Entry } from '../src/semantic-collection';
import { Heading } from '../src/semantic-content';
import { Alert, Empty, Recovery } from '../src/semantic-state';
import { TaskContext } from './task-context';

const TYPE_CLASSES = [
  'textTitle',
  'textHeading',
  'textSubtitle',
  'textNavigationTitle',
  'textLabel',
  'textSectionLabel',
  'textBody',
  'textCaption',
];

function typeOf(element: Element | null | undefined): string[] {
  return TYPE_CLASSES.filter((name) => element?.classList.contains(name));
}

function lookOf(width: number, content: () => JSX.Element, name: string) {
  const view = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width, height: 800 }}>
      {content()}
    </TaskContext>
  ));
  try {
    const element = view.getByText(name);
    return {
      type: typeOf(element),
      muted: element.classList.contains('text-text-secondary'),
    };
  } finally {
    view.unmount();
  }
}

function collection(layout: 'stacked' | 'aside') {
  return (
    <MenuSectionLayoutProvider layout={() => layout}>
      <Collection scope="topic" title="Your account">
        <Entry behavior="read" title="Email" />
      </Collection>
    </MenuSectionLayoutProvider>
  );
}

test.each([390, 1440])(
  'a page section and a settings group carry one label at width %d',
  (width) => {
    const section = lookOf(
      width,
      () => <Heading purpose="section">Hosting 2 spaces</Heading>,
      'Hosting 2 spaces'
    );
    expect(section).toEqual({ type: ['textSectionLabel'], muted: false });
    expect(lookOf(width, () => collection('stacked'), 'Your account')).toEqual(
      section
    );
    expect(lookOf(width, () => collection('aside'), 'Your account')).toEqual(
      section
    );
  }
);

test('a page that cannot show its place titles it like an empty page', () => {
  const recovery = lookOf(
    390,
    () => (
      <Recovery cause="unknown-route" title="Page not found" body="Gone">
        {null}
      </Recovery>
    ),
    'Page not found'
  );
  const empty = lookOf(
    390,
    () => <Empty scope="page" title="Find your friends" body="Type a name" />,
    'Find your friends'
  );
  expect(recovery.type).toEqual(empty.type);
});

test('a missing connection reads as the same warning wherever it stops something', () => {
  const view = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 800 }}>
      <Alert cause="offline">Connect to search everyone.</Alert>
    </TaskContext>
  ));
  try {
    const notice = view
      .getByText('Connect to search everyone.')
      .closest('[data-component="Notice"]');
    expect(notice?.getAttribute('data-tone')).toBe('warning');
  } finally {
    view.unmount();
  }
});

test('nothing can ask for a second section label, a second offline tone or a mild way out', () => {
  type AlertProps = Parameters<typeof Alert>[0];
  const checked: [
    'stage' extends HeadingPurpose ? false : true,
    'group' extends HeadingPurpose ? false : true,
    'item' extends HeadingPurpose ? false : true,
    'listing' extends HeadingPurpose ? false : true,
    { cause: 'offline'; severity: 'info'; children: null } extends AlertProps
      ? false
      : true,
  ] = [true, true, true, true, true];
  expect(checked.every(Boolean)).toBe(true);
  for (const consequence of ['leave', 'end-session', 'delete'] as const)
    expect(confirmationPolicy(consequence).variant).toBe('destructive');
});
