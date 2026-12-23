import type { FileStep } from './file-steps';
import { playFileSteps } from './file-steps';

type Asked = MessageEvent<{ readonly steps: readonly FileStep[] }>;

globalThis.onmessage = ({ data }: Asked) => {
  void playFileSteps(data.steps).then((outcomes) =>
    globalThis.postMessage(outcomes)
  );
};
globalThis.postMessage('started');
