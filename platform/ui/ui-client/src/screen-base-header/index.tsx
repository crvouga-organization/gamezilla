import { useShownChoice } from '@platform/clock-client/shown-choice';
import type { JSX } from '@solidjs/web';
import { children, createMemo, Show } from 'solid-js';
import { ActionBar } from '../action-bar/index';
import { useActionBarChrome } from '../action-bar-chrome';
import { BackIconButton } from '../back-icon-button/index';
import {
  deriveHeaderLayout,
  hasScreenBaseActions,
  partitionScreenBaseActions,
} from '../screen-base-logic';
import type { ScreenBaseHeaderProps } from '../screen-base-types';
import { useScreenTitleContext } from '../screen-title-context/index';
import { TopBar } from '../top-bar/index';
import { TopBarTitle } from '../top-bar-title/index';
import { useBreadcrumbClick } from '../use-breadcrumb-nav';

const MIN_BACK_BUTTON_SIZE = 44;

function HeaderTrailing(props: ScreenBaseHeaderProps): JSX.Element {
  const chrome = useActionBarChrome();
  const partition = createMemo(() =>
    partitionScreenBaseActions(props.actions ?? [])
  );
  return (
    <>
      <Show when={hasScreenBaseActions(partition())}>
        <ActionBar
          items={partition().iconItems}
          textActions={partition().textActions}
          buttonSize={chrome().buttonSize}
          gap={chrome().gap}
          renderMenu={props.renderActionsMenu}
          overflowDataSet={{ testid: 'header-overflow-menu' }}
        />
      </Show>
      <Show
        when={
          props.globalTrailing !== undefined && props.globalTrailing !== null
        }
      >
        <div class="box shrink-0 flex-row items-center">
          {props.globalTrailing}
        </div>
      </Show>
    </>
  );
}

function HeaderLeading(props: {
  leading: JSX.Element | undefined;
  showBack: boolean;
  onBack: () => void;
}): JSX.Element {
  const chrome = useActionBarChrome();
  const { opening, openAfterShowing } = useShownChoice();
  return (
    <>
      {props.leading}
      <Show when={props.showBack}>
        <div class={['box', { '-ml-2': props.leading === undefined }]}>
          <BackIconButton
            size={Math.max(chrome().buttonSize, MIN_BACK_BUTTON_SIZE)}
            onClick={() => openAfterShowing('back', props.onBack)}
            busy={opening() !== undefined}
            dataSet={{ testid: 'nav-back' }}
          />
        </div>
      </Show>
    </>
  );
}

/**
 * App screen header. The `TopBar` stays above the scroller as its title wraps.
 *
 * Slot mapping:
 *   - `leading`  -> caller-supplied leading content + auto back button.
 *   - `center`   -> page title (from breadcrumbs) in the `heading` role,
 *                   left-aligned after the back control so it lines up with
 *                   the left-aligned body.
 *   - `trailing` -> responsive action bar (header actions) + global chrome.
 *
 * The hairline under the bar shows only once the body has scrolled
 * (`scrolled`); at rest the bar and the page are one canvas.
 */
export function ScreenBaseHeader(props: ScreenBaseHeaderProps): JSX.Element {
  const titleCtx = useScreenTitleContext();
  const resolveClick = useBreadcrumbClick();
  const layout = createMemo(() => deriveHeaderLayout(props.breadcrumbs));
  const showTitle = (): boolean =>
    props.hideTitle !== true &&
    (props.largeTitle === true ? (titleCtx?.showInTopBar() ?? false) : true);
  const hasTitle = (): boolean =>
    showTitle() && layout().title !== undefined && layout().title !== null;
  const hasTrailing = (): boolean =>
    (props.actions?.length ?? 0) > 0 ||
    (globalTrailing() !== undefined && globalTrailing() !== null);
  const globalTrailing = children(() => props.globalTrailing);
  const leading = children(() => props.leading);
  const onBack = (): void => {
    const crumb = layout().backCrumb;
    if (crumb !== undefined) resolveClick(crumb)?.();
  };
  return (
    <TopBar
      centerAlign="start"
      divider={props.scrolled === true}
      dataSet={{ component: 'ScreenBaseHeader' }}
      leading={
        leading() !== undefined || layout().showBack ? (
          <HeaderLeading
            leading={leading()}
            showBack={layout().showBack}
            onBack={onBack}
          />
        ) : undefined
      }
      center={
        <Show when={hasTitle()}>
          <div
            class={[
              'box min-w-0 max-w-full',
              { topBarTitleReveal: props.largeTitle === true },
            ]}
          >
            <TopBarTitle
              label={layout().title}
              size={
                leading() === undefined && !layout().showBack
                  ? 'large'
                  : 'regular'
              }
            />
          </div>
        </Show>
      }
      trailing={
        <Show when={hasTrailing()}>
          <HeaderTrailing {...props} globalTrailing={globalTrailing()} />
        </Show>
      }
    />
  );
}
