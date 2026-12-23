import {
  catalogueSourceFilePrefix,
  catalogueSourcePartKey,
  type SavedCatalogueSource,
  savedCatalogueSourceKey,
  savedCatalogueSourceSchema,
} from '@product/game-puzzle-catalogue-shared/catalogue-load';
import { readUtf8, writeUtf8 } from '@platform/object-store-shared/helpers';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { PuzzleCatalogueSource } from '@platform/turn-game-shared/game-puzzles';

export class SavedCatalogueSourceStore {
  constructor(
    private readonly store: ObjectStore,
    private readonly source: Pick<PuzzleCatalogueSource, 'key' | 'name'>
  ) {}

  async read(): Promise<SavedCatalogueSource | null> {
    const value = await readUtf8(
      this.store,
      savedCatalogueSourceKey(this.source.key)
    );
    return value === null
      ? null
      : savedCatalogueSourceSchema.parse(JSON.parse(value));
  }

  async save(input: SavedCatalogueSource): Promise<SavedCatalogueSource> {
    const saved = savedCatalogueSourceSchema.parse(input);
    const existing = await this.read();
    if (existing !== null) return existing;
    const parts = new Set(
      await this.store.listKeys(
        catalogueSourceFilePrefix(this.source.key, saved.id)
      )
    );
    for (let part = 0; part < saved.chunks; part += 1) {
      if (!parts.has(catalogueSourcePartKey(this.source.key, saved.id, part)))
        throw new Error(
          `The ${this.source.name} upload is incomplete. Choose the file again.`
        );
    }
    await writeUtf8(
      this.store,
      savedCatalogueSourceKey(this.source.key),
      JSON.stringify(saved),
      'application/json'
    );
    return saved;
  }
}
