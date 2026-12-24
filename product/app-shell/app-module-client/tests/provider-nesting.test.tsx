import { expect, test } from 'bun:test';
import { defineSubClient } from '@product/app-module-client/client';
import { composeSubClients } from '@product/app-module-client/compose-client';
import { Observation } from '@platform/ui-evidence-client/testing';
import { render } from '@solidjs/testing-library';
import { createContext, useContext } from 'solid-js';

test('tab icons and session children mount under all contributed providers', () => {
  const Outer = createContext<string>();
  const Inner = createContext<string>();
  const first = defineSubClient({
    name: 'outer',
    routes: [],
    chrome: (props) => <Outer value="outer">{props.children}</Outer>,
  });
  const second = defineSubClient({
    name: 'inner',
    routes: [],
    session: (props) => (
      <Inner value={useContext(Outer) + '-inner'}>{props.children}</Inner>
    ),
  });
  const { Chrome, Session } = composeSubClients([first, second]);
  const Child = () => <Observation>{useContext(Inner)}</Observation>;
  const root = document.createElement('div');
  const dispose = render(
    () => (
      <Chrome>
        <Session>
          <Child />
        </Session>
      </Chrome>
    ),
    { container: root }
  ).unmount;
  try {
    expect(root.textContent).toBe('outer-inner');
  } finally {
    dispose();
  }
});
