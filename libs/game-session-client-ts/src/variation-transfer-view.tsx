import { t } from '@lingui/core/macro';
import { useClipboard } from '@pkgs/device-client-ts/solid';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { ResponseField } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { createMemo, createSignal, Match, Show, Switch } from 'solid-js';
import type { SavedVariation } from './analysis-notebook';
import type { AnalysisLine } from './companion-analysis';
import {
  decodeVariation,
  encodeVariation,
  LINE_LIMIT,
  supportsTransfer,
} from './variation-transfer';

type TransferProps = {
  line: AnalysisLine;
  index: number;
  restore: (entry: SavedVariation) => boolean;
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

function ShareSelected(props: Pick<TransferProps, 'line' | 'index'>) {
  const actions = () => props.line.variation().map((move) => move.action);
  const code = createMemo(() =>
    encodeVariation(props.line.source, props.index, actions())
  );
  return (
    <Show when={actions().length}>
      <Narrative purpose="metadata">
        <Trans>
          Share the position before move {props.index + 1} and your selected
          continuation. Names, notes and practice results stay private.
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

function OpenShared(props: Pick<TransferProps, 'line' | 'restore'>) {
  const [value, change] = createSignal('');
  const [invalid, flag] = createSignal(false);
  const edit = (text: string) => {
    change(text);
    flag(false);
  };
  function open() {
    const entry = decodeVariation(props.line.source, value());
    if (!entry || !props.restore(entry)) flag(true);
  }
  return (
    <>
      <ResponseField
        meaning="description"
        label={t`Paste a Gamezilla line`}
        value={value()}
        onEdit={edit}
        help={t`Open a line from the same game and move. You can save it after reviewing it.`}
        limit={LINE_LIMIT + 1}
        invalid={invalid()}
        testId="companion-line-input"
      />
      <Show when={invalid()}>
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
        label={<Trans>Open shared line</Trans>}
        run={open}
        disabled={!value().trim()}
        dataSet={{ testid: 'companion-line-open' }}
      />
    </>
  );
}

export function VariationTransfer(props: TransferProps) {
  const [expanded, toggle] = createSignal(false);
  return (
    <Show when={supportsTransfer(props.line.source)}>
      <Action
        purpose="alternative"
        label={
          expanded() ? (
            <Trans>Close line sharing</Trans>
          ) : (
            <Trans>Share or open a line</Trans>
          )
        }
        expanded={expanded()}
        run={() => toggle(!expanded())}
        dataSet={{ testid: 'companion-line-share' }}
      />
      <Show when={expanded()}>
        <Section purpose="sequence">
          <ShareSelected line={props.line} index={props.index} />
          <OpenShared line={props.line} restore={props.restore} />
        </Section>
      </Show>
    </Show>
  );
}
