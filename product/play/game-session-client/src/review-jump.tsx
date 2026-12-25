import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';

export function ReviewJump(props: {
  readonly current: number;
  readonly total: number;
  readonly prefix: 'game-session' | 'multiplayer';
  readonly onSeek: (ply: number) => void;
  readonly onInvalid?: () => void;
}): JSX.Element {
  const [draft, edit] = createSignal<string | null>(null);
  const [rejected, reject] = createSignal(false);
  const value = () => draft() ?? String(props.current);
  const submit = () => {
    const text = value().trim();
    const ply = Number(text);
    if (
      !/^[0-9]+$/.test(text) ||
      !Number.isSafeInteger(ply) ||
      ply > props.total
    ) {
      if (props.onInvalid) props.onInvalid();
      else reject(true);
      return;
    }
    props.onSeek(ply);
    reject(false);
    edit(null);
  };
  return (
    <Section purpose="editor">
      <Section purpose="field">
        <Field
          meaning="number"
          label={<Trans>Go to move number</Trans>}
          value={value()}
          onEdit={(next) => {
            reject(false);
            edit(next);
          }}
          help={t`0 for the start, ${props.total} for the latest move.`}
          invalid={rejected()}
          error={
            rejected()
              ? t`Enter a whole number from 0 to ${props.total}.`
              : undefined
          }
          errorTestId={`${props.prefix}-review-invalid`}
          onSubmit={submit}
          dataSet={{ testid: `${props.prefix}-review-ply` }}
        />
      </Section>
      <Action
        purpose="alternative"
        label={<Trans>Go</Trans>}
        task="jump"
        run={submit}
        dataSet={{ testid: `${props.prefix}-review-seek` }}
      />
    </Section>
  );
}
