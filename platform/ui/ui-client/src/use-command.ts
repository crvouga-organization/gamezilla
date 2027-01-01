import type { Accessor } from 'solid-js';
import { useCommandRegistry } from './command-registry-context/index';
import {
  DEFAULT_OPEN_SHORTCUTS,
  matchOpenShortcut,
} from './command-registry-shortcuts';
import type { CommandId } from './types';
import { useDocumentShortcuts } from './use-document-shortcuts';

export type CommandPaletteShortcutOptions = {
  keys?: readonly string[] | undefined;
  enabled?: Accessor<boolean> | undefined;
};

export function useCommandPaletteShortcut(
  options: CommandPaletteShortcutOptions = {}
): void {
  const reg = useCommandRegistry();
  const keys = options.keys ?? DEFAULT_OPEN_SHORTCUTS;
  useDocumentShortcuts({
    enabled: options.enabled ?? ((): boolean => true),
    onKeyDown: (like) => {
      if (like.repeat || !matchOpenShortcut(like, keys)) return false;
      reg.toggle();
      return true;
    },
  });
}

export type UseCommandPaletteResult = {
  open: () => void;
  close: () => void;
  toggle: () => void;
  isOpen: Accessor<boolean>;
  run: (id: CommandId) => Promise<void>;
  isRunning: Accessor<boolean>;
};

export function useCommandPalette(): UseCommandPaletteResult {
  const reg = useCommandRegistry();
  return {
    open: reg.open,
    close: reg.close,
    toggle: reg.toggle,
    isOpen: reg.isOpen,
    run: reg.invoke,
    isRunning: () => reg.runningId() !== null,
  };
}

export type UseCommandResult = {
  run: () => Promise<void>;
  isRunning: Accessor<boolean>;
  error: Accessor<string | undefined>;
  exists: Accessor<boolean>;
};

export function useCommand(id: string): UseCommandResult {
  const reg = useCommandRegistry();
  return {
    run: () => reg.invoke(id),
    isRunning: () => reg.runningId() === id,
    error: () => reg.getError(id),
    exists: () => reg.commands().some((cmd) => cmd.id === id),
  };
}
