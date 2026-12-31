import { createArrival } from '@platform/async-client/live-read';
import { deferredModule } from '@platform/async-shared/deferred';
import {
  type ClockContextValue,
  ClockProvider,
} from '@platform/clock-client/solid';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import {
  ConfirmationModal,
  type ConfirmationModalProps,
} from '@platform/ui-client/confirmation-modal';
import type { IconProps } from '@platform/ui-client/create-icon';
import { IconButton } from '@platform/ui-client/icon-button';
import { EllipsisIcon } from '@platform/ui-client/icons';
import { ModalBackdrop } from '@platform/ui-client/modal-backdrop';
import { ModalContent } from '@platform/ui-client/modal-content';
import {
  ModalBody,
  ModalButton,
  ModalFooter,
  ModalHeader,
} from '@platform/ui-client/modal-parts';
import { ModalRoot } from '@platform/ui-client/modal-root';
import {
  MutationModal,
  type MutationModalProps,
} from '@platform/ui-client/mutation-modal';
import { OVERLAY_PORTAL_Z_INDEX } from '@platform/ui-client/overlay-portal';
import { ResponsiveSurface } from '@platform/ui-client/responsive-surface';
import {
  ThemeProvider,
  useThemeLayout,
} from '@platform/ui-client/theme-context';
import type { JSX } from '@solidjs/web';
import { render } from '@solidjs/web';
import {
  type Component,
  createMemo,
  createSignal,
  dynamicComponent,
  Show,
} from 'solid-js';
import {
  type Consequence,
  changeSuccessFeedback,
  confirmationPolicy,
  type SuccessOutcome,
  type SurfacePurpose,
  surfacePolicy,
} from './interaction-policy';
import { ArtPlaceholder } from './semantic-identity';
import { InteractionHost } from './semantic-page';
import { Region, Section } from './semantic-section';
import type { DenialView } from './semantic-state';
import type { Tracking } from './structure-policy';

export type SurfaceProps = {
  purpose: SurfacePurpose;
  visible: boolean;
  title: JSX.Element;
  onClose: () => void;
  name?: string | undefined;
  taskId?: string | undefined;
  closeDataSet?: Tracking | undefined;
  dataSet?: Tracking | undefined;
  children: JSX.Element;
  step?: { initial: boolean; active: boolean };
  pending?: boolean | undefined;
};

export function Surface(props: SurfaceProps): JSX.Element {
  const { layout } = useThemeLayout();
  const plan = () => surfacePolicy.defaults[props.purpose];
  return (
    <ResponsiveSurface
      visible={props.visible}
      onClose={props.onClose}
      title={props.title}
      label={props.name}
      kind={plan().kind}
      size={plan().size}
      presentation={
        props.purpose === 'groupedForm'
          ? surfacePolicy.panel(layout(), 'grouped')
          : plan().presentation
      }
      height={plan().height}
      maxHeight={plan().maxHeight}
      closable={!props.pending}
      stackId={props.taskId}
      cues={
        props.step === undefined
          ? undefined
          : {
              get open() {
                return props.step?.initial ? 'modal-open' : undefined;
              },
              get close() {
                return props.step?.active ? undefined : 'modal-close';
              },
            }
      }
      closeDataSet={props.closeDataSet}
      dataSet={props.dataSet}
    >
      <Show when={props.purpose === 'credentials'} fallback={props.children}>
        <ModalBody>{props.children}</ModalBody>
      </Show>
    </ResponsiveSurface>
  );
}

type Decision = Pick<
  ConfirmationModalProps,
  | 'visible'
  | 'title'
  | 'message'
  | 'confirmLabel'
  | 'cancelLabel'
  | 'onConfirm'
  | 'onCancel'
  | 'dataSet'
  | 'confirmDataSet'
  | 'cancelDataSet'
> & {
  consequence: 'change' | 'destructive';
};

