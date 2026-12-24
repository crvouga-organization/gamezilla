import { expect, test } from 'bun:test';
import { defineSubClient } from '@product/app-module-client/client';
import { composeSubClients } from '@product/app-module-client/compose-client';
import { Observation } from '@platform/ui-evidence-client/testing';
import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createContext, useContext } from 'solid-js';

const OuterContext = createContext<string>();
const InnerContext = createContext<string>();

function OuterProvider(props: { readonly children: JSX.Element }): JSX.Element {
  return <OuterContext value="outer-value">{props.children}</OuterContext>;
}

function InnerProvider(props: { readonly children: JSX.Element }): JSX.Element {
  const outer = useContext(OuterContext);
  return <InnerContext value={`${outer}+inner`}>{props.children}</InnerContext>;
}

function createComposed() {
  const outer = defineSubClient({
    name: 'outer',
    routes: [],
    chrome: OuterProvider,
    session: OuterProvider,
  });
  const inner = defineSubClient({
    name: 'inner',
    routes: [],
    chrome: InnerProvider,
    session: InnerProvider,
  });
  return composeSubClients([outer, inner]);
}

function mountTree(element: () => JSX.Element): string {
  const host = document.createElement('div');
  const dispose = render(element, { container: host }).unmount;
  try {
    return host.textContent;
  } finally {
    dispose();
  }
}

test('composed Chrome and Session providers preserve outermost-first Solid context', () => {
  const composed = createComposed();
  function Reader(): JSX.Element {
    const outer = useContext(OuterContext);
    const inner = useContext(InnerContext);
    return <Observation>{`${outer}|${inner}`}</Observation>;
  }

  expect(
    mountTree(() => (
      <composed.Chrome>
        <Reader />
      </composed.Chrome>
    ))
  ).toBe('outer-value|outer-value+inner');

  expect(
    mountTree(() => (
      <composed.Session>
        <Reader />
      </composed.Session>
    ))
  ).toBe('outer-value|outer-value+inner');
});
