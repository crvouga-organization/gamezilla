import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Change } from '@platform/ui-semantic-client/semantic-surface';

import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';

export type SyntheticUserCommand = 'pause' | 'resume' | 'restart';

type CommandCopy = {
  readonly button: string;
  readonly title: string;
  readonly message: string;
  readonly submit: string;
  readonly success: string;
  readonly failure: string;
  readonly successBody?: string | undefined;
};

function useCommandCopy(): (command: SyntheticUserCommand) => CommandCopy {
  const { t } = useLingui();
  const copy: Record<SyntheticUserCommand, () => CommandCopy> = {
    pause: () => ({
      button: t`Pause`,
      title: t`Pause this Synthetic User?`,
      message: t`It finishes an ongoing game, then starts nothing new until resumed.`,
      submit: t`Pause`,
      success: t`Paused`,
      failure: t`Couldn't pause this Synthetic User`,
    }),
    resume: () => ({
      button: t`Resume`,
      title: t`Resume this Synthetic User?`,
      message: t`It starts its activities again.`,
      submit: t`Resume`,
      success: t`Resumed`,
      failure: t`Couldn't resume this Synthetic User`,
    }),
    restart: () => ({
      button: t`Restart`,
      title: t`Restart this Synthetic User?`,
      message: t`Its app closes and opens again. It keeps its account, its persona and any ongoing game, and carries on from its current activity.`,
      submit: t`Restart`,
      success: t`Restart requested`,
      failure: t`Couldn't restart this Synthetic User`,
      successBody: t`The Synthetic Population Worker reopens its app and it carries on where it was.`,
    }),
  };
  return (command) => copy[command]();
}

const COMMANDS: readonly SyntheticUserCommand[] = [
  'pause',
  'resume',
  'restart',
];

function CommandButton(props: {
  command: SyntheticUserCommand;
  ask: (command: SyntheticUserCommand) => void;
}): JSX.Element {
  const copy = useCommandCopy();
  return (
    <Action
      scope="choice"
      purpose={props.command === 'resume' ? 'primary' : 'alternative'}
      label={copy(props.command).button}
      run={() => props.ask(props.command)}
      dataSet={{ testid: `synthetic-population-${props.command}` }}
    />
  );
}

function CommandDialogs(props: {
  asking: SyntheticUserCommand | null;
  onClose: () => void;
  command: (value: SyntheticUserCommand) => Promise<void>;
}): JSX.Element {
  const { t } = useLingui();
  const copy = useCommandCopy();
  return (
    <For each={COMMANDS}>
      {(command) => (
        <Change
          consequence="change"
          visible={props.asking === command}
          onClose={() => props.onClose()}
          title={copy(command).title}
          message={copy(command).message}
          operation={() => props.command(command)}
          submitLabel={copy(command).submit}
          successTitle={copy(command).success}
          successBody={copy(command).successBody}
          errorTitle={copy(command).failure}
          errorBody={t`Refresh to see its current state, then try again.`}
          submitDataSet={{ testid: `synthetic-population-${command}-confirm` }}
          successDataSet={{ testid: `synthetic-population-${command}-done` }}
          dismissDataSet={{ testid: `synthetic-population-${command}-dismiss` }}
        />
      )}
    </For>
  );
}

/**
 * The control panel's commands for one Synthetic User, shown only to people
 * who may control it: the one that applies to its state (Pause while it is
 * available, Resume once it is paused, the latter as the way back to
 * normal) beside Restart, with what each does said under them. Each
 * confirms first, then hands over to a dialog of its own for the wait and
 * the outcome, which stays up when the state changes under it.
 */
export function SyntheticUserControls(props: {
  canControl: boolean;
  paused: boolean;
  command: (value: SyntheticUserCommand) => Promise<void>;
}): JSX.Element {
  const [asking, setAsking] = createSignal<SyntheticUserCommand | null>(null);
  return (
    <Show when={props.canControl}>
      <Collection
        scope="topic"
        title={<Trans>Commands</Trans>}
        note={
          <Show
            when={props.paused}
            fallback={
              <Trans>
                A paused Synthetic User finishes an ongoing game and starts
                nothing new until resumed. A restart closes and reopens its app
                and keeps its account, persona and any ongoing game.
              </Trans>
            }
          >
            <Trans>
              Paused: it finishes an ongoing game and starts nothing new until
              resumed. A restart closes and reopens its app and keeps its
              account, persona and any ongoing game.
            </Trans>
          </Show>
        }
      >
        <Section purpose="inspector">
          <Section purpose="quickActions">
            <Show
              when={props.paused}
              fallback={<CommandButton command="pause" ask={setAsking} />}
            >
              <CommandButton command="resume" ask={setAsking} />
            </Show>
            <CommandButton command="restart" ask={setAsking} />
          </Section>
        </Section>
      </Collection>
      <CommandDialogs
        asking={asking()}
        onClose={() => setAsking(null)}
        command={props.command}
      />
    </Show>
  );
}
