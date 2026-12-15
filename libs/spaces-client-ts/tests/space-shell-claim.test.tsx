import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import {
  ClaimSpaceShell,
  SpaceShellClaimFrame,
  type SpaceShellSlot,
} from '@pkgs/space-ui-client-ts/testing';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';

import { cleanup } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush, onSettled, Show } from 'solid-js';

afterEach(cleanup);

const shell = (Content: SpaceShellSlot): JSX.Element => (
  <Section purpose="process" testId="shell">
    <Content />
  </Section>
);

function shells(container: HTMLElement): number {
  return container.querySelectorAll('[data-testid="shell"]').length;
}

test('an unclaimed screen is wrapped in the shell once', () => {
  const { container, getByTestId } = renderWithI18n(() => (
    <SpaceShellClaimFrame shell={shell}>
      <Section purpose="process" testId="screen">
        <Narrative purpose="body">{'Games'}</Narrative>
      </Section>
    </SpaceShellClaimFrame>
  ));
  expect(shells(container)).toBe(1);
  expect(
    container
      .querySelector('[data-testid="shell"]')
      ?.contains(getByTestId('screen'))
  ).toBe(true);
});

test('a claiming screen is rendered bare from its first render', () => {
  const seen: number[] = [];
  const { container, getByTestId } = renderWithI18n(() => (
    <SpaceShellClaimFrame
      shell={(Content) => {
        seen.push(1);
        return shell(Content);
      }}
    >
      <ClaimSpaceShell />
      <Section purpose="process" testId="screen">
        <Narrative purpose="body">{'Chess'}</Narrative>
      </Section>
    </SpaceShellClaimFrame>
  ));
  expect(shells(container)).toBe(0);
  expect(seen).toEqual([]);
  expect(getByTestId('screen').textContent).toBe('Chess');
});

test('flipping the claim moves the screen without recreating it', () => {
  const [claimed, setClaimed] = createSignal(false);
  let mounts = 0;
  function Screen(): JSX.Element {
    onSettled(() => {
      mounts += 1;
    });
    return (
      <>
        <Show when={claimed()}>
          <ClaimSpaceShell />
        </Show>
        <Section purpose="process" testId="screen">
          <Narrative purpose="body">{'History'}</Narrative>
        </Section>
      </>
    );
  }
  const { container, getByTestId } = renderWithI18n(() => (
    <SpaceShellClaimFrame shell={shell}>
      <Screen />
    </SpaceShellClaimFrame>
  ));
  const node = getByTestId('screen');
  expect(shells(container)).toBe(1);
  setClaimed(true);
  flush();
  expect(shells(container)).toBe(0);
  expect(getByTestId('screen')).toBe(node);
  setClaimed(false);
  flush();
  expect(shells(container)).toBe(1);
  expect(getByTestId('screen')).toBe(node);
  expect(container.querySelectorAll('[data-testid="screen"]')).toHaveLength(1);
  expect(mounts).toBe(1);
});
