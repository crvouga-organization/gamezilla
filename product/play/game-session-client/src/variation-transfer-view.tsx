import { t } from '@lingui/core/macro';
import { useClipboard } from '@platform/device-client/solid';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { ResponseField } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { createMemo, createSignal, Match, Show, Switch } from 'solid-js';
import type { AnalysisLine, PreparedVariation } from './companion-analysis';
import {
  decodeVariation,
  encodeSelectedVariation,
  LINE_LIMIT,
  supportsTransfer,
} from './variation-transfer';

type TransferProps = {
  line: AnalysisLine;
  restore: (entry: PreparedVariation) => boolean;
};

function CopyLine(props: { code: string }) {
  const clipboard = useClipboard();
  const [status, set] = createSignal<'ready' | 'copying' | 'copied' | 'failed'>(
    'ready'
  );
  async function copy() {
    if (status() === 'copying') return;
    set('copying');
    try {
      await clipboard.writeText(props.code);
      set('copied');
    } catch {
      set('failed');
    }
  }
  return (
    <>
      <Action
        purpose="alternative"
        label={
          <Switch fallback={<Trans>Copy line</Trans>}>
            <Match when={status() === 'copied'}>
              <Trans>Line copied</Trans>
            </Match>
            <Match when={status() === 'failed'}>
              <Trans>Copy failed. Retry</Trans>
            </Match>
          </Switch>
        }
        run={() => void copy()}
        disabled={status() === 'copying'}
        dataSet={{ testid: 'companion-line-copy' }}
      />
      <Narrative purpose="reference" testId="companion-line-code">
        {props.code}
      </Narrative>
    </>
  );
}

function ShareSelected(props: Pick<TransferProps, 'line'>) {
  const code = createMemo(() => encodeSelectedVariation(props.line));
  return (
    <Show when={props.line.variation().length}>
      <Narrative purpose="metadata">
        <Trans>
          Share the position before move {props.line.index + 1} and your
          selected continuation. Names, notes and practice results stay private.
        </Trans>
      </Narrative>
      <Show
        when={code()}
        keyed
        fallback={
          <Narrative purpose="metadata">
            <Trans>
              Can’t share this line. Choose a valid continuation of up to 128
              moves.
            </Trans>
          </Narrative>
        }
      >
        {(text) => <CopyLine code={text} />}
      </Show>
    </Show>
  );
}

function useSharedLine(props: TransferProps, close: () => void) {
  const [value, change] = createSignal('');
  const [invalid, flag] = createSignal(false);
  const edit = (text: string) => {
    change(text);
    flag(false);
  };
  function open() {
    const entry = decodeVariation(props.line.source, value());
    if (!entry || !props.restore(entry)) {
      flag(true);
      return;
    }
    edit('');
    close();
  }
  return { value, invalid, edit, open };
}

function OpenShared(props: { draft: ReturnType<typeof useSharedLine> }) {
  return (
    <>
      <ResponseField
        meaning="description"
        label={t`Paste an analysis line`}
        value={props.draft.value()}
        onEdit={props.draft.edit}
        help={t`Open a line from the same game and move. You can save it after reviewing it.`}
        limit={LINE_LIMIT + 1}
        invalid={props.draft.invalid()}
        testId="companion-line-input"
      />
      <Show when={props.draft.invalid()}>
        <Narrative
          purpose="metadata"
          update="event"
          testId="companion-line-invalid"
        >
          <Trans>
            Check that the code is complete and the starting position matches
            this game. Your line hasn’t changed.
          </Trans>
        </Narrative>
      </Show>
      <Action
        purpose="primary"
        label={<Trans>Open shared line</Trans>}
        run={props.draft.open}
        disabled={!props.draft.value().trim()}
        dataSet={{ testid: 'companion-line-open' }}
      />
    </>
  );
}

export function VariationTransfer(props: TransferProps) {
  const [visible, show] = createSignal(false);
  const close = () => show(false);
  const draft = useSharedLine(props, close);
  return (
    <Show when={supportsTransfer(props.line.source)}>
      <Action
        purpose="alternative"
        label={<Trans>Share or open a line</Trans>}
        opens="dialog"
        run={() => show(true)}
        dataSet={{ testid: 'companion-line-share' }}
      />
      <Surface
        purpose="review"
        visible={visible()}
        title={<Trans>Share or open a line</Trans>}
        onClose={close}
        closeDataSet={{ testid: 'companion-line-share-close' }}
      >
        <Section purpose="sequence">
          <ShareSelected line={props.line} />
          <OpenShared draft={draft} />
        </Section>
      </Surface>
    </Show>
  );
}
