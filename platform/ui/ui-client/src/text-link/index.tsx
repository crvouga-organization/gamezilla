import { Trans } from '@platform/lingui-solid-client/macro';
import { componentId } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { ArrowUpRightIcon } from '../create-icon/index';
import { Icon } from '../icon/index';
import { spaced } from '../layout-classes';
import { LinkHost } from '../link-host';
import { useUiCue } from '../theme-context/index';
import { VisuallyHidden } from '../visually-hidden/index';

type TextLinkVariant = 'inline' | 'standalone';

export type TextLinkTone = 'tint' | 'default' | 'secondary' | 'destructive';

export type TextLinkProps = {
  /**
   * Where it leads. `null` while that is still on its way: the link already
   * takes its room and says that it is not there yet.
   */
  href: string | null;
  children: JSX.Element;
  /** Default `inline`. */
  variant?: TextLinkVariant | undefined;
  /** Default `tint`. */
  tone?: TextLinkTone | undefined;
  /** Leaves the app: a new tab, an outward arrow. */
  external?: boolean | undefined;
  /** Save the target under this file name instead of opening it. */
  download?: string | undefined;
  /** Handle a plain click in place of the browser (default prevented). */
  onPress?: (() => void) | undefined;
  /** Rendered as `data-testid`. */
  testId?: string | undefined;
  'aria-label'?: string | undefined;
};

const TONE: Readonly<Record<TextLinkTone, string>> = {
  tint: '',
  default: 'text-text hover:text-text',
  secondary: 'text-text-secondary hover:text-text',
  destructive: 'text-destructive hover:text-destructive',
};

const VARIANT: Readonly<Record<TextLinkVariant, string>> = {
  inline: '',
  standalone:
    'text textLabel inline-flex self-start items-center min-h-ui-control-md',
};

const ON_ITS_WAY = 'text-text-secondary no-underline';

function linkClass(link: TextLinkProps): string {
  return spaced([
    'textLink rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
    VARIANT[link.variant ?? 'inline'],
    link.href === null ? ON_ITS_WAY : TONE[link.tone ?? 'tint'],
  ]);
}

function isModifiedClick(event: MouseEvent): boolean {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

/**
 * `TextLink` -- a link that reads as text: a real `<a href>`, so it works
 * without JavaScript, opens in a new tab like any link, and an in-app path
 * is handled by the app router's link interception (the same as
 * `Pressable` with an `href`).
 *
 * - `variant="inline"` (default) sits inside a sentence and takes the
 *   surrounding type; `standalone` is a link on its own line, in the label
 *   role, with a 44px target.
 * - `tone` colors it: `tint` (default) for a link in running text,
 *   `default` / `secondary` for quiet links, `destructive` for a link that
 *   removes something.
 * - `external` opens in a new tab (`target="_blank"`, `rel="noopener
 *   noreferrer"`) and adds an outward arrow and an "opens in a new tab"
 *   announcement.
 * - `download` saves the target instead of opening it, under that file
 *   name (a `data:` or same-origin URL).
 * - `onPress` handles a plain click in place of the browser (the default is
 *   prevented); a modified click (new tab, new window) stays the browser's.
 * - `href={null}` holds the link's place while its target is still being
 *   made, so that nothing below it moves once the target is there.
 *
 * @example
 * ```tsx
 * <P>{t`By continuing you accept the`} <TextLink href="/terms">{t`terms`}</TextLink>.</P>
 * <TextLink href={docsUrl} external variant="standalone">{t`Read the guide`}</TextLink>
 * <TextLink href={csvUrl()} download="games.csv" variant="standalone">{t`Download your games`}</TextLink>
 * ```
 */
export function TextLink(props: TextLinkProps): JSX.Element {
  const cue = useUiCue();
  const external = (): boolean => props.external === true;
  const onItsWay = () => (props.href === null ? 'true' : undefined);
  return (
    <LinkHost
      class={linkClass(props)}
      href={props.href ?? undefined}
      role={props.href === null ? 'link' : undefined}
      aria-disabled={onItsWay()}
      aria-busy={onItsWay()}
      target={external() ? '_blank' : undefined}
      rel={external() ? 'noopener noreferrer' : undefined}
      download={props.download}
      data-testid={props.testId}
      data-component={componentId('TextLink')}
      data-variant={props.variant ?? 'inline'}
      aria-label={props['aria-label']}
      onClick={(event) => {
        if (props.href === null || isModifiedClick(event)) return;
        cue(props.tone === 'destructive' ? 'press-destructive' : 'forward');
        if (props.onPress === undefined) return;
        event.preventDefault();
        props.onPress();
      }}
    >
      {props.children}
      <Show when={external()}>
        <span class="inline-flex align-middle ps-ui-xs" aria-hidden="true">
          <Icon icon={ArrowUpRightIcon} size="sm" tone="inherit" />
        </span>
        <VisuallyHidden>
          <Trans>(opens in a new tab)</Trans>
        </VisuallyHidden>
      </Show>
    </LinkHost>
  );
}
