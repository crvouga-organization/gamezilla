export type MutationTraceIndex = {
  findTraceIds(mutationId: string): Promise<readonly string[]>;
};
