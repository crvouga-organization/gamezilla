import { FormScreen } from '@pkgs/ui-root-client-ts/form-screen';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import type { Ancestor } from './semantic-page';
import type { Tracking } from './structure-policy';

type EditProps = {
  readonly subject: 'username' | 'portrait' | 'population';
  readonly route: string;
  readonly trail: readonly Ancestor[];
  readonly save: {
    readonly label: JSX.Element;
    readonly pending: JSX.Element;
    readonly success?: string;
    readonly failure: string;
    readonly allowed: boolean;
    readonly run: () => Promise<void> | Promise<'handled'>;
    readonly dataSet?: Tracking;
  };
  readonly cancel: {
    readonly label: JSX.Element;
    readonly run: () => void;
    readonly dataSet?: Tracking;
  };
  readonly children: JSX.Element;
};

export function Edit(props: EditProps): JSX.Element {
  const save = createMemo(() => props.save);
  const cancel = createMemo(() => props.cancel);
  return (
    <FormScreen
      screenId={props.route}
      breadcrumbs={props.trail}
      width={props.subject === 'username' ? 'prose' : 'menu'}
      cancel={{
        label: cancel().label,
        onClick: cancel().run,
        dataSet: cancel().dataSet,
      }}
      submit={{
        label: save().label,
        loadingLabel: save().pending,
        successLabel: save().success,
        get errorLabel() {
          return save().failure;
        },
        get disabled() {
          return !save().allowed;
        },
        operation: () => save().run(),
        dataSet: save().dataSet,
      }}
    >
      {props.children}
    </FormScreen>
  );
}
