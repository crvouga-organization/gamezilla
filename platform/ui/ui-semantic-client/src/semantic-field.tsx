import type { LocalizedString } from '@platform/i18n-shared/localized-string';
import {
  type ClipboardCopy,
  CopyToClipboardField,
} from '@platform/ui-client/copy-to-clipboard-field';
import { createFocusTarget } from '@platform/ui-client/focus';
import { FormField } from '@platform/ui-client/form-field';
import { SearchIcon } from '@platform/ui-client/icons';
import { useScreenActive } from '@platform/ui-client/screen-focus';
import { Text } from '@platform/ui-client/text';
import { TextInput } from '@platform/ui-client/text-input';
import { Textarea } from '@platform/ui-client/textarea';
import type { JSX } from '@solidjs/web';
import {
  createMemo,
  For,
  Match,
  onSettled,
  Show,
  Switch,
  untrack,
} from 'solid-js';
import {
  type FieldMeaning,
  fieldPlan,
  type ResponseMeaning,
  responsePlan,
} from './interaction-policy';
import type { Tracking } from './structure-policy';

type FieldValue = {
  value: string;
  onEdit: (value: string) => void;
  disabled?: boolean | undefined;
  invalid?: boolean | undefined;
  placeholder?: LocalizedString | undefined;
  describedBy?: string | undefined;
};

type Identification =
  | { label: JSX.Element; accessibleName?: never }
  | { accessibleName: LocalizedString; label?: never };

export type FieldProps = FieldValue &
  Identification & {
    meaning: FieldMeaning;
    /** The page heading and placeholder already say what this is, so its name is only spoken. */
    labelledByHeading?: true;
    name?: string;
    limit?: number;
    errorTestId?: string | undefined;
    error?: LocalizedString | undefined;
    help?: LocalizedString | undefined;
    /** Use 'step' when the field replaces a previous step in an open dialog. */
    initial?: boolean | 'step';
    onSubmit?: () => void;
    onCommit?: () => void;
    onLeave?: () => void;
    dataSet?: Tracking | undefined;
  };

function hint(meaning: FieldMeaning): JSX.Element {
  if (meaning === 'username') return <Text tone="secondary">@</Text>;
  if (meaning === 'search') return <SearchIcon size="md" tone="secondary" />;
  return undefined;
}

const FIELD_AUTOCOMPLETE: { readonly [M in FieldMeaning]?: M | 'off' } = {
  email: 'email',
  username: 'username',
  link: 'off',
};

function fieldEnterKeyHint(
  meaning: FieldMeaning,
  hasSubmit: boolean
): 'search' | 'go' | undefined {
  if (meaning === 'search') return 'search';
  return hasSubmit ? 'go' : undefined;
}

function fieldAutocapitalize(
  exact: boolean,
  meaning: FieldMeaning
): 'none' | 'words' | undefined {
  if (exact) return 'none';
  return meaning === 'proper-name' ? 'words' : undefined;
}

function stepFocus(props: FieldProps, active: () => boolean) {
  if (untrack(() => props.initial !== 'step')) return {};
  const field = createFocusTarget();
  onSettled(() => {
    if (active()) field.focus({ preventScroll: true });
  });
  return { focusTarget: field.target };
}

/** Collect one named value. Its meaning determines keyboard, spelling and completion behavior. */
export function Field(props: FieldProps): JSX.Element {
  const active = useScreenActive();
  const target = stepFocus(props, active);
  const plan = () => fieldPlan(props.meaning);
  return (
    <TextInput
      type={plan().input}
      inputmode={plan().numeric ? 'numeric' : undefined}
      enterkeyhint={fieldEnterKeyHint(
        props.meaning,
        props.onSubmit !== undefined
      )}
      grow={plan().grouped}
      autocomplete={FIELD_AUTOCOMPLETE[props.meaning]}
      autocorrect={plan().exact ? 'off' : undefined}
      autocapitalize={fieldAutocapitalize(plan().exact, props.meaning)}
      startAdornment={hint(props.meaning)}
      name={props.name}
      label={props.label}
      labelHidden={props.labelledByHeading}
      aria-label={props.accessibleName}
      aria-describedby={props.describedBy}
      value={props.value}
      onChangeText={props.onEdit}
      onChange={() => props.onCommit?.()}
      onBlur={() => props.onLeave?.()}
      onSubmitEditing={props.onSubmit}
      disabled={props.disabled}
      invalid={props.invalid}
      errorTestId={props.errorTestId}
      error={props.error}
      helperText={props.help}
      maxlength={props.limit}
      placeholder={props.placeholder}
      autofocus={props.initial && active()}
      {...target}
      dataSet={props.dataSet}
    />
  );
}

export type ResponseProps = FieldValue &
  Identification & {
    meaning: ResponseMeaning;
    limit: number;
    error?: LocalizedString | undefined;
    help?: LocalizedString;
    testId?: string;
  };

