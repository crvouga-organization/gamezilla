// @io-wall-ok timers coordination
import {
  type RpcRequest,
  type RpcResponse,
  type SqlWire,
  serializeSql,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import {
  sqlDbHostSharedWorkerName,
  sqlDbHostSharedWorkerUrl,
} from '@platform/sql-client-sqlite-web-shared/sql-db-host-protocol';

export function fixtureCommand(
  statement: SqlWire,
  dbName: string,
  origin: string
) {
  return {
    name: sqlDbHostSharedWorkerName(),
    url: sqlDbHostSharedWorkerUrl(),
    statement: serializeSql(statement),
    dbName,
    origin,
  };
}

export async function executeFixture(
  command: ReturnType<typeof fixtureCommand>
) {
  if (location.origin !== command.origin || location.hostname !== '127.0.0.1')
    throw Error('Fixture requires an isolated loopback origin');
  const { port } = new SharedWorker(command.url, {
    name: command.name,
    type: 'module',
  });
  let counter = 0;
  function send(op: 'connect' | 'run' | 'disconnect') {
    const id = 'fixture-' + String(++counter);
    const message: RpcRequest = {
      op,
      id,
      dbName: command.dbName,
      payload: op === 'run' ? command.statement : {},
    };
    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(Error('Local database did not answer ' + op)),
        8000
      );
      port.onmessage = (event: MessageEvent<RpcResponse>) => {
        const reply = event.data;
        if (reply.id !== id) return;
        clearTimeout(timeout);
        if (reply.ok) resolve();
        else reject(Error(reply.error.message));
      };
      port.postMessage(message);
    });
  }
  try {
    await send('connect');
    try {
      await send('run');
    } finally {
      await send('disconnect');
    }
  } finally {
    port.close();
  }
}
