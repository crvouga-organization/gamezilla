import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createUniqueId, onSettled } from 'solid-js';
import { ContentScreen } from '../content-screen/index';
import {
  type FormActionsFooterProps,
  FormActionsFooterView,
  useFormActions,
} from '../form-actions-footer/index';
import type { ScreenBaseProps } from '../screen-base-types';
import { useScreenActive } from '../screen-focus/index';
import styles from '../screen-layouts.module.css';
import { createScrollTarget } from '../scroll';
import { StackVertical } from '../stack/index';
import { useOptionalBreakpoint } from '../theme-context/index';
import { useLayoutMode } from '../use-layout-mode';

export type FormScreenProps = Pick<
  ScreenBaseProps,
  'screenId' | 'breadcrumbs' | 'dataSet'
> &
  Pick<FormActionsFooterProps, 'submit' | 'cancel'> & {
    /** Keep a short editor and its actions within the reading measure on desktop. */
    width?: 'menu' | 'prose' | undefined;
    /** What is edited is still being read, so the form grows once more before its actions have their place on desktop. */
    reading?: boolean | undefined;
    children: JSX.Element;
  };

/** Scrollable editor with Save / Cancel in the canonical screen footer. */
export function FormScreen(props: FormScreenProps): JSX.Element {
  const formId = createUniqueId();
  const mode = useLayoutMode();
  const mutation = useFormActions(props);
  const grows = (): boolean => props.reading === true && mode() === 'wide';
  const submit: JSX.EventHandler<HTMLFormElement, SubmitEvent> = (event) => {
    event.preventDefault();
    if (mutation.buttonProps.disabled || mutation.phase() === 'loading') {
      return;
    }
    if (event.currentTarget.checkValidity()) void mutation.run();
  };
  return (
    <form
      id={formId}
      class={styles['form']}
      onSubmit={submit}
      {...dataAttrs({
        component: 'ScreenForm',
        grows: grows() ? 'true' : 'false',
      })}
    >
      <ContentScreen
        screenId={props.screenId}
        breadcrumbs={props.breadcrumbs}
        width={props.width ?? 'menu'}
        dataSet={{ component: 'FormScreen', ...props.dataSet }}
        footer={
          <FormActionsFooterView
            submit={props.submit}
            cancel={props.cancel}
            mutation={mutation}
            submitMode="form"
          />
        }
      >
        {props.children}
      </ContentScreen>
    </form>
  );
}

/** Reveal a local result without moving focus. Only wide forms scroll their actions with the content. */
export function FormFeedback(props: { children: JSX.Element }): JSX.Element {
  const reveal = createScrollTarget();
  const active = useScreenActive();
  const breakpoint = useOptionalBreakpoint();
  onSettled(() => {
    if (!active()) return;
    reveal.scrollIntoView({
      scope: 'scroller',
      block: breakpoint?.() === 'desktop' ? 'center' : 'nearest',
      behavior: 'instant',
    });
  });
  return (
    <StackVertical scrollTarget={reveal.target}>{props.children}</StackVertical>
  );
}
