import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { ScreenMirror } from '@pkgs/ui-root-client-ts/screen-mirror';
import { useThemeHost } from '@pkgs/ui-root-client-ts/theme-context';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import {
  SessionStatus,
  useEventTime,
} from '@pkgs/ui-semantic-client-ts/semantic-status';
import { sanitizeDomSnapshot } from '@pkgs/ui-testing-root-shared-ts/dom-sanitizer';
import type { JSX } from '@solidjs/web';
import { Show, untrack } from 'solid-js';

export function captureScreen(
  source: Document | Element,
  secrets: readonly string[]
): string {
  const { html } = sanitizeDomSnapshot(source, secrets, 'screen');
  if ('documentElement' in source || source.tagName === 'BODY') return html;
  return ('<body>' + html + '</body>').slice(0, 400_000);
}
type LiveFrame = { capturedAtMs: number; html: string };
export function useScreenReport(
  secrets: () => readonly string[]
): () => string | null {
  const host = useThemeHost();
  return () =>
    untrack(() => {
      const source =
        host() ?? (typeof document === 'undefined' ? undefined : document);
      return source === undefined ? null : captureScreen(source, secrets());
    });
}
function LiveIndicator(props: { frame: LiveFrame }): JSX.Element {
  const { t } = useLingui();
  const updated = useEventTime(() =>
    new Date(props.frame.capturedAtMs).toISOString()
  );
  const caption = () => {
    const when = updated();
    return t`Updated ${when}`;
  };
  return (
    <Section purpose="identity">
      <SessionStatus state="live" />
      <Narrative purpose="annotation">{caption()}</Narrative>
    </Section>
  );
}

/** Report the most recent frame for the selected user or the absence of a frame. */
export function Observation(props: {
  username: string;
  frame: LiveFrame | null;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.frame}
      fallback={
        <Loading
          scope="section"
          caption={<Trans>Waiting for their screen…</Trans>}
        />
      }
    >
      {(frame) => (
        <Section purpose="monitor">
          <LiveIndicator frame={frame()} />
          <ScreenMirror
            title={t`${props.username}'s screen`}
            html={frame().html}
            dataSet={{ testid: 'live-watch-screen' }}
          />
        </Section>
      )}
    </Show>
  );
}
