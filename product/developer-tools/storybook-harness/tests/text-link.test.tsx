import { describe, expect, mock, test } from 'bun:test';
import { TextLink } from '@platform/ui-client/text-link';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderUi } from './render';

describe('TextLink', () => {
  test('a real link, inline and tinted by default', () => {
    renderUi(() => <TextLink href="/terms">{'terms'}</TextLink>);
    const link = screen.getByRole('link', { name: 'terms' });
    expect(link).toHaveAttribute('href', '/terms');
    expect(link).not.toHaveAttribute('target');
    expect(link).toHaveAttribute('data-variant', 'inline');
    expect(link.className).toMatch(/\btextLink\b/);
  });

  test('external opens a new tab safely and says so', () => {
    renderUi(() => (
      <TextLink href="https://example.com" external variant="standalone">
        {'Guide'}
      </TextLink>
    ));
    const link = screen.getByRole('link', {
      name: 'Guide (opens in a new tab)',
    });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link.className).toMatch(/\bmin-h-ui-control-md\b/);
  });

  test('download names the saved file', () => {
    renderUi(() => (
      <TextLink href="data:text/plain,hi" download="hi.txt" tone="secondary">
        {'Download'}
      </TextLink>
    ));
    const link = screen.getByRole('link', { name: 'Download' });
    expect(link).toHaveAttribute('download', 'hi.txt');
    expect(link.className).toMatch(/\btext-text-secondary\b/);
  });

  test('onPress takes a plain click and leaves a modified click to the browser', () => {
    const onPress = mock();
    renderUi(() => (
      <TextLink href="/games" onPress={onPress}>
        {'Games'}
      </TextLink>
    ));
    const link = screen.getByRole('link', { name: 'Games' });
    const plain = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      button: 0,
    });
    link.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(true);
    expect(onPress).toHaveBeenCalledTimes(1);
    const modified = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      metaKey: true,
    });
    link.dispatchEvent(modified);
    expect(modified.defaultPrevented).toBe(false);
    expect(onPress).toHaveBeenCalledTimes(1);
    fireEvent.click(link, { ctrlKey: true });
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('TextLink without a target', () => {
  test('keeps its place while the target is on its way, and cannot be followed yet', () => {
    const onPress = mock();
    const [href, setHref] = createSignal<string | null>(null);
    renderUi(() => (
      <TextLink href={href()} variant="standalone" onPress={onPress}>
        {'Your games'}
      </TextLink>
    ));
    const link = screen.getByRole('link', { name: 'Your games' });
    expect(link).not.toHaveAttribute('href');
    expect(link).toHaveAttribute('aria-disabled', 'true');
    expect(link).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(link);
    expect(onPress).not.toHaveBeenCalled();
    setHref('/games.csv');
    flush();
    expect(screen.getByRole('link', { name: 'Your games' })).toBe(link);
    expect(link).toHaveAttribute('href', '/games.csv');
    expect(link).not.toHaveAttribute('aria-disabled');
    expect(link).not.toHaveAttribute('aria-busy');
    expect(link.className).toMatch(/\bmin-h-ui-control-md\b/);
  });
});
