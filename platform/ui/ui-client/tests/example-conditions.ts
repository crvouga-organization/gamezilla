import { BREAKPOINT_MIN_DESKTOP } from '@pkgs/ui-root-shared-ts/breakpoints';
export const viewports = {
  phone: { name: 'Phone', styles: { width: '390px', height: '844px' } },
  tablet: { name: 'Tablet', styles: { width: '768px', height: '1024px' } },
  desktop: { name: 'Desktop', styles: { width: '1440px', height: '900px' } },
};

export const backgrounds = {
  options: {
    canvas: { name: 'Canvas', value: 'var(--ui-color-background)' },
    surface: { name: 'Surface', value: 'var(--ui-color-surface)' },
    muted: { name: 'Muted surface', value: 'var(--ui-color-surface-muted)' },
  },
  grid: { cellSize: 4, cellAmount: 4, opacity: 0.1 },
};

export function supportsPreview(needsDesktop: boolean, width: number): boolean {
  return !needsDesktop || width >= BREAKPOINT_MIN_DESKTOP;
}

export function storyReducedMotion(globals: Record<string, unknown>): boolean {
  return globals['motion'] !== 'system';
}
