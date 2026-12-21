const TIGER_INVARIANTS = [
  'log-seq-contiguity',
  'live-vs-log',
  'command-id-dedup-stable',
  'durable-queue-matches-memory',
  'healed-queue-drained',
  'client-lastseq-equals-server-tip',
] as const;

export type TigerInvariant = (typeof TIGER_INVARIANTS)[number];
