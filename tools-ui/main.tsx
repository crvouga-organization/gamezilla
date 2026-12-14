import {
  ArrowRight,
  ArrowUpRightFromSquare,
  Gear,
  Moon,
  Sun,
} from '@gravity-ui/icons';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Description,
  FieldError,
  Form,
  Input,
  Label,
  Link,
  Modal,
  ProgressBar,
  Separator,
  Spinner,
  Switch,
  TextField,
  Typography,
} from '@heroui/react';
import { NativeSelect } from '@heroui-pro/react/native-select';
import { type ReactNode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Screen } from '../pkgs/os-server-ts/src/setup-screen';
import { useDraft } from './draft';
import { Upload } from './upload';
import './styles.css';

const root = document.getElementById('root');
if (!root?.dataset.state) throw new Error('Missing Tools session');
const { csrf, action } = root.dataset;
const {
  screen: s,
  title,
  active,
  failed,
  message,
}: {
  screen: Screen;
  title: string;
  active: boolean;
  failed: boolean;
  message: string;
} = JSON.parse(root.dataset.state);
const membership = 'https://developer.apple.com/account#MembershipDetailsCard';
const ids =
  'https://developer.apple.com/account/resources/identifiers/list/bundleId';
const teamKeys = 'https://appstoreconnect.apple.com/access/integrations/api';
const steps = ['team', 'key', 'review', 'record', 'sign'];
const step = steps.indexOf(s.step) + 1;
const submit = { type: 'submit', fullWidth: true } as const;
const secondary = {
  type: 'submit',
  variant: 'secondary',
  formNoValidate: true,
  value: 'yes',
} as const;
const external = { target: '_blank', rel: 'noreferrer' };
function Help({ title, children }: { title: string; children: ReactNode }) {
  const settings = title === 'Settings';
  return (
    <Modal>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        isIconOnly={settings}
        aria-label={title}
      >
        {settings ? <Gear /> : title}
      </Button>
      <Modal.Backdrop>
        <Modal.Container size="sm">
          <Modal.Dialog>
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>{title}</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="grid gap-4 text-sm">{children}</Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
function Check({
  name,
  children,
  required = false,
}: {
  name: string;
  children: ReactNode;
  required?: boolean;
}) {
  return (
    <Checkbox name={name} value="yes" isRequired={required}>
      <Checkbox.Control>
        <Checkbox.Indicator />
      </Checkbox.Control>
      <Checkbox.Content>
        <Label>{children}</Label>
      </Checkbox.Content>
    </Checkbox>
  );
}
function Team({ team }: { team: string }) {
  return (
    <TextField
      name="team"
      defaultValue={team}
      isRequired
      pattern="[A-Z0-9]{10}"
    >
      <Label>Personal Team ID</Label>
      <Input placeholder="AB12345678" />
      <Description>
        Copy the 10 characters from{' '}
        <Link {...external} href={membership}>
          Membership details
        </Link>{' '}
        on your personal account.
      </Description>
      <FieldError />
    </TextField>
  );
}
function Build() {
  const [build, setBuild] = useState(false);
  return (
    <>
      <Checkbox name="build" onChange={setBuild}>
        <Checkbox.Control>
          <Checkbox.Indicator />
        </Checkbox.Control>
        <Checkbox.Content>
          <Label>Build for TestFlight from main</Label>
        </Checkbox.Content>
      </Checkbox>
      {build && (
        <Check name="both">
          Allow Android distribution if iOS alone is unavailable
        </Check>
      )}
    </>
  );
}
function Save() {
  return (
    <>
      <Check name="protect">
        Create missing GitHub environments for main only
      </Check>
      <Check name="save" required>
        Allow replacing GitHub settings
      </Check>
      <Button {...submit}>Apply configuration</Button>
    </>
  );
}
function Signing({ screen }: { screen: Extract<Screen, { step: 'sign' }> }) {
  const [sign, setSign] = useState(screen.sign);
  return (
    <>
      <Link
        {...external}
        href={
          'https://appstoreconnect.apple.com/apps/' +
          encodeURIComponent(screen.id) +
          '/testflight/ios'
        }
      >
        {s.brand} in TestFlight
      </Link>
      <NativeSelect fullWidth>
        <Label htmlFor="sign">Signing method</Label>
        <NativeSelect.Trigger
          id="sign"
          name="sign"
          required
          value={sign}
          onChange={(e) => setSign(e.target.value)}
        >
          {screen.backup ? (
            <NativeSelect.Option value="reuse">
              Reuse saved certificate
            </NativeSelect.Option>
          ) : (
            <>
              <NativeSelect.Option value="">
                Choose a method
              </NativeSelect.Option>
              <NativeSelect.Option value="generate">
                Issue an Apple Distribution certificate
              </NativeSelect.Option>
            </>
          )}
          <NativeSelect.Option value="upload">Use my .p12</NativeSelect.Option>
        </NativeSelect.Trigger>
      </NativeSelect>
      {sign === 'upload' && (
        <>
          <Upload saved={s.attachment} name="cert" />
          <TextField name="password" type="password">
            <Label>Certificate password</Label>
            <Input />
          </TextField>
        </>
      )}
      <Invitation screen={screen} />
    </>
  );
}
function Invitation({ screen }: { screen: Extract<Screen, { step: 'sign' }> }) {
  const [invite, setInvite] = useState(false);
  return (
    <>
      <Checkbox name="invite" onChange={setInvite}>
        <Checkbox.Control>
          <Checkbox.Indicator />
        </Checkbox.Control>
        <Checkbox.Content>
          <Label>Invite me to test</Label>
        </Checkbox.Content>
      </Checkbox>
      {invite && (
        <>
          <TextField
            name="email"
            type="email"
            defaultValue={screen.owner}
            isRequired
          >
            <Label>Tester email</Label>
            <Input />
            <Description>
              Use an address in{' '}
              <Link
                {...external}
                href="https://appstoreconnect.apple.com/access/users"
              >
                Users and Access
              </Link>
              .
            </Description>
            <FieldError />
          </TextField>
          <TextField
            name="group"
            defaultValue={screen.group}
            isRequired
            maxLength={64}
          >
            <Label>Internal group</Label>
            <Input />
            <FieldError />
          </TextField>
        </>
      )}
      <Build />
      <Help title="GitHub changes">
        Mobile signing settings, production app prefix and repository bundle ID.
        <Typography.Code className="break-words">
          {screen.settings.join(', ')}
        </Typography.Code>
      </Help>
      <Save />
    </>
  );
}
function TeamSetup() {
  if (s.step === 'team')
    return (
      <>
        <Team team={s.team} />
        <TextField
          name="bundle"
          defaultValue={s.bundle}
          isRequired
          pattern="[A-Za-z][A-Za-z0-9\x2d]*(?:[.][A-Za-z0-9\x2d]+)+"
        >
          <Label>Bundle ID</Label>
          <Input />
          <Description>
            Keep for a new app or match an existing{' '}
            <Link {...external} href={ids}>
              identifier
            </Link>
            .
          </Description>
          <FieldError />
        </TextField>
        <Button {...submit}>Continue to Team Keys</Button>
      </>
    );
  if (s.step === 'reuse')
    return (
      <>
        <Team team={s.team} />
        <Build />
        <Button {...submit}>Verify and continue</Button>
      </>
    );
  return null;
}
function AppleKey() {
  if (s.step !== 'key') return null;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <Link
          {...external}
          className="gap-1.5 text-sm text-accent"
          href={teamKeys}
        >
          Open Team Keys <ArrowUpRightFromSquare width={14} />
        </Link>
        <Help title="Need a key?">
          <Typography.Paragraph size="sm">
            In{' '}
            <Link {...external} href={teamKeys}>
              Team Keys
            </Link>
            , select your personal team{' '}
            <Typography.Code className="select-all">{s.team}</Typography.Code>.
            Request access if prompted.
          </Typography.Paragraph>
          <Typography.Paragraph size="sm">
            Choose Generate API Key. Name it{' '}
            <Typography.Code className="select-all">
              {s.brand} CI
            </Typography.Code>{' '}
            and select Admin. This grants access to every app on that team.
          </Typography.Paragraph>
          <Typography.Paragraph size="sm">
            Generate and download the .p8 once. Keep the original filename.
          </Typography.Paragraph>
        </Help>
      </div>
      <TextField
        name="issuer"
        defaultValue={s.issuer}
        isRequired
        pattern="[0-9A-Fa-f]{8}(?:-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}"
      >
        <Label>Issuer ID</Label>
        <Input placeholder="Paste the Issuer ID from Apple" />
        <Description>Above the key list for team {s.team}</Description>
        <FieldError />
      </TextField>
      <Upload saved={s.attachment} name="pem" keyId={s.keyId} />
      <Button {...submit}>
        Check team and app <ArrowRight />
      </Button>
    </>
  );
}
function Review() {
  if (s.step === 'review')
    return (
      <>
        <Typography.Paragraph size="sm">{s.action}</Typography.Paragraph>
        <Typography.Paragraph size="sm">
          {s.owner} ·{' '}
          <Typography.Code className="select-all">{s.team}</Typography.Code>
        </Typography.Paragraph>
        <Typography.Code className="select-all">{s.bundle}</Typography.Code>
        <Description>{s.evidence}</Description>
        <Link {...external} href={membership}>
          Verify personal membership
        </Link>
        <Check name="verified" required>
          This is my personal team and bundle ID.
        </Check>
        <Button {...submit}>
          {s.ready
            ? 'Continue to app record'
            : 'Register or update this bundle ID'}
        </Button>
        <Help title="Register manually with Apple">
          <Typography.Paragraph size="sm">
            Search{' '}
            <Link {...external} href={ids}>
              Identifiers
            </Link>{' '}
            first. If missing,{' '}
            <Link
              {...external}
              href="https://developer.apple.com/account/resources/identifiers/bundleId/add/bundle"
            >
              register an App ID
            </Link>
            .
          </Typography.Paragraph>
          <Typography.Paragraph size="sm">
            Description{' '}
            <Typography.Code className="select-all">{s.brand}</Typography.Code>
          </Typography.Paragraph>
          <Typography.Paragraph size="sm">
            Keep the default prefix for {s.team}. Choose Explicit and paste{' '}
            <Typography.Code className="select-all">{s.bundle}</Typography.Code>
            .
          </Typography.Paragraph>
          <Typography.Paragraph size="sm">
            Enable Associated Domains and In-App Purchase. Choose Continue →
            Register, then return here.
          </Typography.Paragraph>
          <Button {...secondary} form="setup" name="recheck">
            Check Apple again
          </Button>
        </Help>
      </>
    );
  return null;
}
function RecordSetup() {
  if (s.step === 'record')
    return (
      <>
        <Typography.Paragraph size="sm">
          In{' '}
          <Link {...external} href="https://appstoreconnect.apple.com/apps">
            App Store Connect
          </Link>{' '}
          select your personal team, then + → New App.
        </Typography.Paragraph>
        <Typography.Paragraph size="sm">
          iOS ·{' '}
          <Typography.Code className="select-all">{s.brand}</Typography.Code> ·
          Your listing language
        </Typography.Paragraph>
        <Typography.Paragraph size="sm">
          Bundle ID{' '}
          <Typography.Code className="select-all">{s.bundle}</Typography.Code>
        </Typography.Paragraph>
        <Typography.Paragraph size="sm">
          SKU{' '}
          <Typography.Code className="select-all">
            {s.bundle}.ios
          </Typography.Code>
        </Typography.Paragraph>
        <Typography.Paragraph size="sm">
          Choose Create. If blocked, check{' '}
          <Link {...external} href="https://appstoreconnect.apple.com/business">
            agreements
          </Link>
          .
        </Typography.Paragraph>
        <Button {...submit}>Check for the new app</Button>
      </>
    );
  if (s.step === 'sign') return <Signing screen={s} />;
  return null;
}
function Home() {
  if (s.step === 'menu')
    return s.tools.map((t) => (
      <Button
        key={t.id}
        {...submit}
        size="lg"
        variant="secondary"
        className="justify-between"
        name="tool"
        value={t.id}
      >
        {t.title}
        {t.resume ? <Description>Resume</Description> : <ArrowRight />}
      </Button>
    ));
  if (s.step === 'connect')
    return (
      <>
        {s.task === 'ios' && (
          <NativeSelect>
            <Label htmlFor="scope">Signing</Label>
            <NativeSelect.Trigger id="scope" name="scope">
              <NativeSelect.Option value="ios">
                Set up signing
              </NativeSelect.Option>
              <NativeSelect.Option value="reuse">
                Use saved settings
              </NativeSelect.Option>
            </NativeSelect.Trigger>
          </NativeSelect>
        )}
        <TextField name="github" type="password">
          <Label>GitHub token</Label>
          <Input />
          <Description>
            Leave blank for the host account or{' '}
            <Link
              {...external}
              href="https://github.com/settings/personal-access-tokens/new"
            >
              create a token
            </Link>
            .
          </Description>
        </TextField>
        <Button {...submit}>Connect</Button>
      </>
    );
  return null;
}
function Links() {
  if (s.step === 'links')
    return (
      <>
        <Typography.Paragraph size="sm">
          In{' '}
          <Link {...external} href="https://play.google.com/console/">
            Play Console
          </Link>
          , open <Typography.Code>{s.packageId}</Typography.Code> → App
          integrity → App signing.
        </Typography.Paragraph>
        <TextField
          name="fingerprint"
          defaultValue={s.fingerprint}
          isRequired
          pattern="(?:[0-9a-fA-F]{2}:){31}[0-9a-fA-F]{2}(?:, *(?:[0-9a-fA-F]{2}:){31}[0-9a-fA-F]{2})*"
        >
          <Label>App signing SHA-256 fingerprint</Label>
          <Input placeholder="AA:BB:…" />
          <Description>
            Separate certificates with commas. Skip the upload key.
          </Description>
          <FieldError />
        </TextField>
        <Check name="save" required>
          Replace production fingerprints
        </Check>
        <Button {...submit}>Save fingerprints</Button>
      </>
    );
  return null;
}
function Android() {
  const [key, setKey] = useState(s.step === 'android' ? s.key : '');
  if (s.step === 'android')
    return (
      <>
        <Typography.Code>{s.packageId}</Typography.Code>
        <NativeSelect fullWidth>
          <Label htmlFor="key">Upload key</Label>
          <NativeSelect.Trigger
            id="key"
            name="key"
            value={key}
            onChange={(e) => setKey(e.target.value)}
          >
            <NativeSelect.Option value="">
              Keep GitHub settings
            </NativeSelect.Option>
            <NativeSelect.Option value={s.backup ? 'reuse' : 'generate'}>
              {s.backup ? 'Reuse host backup' : 'Create a key for a new app'}
            </NativeSelect.Option>
          </NativeSelect.Trigger>
        </NativeSelect>
        {key === 'reuse' && (
          <TextField name="password" type="password">
            <Label>Backup password</Label>
            <Input />
          </TextField>
        )}
        {key && (
          <>
            <Check name="replace">Replace existing upload credentials</Check>
            <Check name="build">Build a signed bundle</Check>
          </>
        )}
        <Publishing />
        <Save />
      </>
    );
}
function Publishing() {
  const [publish, setPublish] = useState(false);
  if (s.step !== 'android') return null;
  return (
    <>
      <Switch name="apply" isSelected={publish} onChange={setPublish}>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        <Switch.Content>
          <Label>Set up Google Play publishing</Label>
        </Switch.Content>
      </Switch>
      {publish && (
        <>
          <Typography.Paragraph size="sm">
            <Link
              {...external}
              href="https://console.cloud.google.com/projectcreate"
            >
              Create a project
            </Link>{' '}
            named{' '}
            <Typography.Code className="select-all">
              {s.brand} Play
            </Typography.Code>{' '}
            or{' '}
            <Link
              {...external}
              href="https://console.cloud.google.com/cloud-resource-manager"
            >
              find a project
            </Link>
            .
          </Typography.Paragraph>
          <TextField
            name="project"
            defaultValue={s.project}
            pattern="[a-z][a-z0-9\x2d]{4,28}[a-z0-9]"
          >
            <Label>Project ID</Label>
            <Input />
            <FieldError />
          </TextField>
          <TextField name="google" type="password">
            <Label>Google access token</Label>
            <Input />
            <Description>Leave blank to use host credentials.</Description>
          </TextField>
          <Check name="create">Create this project using gcloud</Check>
          <Description>
            Applies to internal and production releases.
          </Description>
        </>
      )}
    </>
  );
}
function Result() {
  if (s.step === 'progress')
    return (
      <>
        <Spinner />
        <Typography.Paragraph role="status">{message}</Typography.Paragraph>
        <Link href={s.path}>Check status</Link>
      </>
    );
  if (s.step === 'result')
    return (
      <>
        {Object.entries(s.links ?? {}).map(([label, url]) => (
          <Link key={label} {...external} href={url}>
            {label}
          </Link>
        ))}
        {s.download === 'post' ? (
          <Button {...submit} name="_download" value="yes">
            Download signed bundle within two minutes
          </Button>
        ) : (
          s.download && (
            <Link href={s.download}>
              Download signed bundle within two minutes
            </Link>
          )
        )}
      </>
    );
  return null;
}
function Content() {
  const View = {
    menu: Home,
    connect: Home,
    team: TeamSetup,
    reuse: TeamSetup,
    key: AppleKey,
    review: Review,
    record: RecordSetup,
    sign: RecordSetup,
    android: Android,
    links: Links,
    result: Result,
    progress: Result,
  }[s.step];
  return <View />;
}
function theme(dark: boolean) {
  const mode = dark ? 'dark' : 'light';
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.classList.toggle('light', !dark);

  try {
    localStorage.setItem('tools-theme', mode);
  } catch {
    return dark;
  }
  return dark;
}
function Stage() {
  if (!step) return null;
  const heading = [
    'Choose your Apple team',
    'Connect your Apple key',
    'Confirm your personal team',
    'Create the app record',
    'Sign and distribute',
  ][step - 1];
  return (
    <div className="grid gap-3">
      <ProgressBar
        value={step}
        maxValue={5}
        aria-label="TestFlight setup"
        size="sm"
      >
        <Description>Step {step} of 5</Description>
        <ProgressBar.Track>
          <ProgressBar.Fill />
        </ProgressBar.Track>
      </ProgressBar>
      <Typography.Heading level={2}>{heading}</Typography.Heading>
    </div>
  );
}
function Feedback() {
  return (
    <>
      {message && s.step !== 'progress' && (
        <Alert
          role={failed ? 'alert' : 'status'}
          status={
            failed
              ? 'danger'
              : message.startsWith('Cancelled')
                ? 'default'
                : 'success'
          }
        >
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>
              {failed
                ? 'Action required'
                : s.step === 'result' && !message.startsWith('Cancelled')
                  ? 'Completed'
                  : null}
            </Alert.Title>
            <Alert.Description>{message}</Alert.Description>
          </Alert.Content>
        </Alert>
      )}
    </>
  );
}
function Connection() {
  if (!s.repo) return null;
  return (
    <Help title="Settings">
      {step > 1 && 'bundle' in s && (
        <>
          <Label>Apple team</Label>
          <Typography.Paragraph size="sm">
            {s.team} · {s.bundle}
          </Typography.Paragraph>
          {s.step === 'key' && <Description>{s.checkpoint}</Description>}
          <Button {...secondary} form="setup" name="changeTeam">
            Change team and clear draft
          </Button>
          <Separator />
        </>
      )}
      <Label>GitHub repository</Label>
      <Link {...external} href={'https://github.com/' + s.repo}>
        {s.repo}
      </Link>
      <Button {...secondary} form="setup" name="_disconnect">
        Change connection
      </Button>
      <Description>
        Uploads stay encrypted on this host until removed or setup finishes.
      </Description>
    </Help>
  );
}
function Footer() {
  if (s.step === 'progress' || s.step === 'result') return null;
  return (
    <footer className="mt-2 flex items-center justify-between gap-2">
      {active && (
        <Button {...secondary} variant="ghost" form="setup" name="_menu">
          Save and return
        </Button>
      )}
      <Button {...secondary} variant="ghost" name="_cancel" form="cancel">
        Cancel
      </Button>
    </footer>
  );
}
function Heading() {
  const [dark, setDark] = useState(() => {
    try {
      return theme(localStorage.getItem('tools-theme') === 'dark');
    } catch {
      return false;
    }
  });
  return (
    <header className="mb-4 flex items-center gap-1">
      <Typography.Heading className="mr-auto">{title}</Typography.Heading>
      <Connection />
      <Button
        size="sm"
        isIconOnly
        variant="ghost"
        aria-label={dark ? 'Light mode' : 'Dark mode'}
        onPress={() => setDark(theme(!dark))}
      >
        {dark ? <Sun /> : <Moon />}
      </Button>
    </header>
  );
}
function App() {
  const { draft, edit } = useDraft(s.fields, csrf);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto max-w-lg p-4 font-sans sm:py-16">
      <Heading />
      <Card className="p-5 sm:p-7">
        <Card.Content onInput={(e) => edit(e.target, e.nativeEvent)}>
          <Form
            id="setup"
            className="flex flex-col gap-5 break-words"
            method="post"
            action={action}
            encType="multipart/form-data"
            autoComplete="off"
            validationBehavior="native"
            onSubmit={(e) => {
              if (busy) e.preventDefault();
              setBusy(true);
            }}
          >
            <input type="hidden" name="_csrf" value={csrf} />
            <Stage />
            <Feedback />
            {s.uploadError && (
              <Alert status="danger">
                <Alert.Content>{s.uploadError}</Alert.Content>
              </Alert>
            )}
            <Content />

            {draft && <Description role="status">{draft}</Description>}
            {busy && (
              <Alert role="status">
                <Spinner />
                <Alert.Content>Working…</Alert.Content>
              </Alert>
            )}
          </Form>
        </Card.Content>
      </Card>
      <Footer />
    </div>
  );
}
createRoot(root).render(
  <>
    <App />
    <Form
      id="cancel"
      method="post"
      action={action}
      encType="multipart/form-data"
    >
      <input type="hidden" name="_csrf" value={csrf} />
    </Form>
  </>
);