type ChangeRequest = Pick<
  MutationModalProps,
  | 'title'
  | 'onClose'
  | 'operation'
  | 'submitLabel'
  | 'cancelLabel'
  | 'submitDisabled'
  | 'loadingLabel'
  | 'successTitle'
  | 'successBody'
  | 'errorTitle'
  | 'onError'
  | 'onSuccess'
  | 'submitDataSet'
  | 'cancelDataSet'
  | 'successDataSet'
  | 'errorDataSet'
  | 'dismissDataSet'
> & {
  /** What is still true and what to do next. An `explained` reason replaces it. */
  errorBody: JSX.Element;
  consequence: Consequence;
  /**
   * Whether success waits for acknowledgement in a dialog (`'acknowledge'`,
   * default) or closes immediately with a brief toast notice (`'notify'`).
   */
  successOutcome?: SuccessOutcome | undefined;
} & (
    | {
        message: JSX.Element;
        subject?: JSX.Element;
        children?: never;
      }
    | {
        children: JSX.Element;
        subject?: never;
        message?: never;
      }
  );

export type ChangeProps = ChangeRequest &
  Pick<MutationModalProps, 'visible' | 'dataSet'> & { taskId?: string };

export function Confirmation(props: Decision): JSX.Element {
  return (
    <ConfirmationModal
      visible={props.visible}
      title={props.title}
      message={props.message}
      confirmLabel={props.confirmLabel}
      cancelLabel={props.cancelLabel}
      variant={confirmationPolicy(props.consequence).variant}
      onConfirm={props.onConfirm}
      onCancel={props.onCancel}
      dataSet={props.dataSet}
      confirmDataSet={props.confirmDataSet}
      cancelDataSet={props.cancelDataSet}
    />
  );
}

/**
 * A fallible operation owns its wait, cancel, retry and result states.
 * `errorBody` says what is still true and what to do next. Throw `explained`
 * from the operation when it knows a more exact reason.
 */
export function Change(props: ChangeProps): JSX.Element {
  const policy = createMemo(() => confirmationPolicy(props.consequence));
  return (
    <MutationModal
      visible={props.visible}
      onClose={props.onClose}
      stackId={props.taskId}
      title={props.title}
      message={props.message}
      subject={props.subject}
      variant={policy().variant}
      successCue={policy().successCue}
      operation={props.operation}
      submitLabel={props.submitLabel}
      cancelLabel={props.cancelLabel}
      submitDisabled={props.submitDisabled}
      loadingLabel={props.loadingLabel}
      successTitle={props.successTitle}
      successBody={props.successBody}
      successFeedback={changeSuccessFeedback(props.successOutcome)}
      errorTitle={props.errorTitle}
      errorBody={props.errorBody}
      onError={props.onError}
      onSuccess={props.onSuccess}
      dataSet={props.dataSet}
      submitDataSet={props.submitDataSet}
      cancelDataSet={props.cancelDataSet}
      dismissDataSet={props.dismissDataSet}
      successDataSet={props.successDataSet}
      errorDataSet={props.errorDataSet}
      form={'children' in props}
      children={props.children}
    />
  );
}

type Resolution =
  | {
      outcome: 'cancel' | 'acknowledge';
      label: JSX.Element;
      leave: () => void;
      dataSet?: Tracking;
      choices?: never;
    }
  | {
      outcome: 'choose';
      choices: JSX.Element;
      label?: never;
      leave?: never;
      dataSet?: never;
    };

export function Prompt(
  props: Resolution & { children: JSX.Element }
): JSX.Element {
  return (
    <>
      <ModalBody>{props.children}</ModalBody>
      <ModalFooter>
        <Show
          when={props.outcome === 'choose'}
          fallback={
            <ModalButton
              label={props.label}
              variant={props.outcome === 'cancel' ? 'cancel' : 'default'}
              onClick={() => props.leave?.()}
              dataSet={props.dataSet}
            />
          }
        >
          {props.choices}
        </Show>
      </ModalFooter>
    </>
  );
}

type IllustrationProps = Pick<IconProps, 'size' | 'dataSet'>;