/** Collect a bounded free-form response with a linked name and any instructions. */
export function ResponseField(props: ResponseProps): JSX.Element {
  const plan = () => responsePlan[props.meaning];
  const editor = () => (
    <Textarea
      rows={plan().rows}
      autoGrow={plan().grow}
      showCount={plan().count}
      maxLength={props.limit}
      aria-label={props.accessibleName}
      aria-describedby={props.describedBy}
      value={props.value}
      onValueChange={props.onEdit}
      disabled={props.disabled}
      invalid={props.invalid}
      placeholder={props.placeholder}
      testId={props.testId}
    />
  );
  return (
    <FormField
      label={props.label ?? props.accessibleName}
      help={props.help}
      error={props.error}
    >
      {editor}
    </FormField>
  );
}

export type { ClipboardCopy };

type TransferProps = {
  label: JSX.Element;
  value: string;
  copy: ClipboardCopy;
  dataSet?: Tracking;
} & (
  | {
      purpose: 'identifier' | 'revision';
      explanation: LocalizedString;
      acknowledgement?: never;
      copyDataSet?: never;
    }
  | {
      purpose: 'record' | 'position';
      explanation?: LocalizedString;
      acknowledgement: LocalizedString;
      copyDataSet?: Tracking;
    }
);

/** A read-only value for reuse elsewhere, including copy feedback and recovery. */
export function Transfer(props: TransferProps): JSX.Element {
  return (
    <CopyToClipboardField
      label={props.label}
      value={props.value}
      copy={props.copy}
      selectable={props.purpose === 'revision'}
      helperText={props.explanation}
      copiedLabel={props.acknowledgement}
      dataSet={props.dataSet}
      triggerDataSet={props.copyDataSet}
    />
  );
}

import { FormScreen } from '@platform/ui-client/form-screen';

export { FormFeedback } from '@platform/ui-client/form-screen';

import type { Ancestor } from './semantic-page';

type EditProps = {
  readonly subject: 'username' | 'portrait' | 'profile-details' | 'population';
  readonly route: string;
  readonly trail: readonly Ancestor[];
  /** What is edited is still being read: commands that stand after the form wait for it. */
  readonly reading?: boolean | undefined;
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
  const heldSave = createMemo<EditProps['save'] | undefined>(() => props.save);
  const heldCancel = createMemo<EditProps['cancel'] | undefined>(
    () => props.cancel
  );
  const save = (): EditProps['save'] => heldSave() ?? props.save;
  const cancel = (): EditProps['cancel'] => heldCancel() ?? props.cancel;
  return (
    <FormScreen
      screenId={props.route}
      breadcrumbs={props.trail}
      width={props.subject === 'portrait' ? 'menu' : 'prose'}
      reading={props.reading}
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

import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { BlockingSurface } from '@platform/ui-client/blocking-surface';
import { type Operation, useOperation } from './semantic-action';
import { Loading } from './semantic-state';

export function PaymentHandoff(props: { operation: Operation }): JSX.Element {
  const { t } = useLingui();
  return (
    <BlockingSurface
      visible={props.operation.phase() === 'loading'}
      label={t`Opening payment provider`}
      onRequestClose={() => undefined}
      busy
    >
      <Loading scope="page" caption={t`Opening payment provider…`} />
    </BlockingSurface>
  );
}

import { BrandIcon } from '@platform/ui-client/brand-icon';
import { KeyArt, MailArt } from '@platform/ui-client/illustration';
import {
  SocialSignInButton,
  SocialSignInRoom,
} from '@platform/ui-client/social-sign-in-button';
import { Action, type Continuation } from './semantic-action';
import { Entry } from './semantic-collection';
import { Narrative } from './semantic-content';
import { Section } from './semantic-section';
import { Status } from './semantic-status';

type SignInProvider = 'google' | 'apple';
type Methods = {
  providers: readonly SignInProvider[];
  onSelect: (provider: SignInProvider) => void;
  testId: (provider: SignInProvider) => string;
  email:
    | {
        start: () => void;
        testId: string;
        continuation?: Continuation | undefined;
      }
    | undefined;
} & (
  | {
      purpose: 'authenticate';
      checking: boolean;
      unavailableReason: string | null;
      passkey?: (() => JSX.Element) | undefined;
      /** What signing in gains, said in place of "Choose a sign-in method". */
      benefit?: JSX.Element | undefined;
    }
  | { purpose: 'verify' }
);

function providerChoices(props: Methods): JSX.Element {
  return (
    <For each={props.providers}>
      {(provider) => (
        <SocialSignInButton
          provider={provider}
          action={props.purpose === 'authenticate' ? 'signIn' : 'continue'}
          onClick={() => props.onSelect(provider)}
          dataSet={{ testid: props.testId(provider) }}
        />
      )}
    </For>
  );
}

function SignInLead(props: {
  benefit: JSX.Element | undefined;
  available: boolean;
  reason: string | null;
}): JSX.Element {
  return (
    <Show
      when={props.benefit}
      fallback={
        <Narrative purpose="annotation">
          <Show
            when={props.available}
            fallback={props.reason ?? <Trans>Sign-in is not available.</Trans>}
          >
            <Trans>Choose a sign-in method</Trans>
          </Show>
        </Narrative>
      }
    >
      {(gain) => <Narrative purpose="explanation">{gain()}</Narrative>}
    </Show>
  );
}

function EmailChoice(props: Pick<Methods, 'email'>): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.email}>
      {(method) => (
        <Action
          purpose="alternative"
          label={t`Continue with email`}
          task="email"
          continuation={method().continuation}
          run={() => method().start()}
          dataSet={{ testid: method().testId }}
        />
      )}
    </Show>
  );
}

