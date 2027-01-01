import { For } from 'solid-js';
import { expect } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ExampleRoot } from '../../storybook/fixtures/example-root';
import * as artwork from './index';
import { GameTableArt } from './brand';

export default {
  id: 'components-illustration',
  title: 'Atoms/Illustration',
  component: GameTableArt,
} satisfies Meta;

export const Catalog: StoryObj = {
  render: () => (
    <ExampleRoot>
      <div class="box flex-row flex-wrap gap-4">
        <For each={Object.entries(artwork)}>
          {([name, Art]) => (
            <div class="box items-center gap-1">
              <Art />
              <span class="text textCaption">{name.replace(/Art$/, '')}</span>
            </div>
          )}
        </For>
      </div>
    </ExampleRoot>
  ),
  play: async ({ canvasElement }) => {
    const pictures = canvasElement.querySelectorAll('svg[data-art]');
    await expect(pictures).toHaveLength(Object.keys(artwork).length);
    const sources = new Set<string>();
    for (const picture of pictures) {
      sources.add(picture.innerHTML);
      await expect(picture.querySelector('image')).toBeNull();
      await expect(picture).toHaveAttribute('aria-hidden', 'true');
      await expect(picture).toHaveAttribute('width', '32');
      await expect(picture).toHaveAttribute('height', '32');
    }
    await expect(sources.size).toBe(pictures.length);
  },
};
