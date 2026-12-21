import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { ScreenMirror } from '@pkgs/ui-root-client-ts/screen-mirror';
import { useThemeHost } from '@pkgs/ui-root-client-ts/theme-context';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import {
  SessionStatus,
  Status,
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
function LiveIndicator(props: {
  frame: LiveFrame;
  stalled: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const updated = useEventTime(() =>
    new Date(props.frame.capturedAtMs).toISOString()
  );
  const caption = () => {
    const when = updated();
    return props.stalled ? t`Last picture ${when}` : t`Updated ${when}`;
  };
  return (
    <Section purpose="identity">
      <Show when={props.stalled} fallback={<SessionStatus state="live" />}>
        <Status
          subject="participant"
          meaning="warning"
          signal="offline"
          label={t`Not updating`}
          dataSet={{ testid: 'live-watch-stalled' }}
        />
      </Show>
      <Narrative purpose="annotation">{caption()}</Narrative>
    </Section>
  );
}

const WIDE_MIRROR_ROOM = 'calc(100dvh - 17rem)';

/**
 * Report the most recent frame for the selected user or the absence of a
 * frame: whether the picture is live or has stopped arriving, what it shows
 * and what it leaves out, then the screen itself. On a wide screen the
 * picture is sized so the whole of their screen stays in view.
 */
export function Observation(props: {
  username: string;
  frame: LiveFrame | null;
  /** Pictures have stopped arriving: the last one stays, marked as old. */
  stalled?: boolean | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const mode = useLayoutMode();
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
          <LiveIndicator frame={frame()} stalled={props.stalled === true} />
          <Narrative purpose="metadata">
            <Trans>
              Their screen as they see it. What they type and email addresses
              are hidden.
            </Trans>
          </Narrative>
          <ScreenMirror
            title={t`${props.username}'s screen`}
            html={frame().html}
            maxHeight={mode() === 'wide' ? WIDE_MIRROR_ROOM : undefined}
            dataSet={{ testid: 'live-watch-screen' }}
          />
        </Section>
      )}
    </Show>
  );
}
