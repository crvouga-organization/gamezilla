/// <reference lib="webworker" />
export type SharedWorkerSays =
  | `visit ${number}`
  | `said ${string}`
  | 'somebody left';

declare const self: SharedWorkerGlobalScope;

const ports = new Set<MessagePort>();
const life = { visits: 0 };

function tellAll(what: SharedWorkerSays): void {
  for (const port of ports) port.postMessage(what);
}

self.onconnect = ({ ports: [port] }) => {
  if (port === undefined) return;
  life.visits += 1;
  ports.add(port);
  port.onmessage = ({ data }) => tellAll(`said ${String(data)}`);
  port.addEventListener('close', () => {
    ports.delete(port);
    tellAll('somebody left');
  });
  port.start();
  const greeting: SharedWorkerSays = `visit ${life.visits}`;
  port.postMessage(greeting);
};
