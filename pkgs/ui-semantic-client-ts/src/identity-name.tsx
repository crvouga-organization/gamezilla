import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { NameText } from '@pkgs/ui-root-client-ts/name-text';
import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';
import { P, Text, type TextProps } from '@pkgs/ui-root-client-ts/text';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import { Heading } from './semantic-content';
import { Status } from './semantic-status';

const identities = {
  mention: { variant: 'body' },
  profile: {},
  player: { variant: 'label' },
  guest: { variant: 'caption' },
  member: { variant: 'rowTitle', lines: 1 },
  participant: { variant: 'body', lines: 3 },
  account: { variant: 'body', lines: 1 },
  author: { variant: 'caption', lines: 1 },
  match: { variant: 'label', lines: 1 },
} as const satisfies Record<string, Pick<TextProps, 'variant' | 'lines'>>;

export type IdentityPurpose = keyof typeof identities;

type IdentityProps = {
  purpose?: IdentityPurpose | undefined;
  name: string;
  automationId?: string | undefined;
  testId?: string | undefined;
};

/** An account name, including its automation disclosure wherever the account appears. */
export function Identity(props: IdentityProps): JSX.Element {
  const plan = (): Pick<TextProps, 'variant' | 'lines'> =>
    identities[props.purpose ?? 'mention'];
  const automation = () => (
    <Show when={props.automationId}>
      {(id) => (
        <Status
          subject="participant"
          label={<Trans>Bot</Trans>}
          meaning="neutral"
          dataSet={{ testid: 'account-automation-' + id() }}
        />
      )}
    </Show>
  );
  return (
    <Switch
      fallback={
        <>
          <Text variant={plan().variant} testId={props.testId}>
            <NameText name={props.name} />
          </Text>
          {automation()}
        </>
      }
    >
      <Match when={props.purpose === 'profile'}>
        <StackHorizontal wrap align="center" gap="xs">
          <Heading purpose="identity" name={props.name} testId={props.testId} />
          {automation()}
        </StackHorizontal>
      </Match>
      <Match when={plan().lines !== undefined}>
        <StackHorizontal align="center" gap="xs">
          <StackVertical shrink>
            <P
              variant={plan().variant}
              lines={plan().lines}
              testId={props.testId}
            >
              <NameText name={props.name} />
            </P>
          </StackVertical>
          {automation()}
        </StackHorizontal>
      </Match>
    </Switch>
  );
}
