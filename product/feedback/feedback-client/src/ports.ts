export type ConnectionPort = {
  online(): boolean;
  subscribe(listener: () => void): () => void;
};
