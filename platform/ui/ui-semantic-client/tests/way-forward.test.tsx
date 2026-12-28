import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import type { AppRouter } from '@platform/ui-client/app-router';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';
import {
  Alert,
  Empty,
  Failure,
  Loading,
  Restriction,
} from '../src/semantic-state';
import { FeedbackRecorder, TaskContext, type UiCue } from './task-context';

function mount(content: () => JSX.Element, destination?: AppRouter) {
  const view = renderWithI18n(() => (
    <TaskContext
      scope="content"
      viewport={{ width: 390, height: 844 }}
      destination={destination}
    >
      {content()}
    </TaskContext>
  ));
  flush();
  return view;
}

test.each([390, 1440])(
  'a return from an error has its own cue beside retry at %i px',
  (width) => {
    const heard: UiCue[] = [];
    const view = renderWithI18n(() => (
      <TaskContext scope="content" viewport={{ width, height: 844 }}>
        <FeedbackRecorder record={(cue) => heard.push(cue)}>
          <Failure
            scope="page"
            title="Couldn’t open the game"
            body="Connect to the internet to try again."
            retry={{ label: 'Try again', onClick: () => undefined }}
            secondary={{
              label: 'Back to games',
              cue: 'back',
              onClick: () => undefined,
            }}
          />
          <Failure
            scope="section"
            title="List unavailable"
            body="You can also open a saved list."
            retry={{ onClick: () => undefined }}
            secondary={{ label: 'Open saved list', onClick: () => undefined }}
          />
        </FeedbackRecorder>
      </TaskContext>
    ));
    try {
      view.getByRole('button', { name: 'Try again' }).click();
      view.getByRole('button', { name: 'Back to games' }).click();
      view.getByRole('button', { name: 'Open saved list' }).click();
      expect(heard).toEqual(['retry', 'back', 'press-secondary']);
    } finally {
      view.unmount();
    }
  }
);

test('a dead end with one way out shows it as the primary action', () => {
  let left = 0;
  const view = mount(() => (
    <Failure
      scope="page"
      title="This game can’t be played online"
      body="Open Spaces and pick a game there."
      next={{ label: 'Go to Spaces', onClick: () => left++ }}
    />
  ));
  try {
    const way = view.getByRole('button', { name: 'Go to Spaces' });
    expect(way.getAttribute('data-face')).toBe('primary');
    expect(view.queryByRole('button', { name: 'Retry' })).toBeNull();
    way.click();
    expect(left).toBe(1);
  } finally {
    view.unmount();
  }
});

test('a denied page with no permitted action still offers the way back', () => {
  const visits: string[] = [];
  const router: AppRouter = {
    push: () => undefined,
    replace: (href) => visits.push(String(href)),
    back: () => visits.push('back'),
    canGoBack: () => false,
  };
  const view = mount(
    () => (
      <Restriction
        denial={{
          subject: 'permission',
          title: 'Only the puzzle team can load puzzles',
          dataSet: { testid: 'denial' },
        }}
      />
    ),
    router
  );
  try {
    view.getByRole('button', { name: 'Go back' }).click();
    expect(visits).toEqual(['/']);
  } finally {
    view.unmount();
  }
});

test('a denial inside a task leaves the way forward to the task', () => {
  const view = mount(() => (
    <Restriction
      scope="task"
      denial={{
        subject: 'permission',
        title: 'Export needs a connection',
        dataSet: { testid: 'denial' },
      }}
    />
  ));
  try {
    expect(view.queryByRole('button')).toBeNull();
  } finally {
    view.unmount();
  }
});

test('a list that is coming waits in the shape of its rows and says so', () => {
  const view = mount(() => (
    <Loading scope="page" awaiting="list" caption="Loading your devices…" />
  ));
  try {
    const status = view.getByRole('status');
    expect(status.textContent).toContain('Loading your devices…');
    expect(
      status.querySelectorAll('[data-placeholder]').length
    ).toBeGreaterThan(3);
    expect(status.querySelector('[aria-hidden="true"]')).not.toBeNull();
  } finally {
    view.unmount();
  }
});

test('a failed read says what is left on screen and always retries the same way', () => {
  let retries = 0;
  const retry = () => {
    retries += 1;
  };
  const cases = [
    {
      drawn: () => (
        <Failure read="absent" scope="page" title="No list" retry={retry} />
      ),
      says: 'No listCheck your connection and try again.',
    },
    {
      drawn: () => (
        <Failure
          read="absent"
          scope="page"
          title="No list"
          offline
          retry={retry}
        />
      ),
      says: "You're offline. Connect to the internet, then try again.",
    },
    {
      drawn: () => (
        <Failure read="outdated" scope="section" asOf="10:42" retry={retry} />
      ),
      says: 'This may be out of dateThis is from 10:42.',
    },
  ];
  for (const { drawn, says } of cases) {
    const view = mount(drawn);
    try {
      expect(view.container.textContent).toContain(says);
      view.getByRole('button', { name: 'Try again' }).click();
    } finally {
      view.unmount();
    }
  }
  expect(retries).toBe(cases.length);
});

test('nothing is called empty until the read behind it has finished', () => {
  const [read, setRead] = createSignal<Parameters<typeof Empty>[0]['read']>({
    pending: true,
  });
  const view = mount(() => (
    <Empty
      scope="page"
      read={read()}
      title="No friends yet"
      body="Search for people."
    />
  ));
  const said = () => {
    flush();
    return view.container.textContent;
  };
  try {
    expect(said()).not.toContain('No friends yet');
    expect(view.container.querySelector('[data-placeholder]')).not.toBeNull();
    setRead({
      pending: false,
      failure: { title: 'Friends could not be loaded', retry: () => undefined },
    });
    expect(said()).toContain('Friends could not be loaded');
    expect(said()).not.toContain('No friends yet');
    setRead({ pending: false });
    expect(said()).toContain('No friends yet');
  } finally {
    view.unmount();
  }
});

test('private content is explained in the same words everywhere', () => {
  type Private = Extract<Parameters<typeof Empty>[0], { subject: 'private' }>;
  const ownWords: Private['body'] extends undefined ? true : false = true;
  expect(ownWords).toBe(true);
  const view = mount(() => (
    <Empty scope="section" subject="private" title="Stats are private" />
  ));
  try {
    expect(view.container.textContent).toContain(
      'Stats are privateThey choose who can see this.'
    );
  } finally {
    view.unmount();
  }
});

test('a denial keeps its own explanation behind the same lock', () => {
  const view = mount(() => (
    <Empty scope="page" subject="locked" title="Members only" body="Ask them" />
  ));
  try {
    expect(view.container.textContent).toContain('Members onlyAsk them');
  } finally {
    view.unmount();
  }
});

test('an alert with an action offers its way forward directly inside the alert', () => {
  let runs = 0;
  const view = mount(() => (
    <Alert
      severity="neutral"
      action={{
        label: 'Choose a username',
        run: () => {
          runs += 1;
        },
        dataSet: { testid: 'alert-action' },
      }}
      dataSet={{ testid: 'alert-with-action' }}
    >
      Other people see a stand-in name until you choose a new username
    </Alert>
  ));
  try {
    const alert = view.getByTestId('alert-with-action');
    const button = view.getByTestId('alert-action');
    expect(alert.contains(button)).toBe(true);
    expect(button.textContent).toBe('Choose a username');
    button.click();
    expect(runs).toBe(1);
  } finally {
    view.unmount();
  }
});
