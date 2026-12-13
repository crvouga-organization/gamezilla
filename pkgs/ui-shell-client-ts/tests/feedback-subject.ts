const ROW_PX = 48;

function rowLayout() {
  let nextRow = 0;
  function placed<T extends HTMLElement>(node: T): T {
    const box = new DOMRect(16, 16 + nextRow * ROW_PX, 240, 40);
    nextRow += 1;
    node.getBoundingClientRect = () => box;
    return node;
  }
  function control(
    tag: 'button' | 'p',
    testid: string,
    text: string
  ): HTMLElement {
    const node = placed(document.createElement(tag));
    node.dataset['testid'] = testid;
    node.textContent = text;
    return node;
  }
  return { placed, control };
}

type Layout = ReturnType<typeof rowLayout>;

function reportOffer(layout: Layout, offer: () => void): HTMLElement {
  const button = layout.control(
    'button',
    'example-report-bug',
    'Send feedback'
  );
  button.addEventListener('click', offer);
  return button;
}

function workingScreen(layout: Layout, offer: () => void): HTMLElement[] {
  const note = layout.placed(document.createElement('input'));
  note.dataset['testid'] = 'example-note';
  note.setAttribute('aria-label', 'Note');
  const settings = document.createElement('section');
  return [
    layout.control('button', 'example-settings', 'Settings'),
    note,
    settings,
    reportOffer(layout, offer),
  ];
}

type FeedbackSubject = { readonly onReport: () => void } & (
  | { readonly state: 'working' | 'loading' }
  | { readonly state: 'failed'; readonly message: string }
);

export function createFeedbackSubject() {
  const host = document.createElement('aside');
  const application = document.createElement('main');
  document.body.append(host, application);
  return {
    host,
    application,
    start(subject: FeedbackSubject) {
      const layout = rowLayout();
      if (subject.state === 'working')
        application.append(...workingScreen(layout, subject.onReport));
      else if (subject.state === 'failed')
        application.append(
          layout.control('p', 'example-failure', subject.message),
          reportOffer(layout, subject.onReport)
        );
      else
        application.append(layout.control('p', 'example-loading', 'Loading…'));
    },
    close() {
      host.remove();
      application.remove();
    },
  };
}
