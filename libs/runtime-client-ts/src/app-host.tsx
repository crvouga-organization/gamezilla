import type {
  Client,
  ClientAppProps,
} from '@libs/app-root-client-ts/create-client';
import type { JSX } from '@solidjs/web';

/**
 * Mounts the product a client opened, as one embedded app on its own in-memory
 * history, at the address that history holds.
 */
export function AppHost(props: {
  readonly app: Client;
  readonly history: NonNullable<ClientAppProps['history']>;
  readonly host?: ClientAppProps['host'];
}): JSX.Element {
  return <props.app.App embedded history={props.history} host={props.host} />;
}
