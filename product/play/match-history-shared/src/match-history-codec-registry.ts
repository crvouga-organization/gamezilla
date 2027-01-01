import type sql from '@platform/sql-shared/sql';
import type { ChessHistoryCodecPort } from './match-history-codec';

type CodecLoader = () => Promise<ChessHistoryCodecPort>;

type CodecRegistryState = {
  loader?: CodecLoader | undefined;
  loaded?: ChessHistoryCodecPort | undefined;
  loading?: Promise<ChessHistoryCodecPort | undefined> | undefined;
};

const CODEC_REGISTRY: CodecRegistryState = {};

export function registerChessHistoryCodecLoader(loader: CodecLoader): void {
  CODEC_REGISTRY.loader = loader;
}

export function getLoadedChessHistoryCodec():
  | ChessHistoryCodecPort
  | undefined {
  return CODEC_REGISTRY.loaded;
}

export function loadRegisteredChessHistoryCodec(): Promise<
  ChessHistoryCodecPort | undefined
> {
  if (CODEC_REGISTRY.loaded !== undefined) {
    return Promise.resolve(CODEC_REGISTRY.loaded);
  }
  if (CODEC_REGISTRY.loader === undefined) return Promise.resolve(undefined);
  if (CODEC_REGISTRY.loading !== undefined) return CODEC_REGISTRY.loading;
  CODEC_REGISTRY.loading = CODEC_REGISTRY.loader().then(
    (codec) => {
      CODEC_REGISTRY.loaded = codec;
      CODEC_REGISTRY.loading = undefined;
      return codec;
    },
    () => {
      CODEC_REGISTRY.loading = undefined;
      return undefined;
    }
  );
  return CODEC_REGISTRY.loading;
}

export function resetRegisteredChessHistoryCodecForTests(): void {
  CODEC_REGISTRY.loader = undefined;
  CODEC_REGISTRY.loaded = undefined;
  CODEC_REGISTRY.loading = undefined;
}

export type MinimalSqlWriter = {
  run: (query: ReturnType<typeof sql>) => Promise<{ readonly changes: number }>;
  query: <T extends Record<string, unknown>>(
    query: ReturnType<typeof sql<T>>
  ) => Promise<T[]>;
};

export function loadHistoryCodecForGames(gameIds: readonly string[]) {
  return gameIds.includes('chess')
    ? loadRegisteredChessHistoryCodec()
    : Promise.resolve(undefined);
}