const ILLUSTRATION_MODULE = deferredModule(
  () => import('@platform/ui-client/illustration')
);

function DeferredIllustration(
  props: IllustrationProps & { readonly kind: 'victory' | 'rewards' }
): JSX.Element {
  const illustrations = createArrival(ILLUSTRATION_MODULE);
  const Mark = dynamicComponent((): Component<IllustrationProps> => {
    const arrived = illustrations();
    if (arrived === undefined) return ArtPlaceholder;
    return props.kind === 'victory' ? arrived.VictoryArt : arrived.RewardsArt;
  });
  return <Mark size={props.size} dataSet={props.dataSet} />;
}

export function Milestone(props: {
  visible: boolean;
  title: JSX.Element;
  continueLabel: JSX.Element;
  onContinue: () => void;
  dataSet?: Tracking;
  continueId: string;
  children: JSX.Element;
}): JSX.Element {
  return (
    <ModalRoot
      visible={props.visible}
      onRequestClose={props.onContinue}
      stackId="offer-welcome"
      dataSet={props.dataSet}
    >
      <ModalBackdrop onClick={props.onContinue}>
        <ModalContent size="small">
          <ModalHeader title={props.title} />
          <Prompt
            outcome="acknowledge"
            label={props.continueLabel}
            leave={props.onContinue}
            dataSet={{ testid: props.continueId }}
          >
            <Section purpose="description">
              <Section purpose="celebration">
                <DeferredIllustration kind="victory" size="2xl" />
              </Section>
              {props.children}
            </Section>
          </Prompt>
        </ModalContent>
      </ModalBackdrop>
    </ModalRoot>
  );
}

