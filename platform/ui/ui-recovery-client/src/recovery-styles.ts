export const CRASH_OVERLAY_STYLES = `
  #assert-crash-overlay {
    --assert-bg: var(--ui-color-background, Canvas);
    --assert-surface: var(--ui-color-surface-overlay, Canvas);
    --assert-border: var(--ui-ring-hairline, thin) solid var(--ui-color-border, ButtonBorder);
    --assert-text: var(--ui-color-text, CanvasText);
    --assert-muted: var(--ui-color-text-secondary, CanvasText);
    --assert-inset: var(--ui-space-section, 1em);
    --assert-gap: var(--ui-space-stack, 1em);
    position: fixed;
    box-sizing: border-box;
    border: none;
    width: 100%;
    max-width: none;
    height: 100%;
    max-height: none;
    margin: 0;
    color: var(--assert-text);
    inset: 0;
    z-index: var(--ui-layer-overlay, 2147483647);
    background: var(--ui-color-scrim, Canvas);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: min(var(--assert-inset), 4vmin);
    font-family: var(--ui-font-sans, system-ui);
  }
  #assert-crash-overlay .assert-card {
    background: var(--assert-surface);
    border: var(--assert-border);
    border-radius: var(--ui-radius-sheet, 1em);
    max-width: var(--ui-max-width-prose, 60ch);
    width: 100%;
    box-shadow: var(--ui-elev-overlay, none);
    max-height: 100%;
    overflow: auto;
    overscroll-behavior: contain;
  }
  #assert-crash-overlay .assert-header {
    padding: var(--ui-space-5, 1em) var(--assert-inset);
    border-bottom: var(--assert-border);
    display: flex;
    align-items: center;
    gap: var(--assert-gap);
  }
  #assert-crash-overlay .assert-icon {
    width: var(--ui-icon-size-xl, 2em);
    height: var(--ui-icon-size-xl, 2em);
    border-radius: var(--ui-radius-control, 0.5em);
    background: var(--ui-color-destructive-active, Highlight);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--ui-color-on-destructive, HighlightText);
    font-size: var(--ui-font-size-base, medium);
    font-weight: var(--ui-text-label-weight, bold);
    flex-shrink: 0;
  }
  #assert-crash-overlay .assert-title {
    color: var(--assert-text);
    font-family: var(--ui-font-display, inherit);
    font-size: var(--ui-text-title-size, larger);
    font-weight: var(--ui-text-title-weight, bold);
    margin: 0;
  }
  #assert-crash-overlay .assert-message {
    padding: var(--ui-space-5, 1em) var(--assert-inset);
    color: var(--assert-text);
    font-size: var(--ui-text-body-size, medium);
    line-height: var(--ui-line-height-normal, normal);
    margin: 0;
    word-break: break-word;
  }
  #assert-crash-overlay .assert-context {
    margin: 0 var(--assert-inset) var(--ui-space-5, 1em);
    padding: var(--ui-space-4, 1em);
    background: var(--assert-bg);
    border: var(--assert-border);
    border-radius: var(--ui-radius-control, 0.5em);
    font-family: var(--ui-font-mono, monospace);
    font-size: var(--ui-text-caption-size, small);
    line-height: var(--ui-line-height-normal, normal);
    color: var(--assert-muted);
    max-height: min(35dvh, 18em);
    overflow: auto;
    white-space: pre-wrap;
    word-break: break-all;
  }
  #assert-crash-overlay .assert-actions {
    padding: var(--ui-space-4, 1em) var(--assert-inset) var(--ui-space-5, 1em);
    display: flex;
    flex-wrap: wrap;
    gap: var(--assert-gap);
    align-items: center;
    border-top: var(--assert-border);
  }
  #assert-crash-overlay .assert-btn {
    padding: var(--ui-space-sm, 0.5em) var(--ui-space-lg, 1em);
    border-radius: var(--ui-radius-control, 0.5em);
    font-size: var(--ui-text-label-size, medium);
    font-weight: var(--ui-text-label-weight, bold);
    cursor: pointer;
    border: none;
    font-family: inherit;
    min-height: var(--ui-control-size-md, 3em);
  }
  #assert-crash-overlay .assert-btn-primary {
    background: var(--ui-color-tint-active, Highlight);
    color: var(--ui-color-on-primary, HighlightText);
  }
  #assert-crash-overlay .assert-btn-primary:hover {
    background: var(--ui-color-primary-deep, Highlight);
  }
  #assert-crash-overlay .assert-btn-secondary {
    background: transparent;
    color: var(--assert-text);
    border: var(--assert-border);
  }
  #assert-crash-overlay .assert-btn-secondary:hover {
    background: var(--ui-color-interactive-hover, ButtonFace);
  }
  #assert-crash-overlay .assert-suppressed {
    color: var(--assert-muted);
    font-size: var(--ui-text-caption-size, small);
    margin-left: auto;
  }
`;