export function SignInMethods(props: Methods): JSX.Element {
  const checking = () => props.purpose === 'authenticate' && props.checking;
  const email = () => <EmailChoice email={props.email} />;
  const passkey = () =>
    props.purpose === 'authenticate' ? props.passkey : undefined;
  const available = () =>
    checking() ||
    passkey() !== undefined ||
    props.email !== undefined ||
    props.providers.length > 0;
  const reason = () =>
    props.purpose === 'authenticate' ? props.unavailableReason : null;
  const benefit = () =>
    props.purpose === 'authenticate' && available() ? props.benefit : undefined;
  return (
    <Show
      when={props.purpose === 'authenticate'}
      fallback={
        <>
          {email()}
          {providerChoices(props)}
        </>
      }
    >
      <Section purpose="signIn">
        <SignInLead
          benefit={benefit()}
          available={available()}
          reason={reason()}
        />
        {passkey()?.()}
        {email()}
        <SocialSignInRoom waiting={checking()}>
          <Show
            when={!checking()}
            fallback={
              <Loading
                scope="section"
                caption={<Trans>Loading sign-in methods…</Trans>}
              />
            }
          >
            {providerChoices(props)}
          </Show>
        </SocialSignInRoom>
      </Section>
    </Show>
  );
}

type CredentialAction =
  | { state: 'available'; connect: () => Promise<void>; testId: string }
  | { state: 'removable'; remove: () => void; testId: string }
  | { state: 'required'; testId: string };

type CredentialProps = {
  method: SignInProvider | 'email' | 'passkey';
  name: string;
  testId: string;
  address?: JSX.Element;
  change: CredentialAction;
};

function ConnectCredential(props: {
  name: string;
  change: Extract<CredentialAction, { state: 'available' }>;
}) {
  const { t } = useLingui();
  const connect = useOperation({
    operation: (allowDeparture, whilePersonDecides) => {
      allowDeparture();
      return whilePersonDecides(props.change.connect());
    },
    get labels() {
      return {
        idle: t`Connect`,
        loading: t`Connecting…`,
        error: t`Couldn't reach ${props.name}`,
      };
    },
  });
  return (
    <Action
      scope="item"
      purpose="alternative"
      operation={connect}
      dataSet={{ testid: props.change.testId }}
    />
  );
}

function CredentialControl(props: { change: CredentialAction; name: string }) {
  const { t } = useLingui();
  return (
    <Switch>
      <Match
        when={props.change.state === 'available' ? props.change : undefined}
      >
        {(action) => <ConnectCredential change={action()} name={props.name} />}
      </Match>
      <Match
        when={props.change.state === 'required' ? props.change : undefined}
      >
        {(action) => (
          <Section purpose="acknowledgement">
            <Status
              label={t`Only sign-in`}
              meaning="neutral"
              dataSet={{ testid: action().testId }}
            />
          </Section>
        )}
      </Match>
      <Match
        when={props.change.state === 'removable' ? props.change : undefined}
      >
        {(action) => (
          <Action
            scope="item"
            purpose="request-removal"
            label={t`Remove`}
            name={t`Remove ${props.name} sign-in`}
            run={() => action().remove()}
            dataSet={{ testid: action().testId }}
          />
        )}
      </Match>
    </Switch>
  );
}

function credentialMark(method: CredentialProps['method']): JSX.Element {
  if (method === 'email') return <MailArt size="md" />;
  if (method === 'passkey') return <KeyArt size="md" />;
  return <BrandIcon name={method} size="md" />;
}

export function Credential(props: CredentialProps): JSX.Element {
  return (
    <Entry
      behavior="read"
      title={props.name}
      identity={credentialMark(props.method)}
      description={
        <Show
          when={props.change.state !== 'available'}
          fallback={
            <Narrative purpose="citation">
              <Trans>Not connected</Trans>
            </Narrative>
          }
        >
          {props.address}
        </Show>
      }
      control={<CredentialControl change={props.change} name={props.name} />}
      dataSet={
        props.change.state === 'available'
          ? { testid: props.testId }
          : { testid: props.testId, sensitive: 'true' }
      }
    />
  );
}

import { NumberStepper } from '@platform/ui-client/number-stepper';

type QuantityProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  disabled?: boolean | undefined;
  testId: string;
} & (
  | { meaning: 'count'; step?: never }
  | { meaning: 'rating' | 'adjustment'; step: number }
);
export function Quantity(props: QuantityProps): JSX.Element {
  return (
    <NumberStepper
      label={props.label}
      value={props.value}
      onChange={props.onChange}
      min={props.min}
      max={props.max}
      step={props.meaning === 'count' ? 1 : props.step}
      disabled={props.disabled}
      dataSet={{ testid: props.testId }}
    />
  );
}
