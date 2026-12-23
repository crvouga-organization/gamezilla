import type { FileStep } from './file-steps';
import { playFileSteps } from './file-steps';

type Asked = MessageEvent<{ readonly steps: readonly FileStep[] }>;

globalThis.onmessage = ({ data, ports }: Asked) => {
  void playFileSteps(data.steps).then((outcomes) =>
    ports[0]?.postMessage(outcomes)
  );
};
globalThis.postMessage('started');
