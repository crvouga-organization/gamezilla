export type TigerInvariant =
  | 'log-seq-contiguity'
  | 'live-vs-log'
  | 'command-id-dedup-stable'
  | 'durable-queue-matches-memory'
  | 'healed-queue-drained'
  | 'client-lastseq-equals-server-tip';
