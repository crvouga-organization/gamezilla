import type { JSX } from '@solidjs/web';
import {
  ConfirmationModal,
  type ConfirmationModalProps,
} from './confirmation-modal/index';
import { MutationModal, type MutationModalProps } from './mutation-modal/index';
import { type Consequence, confirmationPolicy } from './private-surface-policy';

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

export type ChangeRequest = Pick<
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
> &
  (
    | {
        consequence: Consequence;
        message: JSX.Element;
        subject?: JSX.Element;
        children?: never;
      }
    | {
        consequence: 'change';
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

/** A fallible operation owns its wait, cancel, retry and result states. */
export function Change(props: ChangeProps): JSX.Element {
  const policy = () => confirmationPolicy(props.consequence);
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
      errorTitle={props.errorTitle}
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