/** Explains a denied request and lets the person take a recovery action or return to their work. */
export function Refusal(props: {
  denial: DenialView;
  visible: boolean;
  onDismiss: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const testId = (): string =>
    props.denial.dataSet['testid'] ?? 'permission-denial';
  const plan = () => surfacePolicy.defaults.denial;
  return (
    <ResponsiveSurface
      visible={props.visible}
      onClose={() => props.onDismiss()}
      label={props.denial.title}
      kind={plan().kind}
      size={plan().size}
      presentation={plan().presentation}
      height={plan().height}
      maxHeight={plan().maxHeight}
      dataSet={{ component: 'DenialModal', ...props.denial.dataSet }}
    >
      <div class="box flex-col items-center text-center gap-3 pt-1">
        <DeferredIllustration kind="rewards" size="2xl" />
        <h2 class="text textHeading text-text">{props.denial.title}</h2>
        <Show when={props.denial.body}>
          {(body) => <p class="text textBody text-text-secondary">{body()}</p>}
        </Show>
        <div class="box flex-col items-stretch gap-2 w-full mt-2">
          <Show when={props.denial.action}>
            {(forward) => (
              <ModalButton
                label={forward().label}
                onClick={() => {
                  const run = forward().onPress;
                  props.onDismiss();
                  run();
                }}
                dataSet={{ testid: `${testId()}-action` }}
              />
            )}
          </Show>
          <ModalButton
            label={props.denial.action === undefined ? t`OK` : t`Not now`}
            variant={props.denial.action === undefined ? 'default' : 'cancel'}
            cue="cancel"
            onClick={() => props.onDismiss()}
            dataSet={{ testid: `${testId()}-dismiss` }}
          />
        </div>
      </div>
    </ResponsiveSurface>
  );
}

export function renderReport(
  host: HTMLElement,
  services: {
    time: ClockContextValue;
    i18n: Parameters<typeof I18nProvider>[0]['i18n'];
  },
  content: () => JSX.Element
): () => void {
  host.setAttribute('data-feedback-root', '');
  host.className = 'box fixed inset-0 pointer-events-none';
  host.style.setProperty('z-index', String(OVERLAY_PORTAL_Z_INDEX));
  return render(
    () => (
      <I18nProvider i18n={services.i18n}>
        <ClockProvider
          clock={services.time.clock}
          timers={services.time.timers}
        >
          <ThemeProvider transparent manageDocumentTheme={false}>
            <InteractionHost scope="report" document={host.ownerDocument}>
              {content()}
            </InteractionHost>
          </ThemeProvider>
        </ClockProvider>
      </I18nProvider>
    ),
    host
  );
}

import { Popover } from '@platform/ui-client/popover';
import { Action } from './semantic-action';

export function SessionOptions(props: {
  compact?: boolean;
  name: string;
  resumeLabel: string;
  choices: (close: () => void) => JSX.Element;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const close = () => setOpen(false);
  return (
    <Popover
      label={props.name}
      size="md"
      placement="top-end"
      testId="game-session-stage-menu"
      open={open()}
      onOpenChange={setOpen}
      trigger={(trigger) =>
        props.compact ? (
          <IconButton
            label={props.name}
            onClick={trigger.onPress}
            aria-haspopup={trigger['aria-haspopup']}
            aria-expanded={trigger['aria-expanded']}
            dataSet={{ testid: 'game-session-commands' }}
            tooltip="default"
          >
            <EllipsisIcon size="md" tone="default" />
          </IconButton>
        ) : (
          <Action
            purpose="alternative"
            task="more"
            cue="none"
            label={props.name}
            run={trigger.onPress}
            opens={trigger['aria-haspopup']}
            expanded={trigger['aria-expanded']}
            controls={trigger['aria-controls']}
            dataSet={{ testid: 'game-session-commands' }}
          />
        )
      }
    >
      <Section purpose="workflow">
        {props.choices(close)}
        <Action
          purpose="primary"
          label={props.resumeLabel}
          cue="cancel"
          run={close}
          dataSet={{ testid: 'game-session-resume' }}
        />
      </Section>
    </Popover>
  );
}

import { LiveActivityHost, LiveSpacePill } from '@platform/ui-client/app-bar';
import { List } from '@platform/ui-client/list';

function OngoingBarPopover(props: {
  title: string;
  label: string;
  placement: 'bar' | 'dock';
  testId?: string | undefined;
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  choices: (close: () => void) => JSX.Element;
}): JSX.Element {
  return (
    <Popover
      label={props.name}
      size="lg"
      placement="bottom-end"
      open={props.open}
      onOpenChange={props.onOpenChange}
      trigger={(trigger) => (
        <LiveSpacePill
          title={props.title}
          label={props.label}
          placement={props.placement}
          testId={props.testId}
          aria-expanded={trigger['aria-expanded']}
          aria-haspopup={trigger['aria-haspopup']}
          aria-controls={trigger['aria-controls']}
          onOpen={trigger.onPress}
        />
      )}
    >
      <Region purpose="switcher">
        <List>{props.choices(() => props.onOpenChange(false))}</List>
      </Region>
    </Popover>
  );
}

export function Ongoing(props: {
  title: string;
  label: string;
  testId?: string;
  name: string;
  choices: (close: () => void) => JSX.Element;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  return (
    <LiveActivityHost
      control={(placement) => (
        <Show
          when={placement === 'dock'}
          fallback={
            <OngoingBarPopover
              title={props.title}
              label={props.label}
              placement={placement}
              testId={props.testId}
              name={props.name}
              open={open()}
              onOpenChange={setOpen}
              choices={props.choices}
            />
          }
        >
          <>
            <LiveSpacePill
              title={props.title}
              label={props.label}
              placement={placement}
              testId={props.testId}
              aria-expanded={open()}
              aria-haspopup="dialog"
              onOpen={() => setOpen(true)}
            />
            <Surface
              purpose="details"
              visible={open()}
              title={props.name}
              onClose={() => setOpen(false)}
            >
              <List>{props.choices(() => setOpen(false))}</List>
            </Surface>
          </>
        </Show>
      )}
    />
  );
}

export {
  type CompanionQuery,
  CompanionVoiceProvider,
  useCompanionBusy,
} from '@platform/ui-client/companion-voice';
