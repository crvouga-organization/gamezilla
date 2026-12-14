import { Catalog, type CatalogItem } from '@pkgs/ui-catalog-client-ts/catalog';
import { ExampleRoot } from '@pkgs/ui-root-client-ts/fixtures/example-root';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';

const DEMO_ITEMS: readonly CatalogItem[] = [
  { id: 'button', label: 'Button', category: 'Inputs' },
  { id: 'switch', label: 'Switch', category: 'Inputs' },
  { id: 'list', label: 'List', category: 'Data Display' },
];

export default function CatalogExample(): JSX.Element {
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const currentId = (): string => selectedId() ?? 'button';

  return (
    <ExampleRoot>
      <label class="text textLabel text-text-secondary">
        {'Index (search + grouped list)'}
      </label>
      <div class="card">
        <div class="box h-80">
          <Catalog purpose="find" items={DEMO_ITEMS} onSelect={setSelectedId} />
        </div>
      </div>

      <div class="divider" role="separator" />

      <label class="text textLabel text-text-secondary">
        {'Detail (prev / next bottom bar)'}
      </label>
      <div class="card">
        <div class="box h-60">
          <Catalog
            purpose="read"
            items={DEMO_ITEMS}
            currentId={currentId()}
            onNavigate={setSelectedId}
          >
            <p class="text">{`Selected: ${currentId()}. Use the arrows to move.`}</p>
          </Catalog>
        </div>
      </div>
    </ExampleRoot>
  );
}
