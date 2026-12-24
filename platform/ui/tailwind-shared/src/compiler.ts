import type { Plugin } from 'vite';

export async function compileDesignSystem(): Promise<Plugin[]> {
  const { default: tailwindcss } = await import('@tailwindcss/vite');
  return tailwindcss();
}
