export type IsolatedWorker = {
  post(value: unknown): void;
  subscribe(listener: (value: unknown) => void): () => void;
  onError(listener: (message: string) => void): () => void;
  terminate(): void | Promise<void>;
};
