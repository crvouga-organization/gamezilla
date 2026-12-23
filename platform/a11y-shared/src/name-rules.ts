import { accessibleName, normalizeName } from './accessible-name';
import type { ActRule } from './act-rule';
import { isBlock } from './blocks';
import { ancestorsOf, isElementNode, visitTree } from './dom-access';
import { NAME_FROM_CONTENT_ROLES, roleOf, tagOf } from './roles';
import { isHiddenFromAt, isRendered, unpainted } from './visibility';

function exposedWithRole(roles: ReadonlySet<string>) {
  return (element: Element): boolean => {
    const role = roleOf(element);
    return role !== null && roles.has(role) && !isHiddenFromAt(element);
  };
}

function hasName(element: Element): boolean {
  return accessibleName(element).length > 0;
}

const imageButton = (element: Element): boolean =>
  tagOf(element) === 'input' && element.getAttribute('type') === 'image';

export const buttonName: ActRule = {
  id: '97a4e1',
  title: 'Button has non-empty accessible name',
  wcag: ['4.1.2'],
  applicable: (element) =>
    exposedWithRole(new Set(['button']))(element) && !imageButton(element),
  passes: hasName,
};

export const dialogName: ActRule = {
  id: 'dialog-name',
  title: 'Dialog has a non-empty accessible name',
  wcag: ['4.1.2'],
  applicable: exposedWithRole(new Set(['dialog', 'alertdialog'])),
  passes: hasName,
};

export const imageButtonName: ActRule = {
  id: 'image-button-name',
  title: 'Image button has a non-empty accessible name',
  wcag: ['1.1.1', '4.1.2'],
  applicable: (element) => imageButton(element) && !isHiddenFromAt(element),
  passes: hasName,
};

export const selectableItemName: ActRule = {
  id: 'selectable-item-name',
  title: 'Selectable item has a non-empty accessible name',
  wcag: ['4.1.2'],
  applicable: exposedWithRole(new Set(['tab', 'option', 'treeitem'])),
  passes: hasName,
};

export const linkName: ActRule = {
  id: 'c487ae',
  title: 'Link has non-empty accessible name',
  wcag: ['2.4.4', '2.4.9', '4.1.2'],
  applicable: exposedWithRole(new Set(['link'])),
  passes: hasName,
};

const FORM_FIELD_ROLES = new Set([
  'checkbox',
  'combobox',
  'listbox',
  'menuitemcheckbox',
  'menuitemradio',
  'radio',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'textbox',
]);

export const formFieldName: ActRule = {
  id: 'e086e5',
  title: 'Form field has non-empty accessible name',
  wcag: ['4.1.2'],
  applicable: exposedWithRole(FORM_FIELD_ROLES),
  passes: hasName,
};

export const menuitemName: ActRule = {
  id: 'm6b1q3',
  title: 'Menuitem has non-empty accessible name',
  wcag: ['4.1.2'],
  applicable: exposedWithRole(new Set(['menuitem'])),
  passes: hasName,
};

export const imageName: ActRule = {
  id: '23a2a8',
  title: 'Image has non-empty accessible name',
  wcag: ['1.1.1'],
  applicable: exposedWithRole(new Set(['img'])),
  passes: hasName,
};

type TextToken =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'element'; readonly element: Element }
  | { readonly kind: 'space' };

const SPACE: TextToken = { kind: 'space' };

function isolatedArtworkGlyphs(image: Element): boolean {
  const marks = Array.from(image.querySelectorAll('text'));
  const panels = new Set<Element | null>(
    marks.map((mark) => mark.closest('svg'))
  );
  return (
    panels.size > 1 &&
    !panels.has(image) &&
    marks.every((mark) => /^[\p{L}\p{N}]$/u.test(mark.textContent ?? '')) &&
    marks.map((mark) => mark.textContent).join('') === image.textContent?.trim()
  );
}

function decorativeArtwork(child: Element): boolean {
  return (
    tagOf(child) === 'svg' &&
    child.getAttribute('role') === 'img' &&
    child.getAttribute('aria-hidden') === 'true' &&
    child.querySelector('path,rect,polygon,circle,image,use') !== null &&
    isolatedArtworkGlyphs(child) &&
    !/^\s*[+−-]?[\p{N}.%,\s]+$/u.test(child.textContent ?? '') &&
    child.querySelector('a,foreignObject,[tabindex]') === null
  );
}

function labelPart(child: Element, treeItem: boolean): boolean {
  if (treeItem && roleOf(child) === 'treeitem' && !isHiddenFromAt(child))
    return false;
  return isRendered(child) && !unpainted(child) && !decorativeArtwork(child);
}

function renderedTokens(parent: Node, treeItem: boolean): TextToken[] {
  const tokens: TextToken[] = [];
  for (const child of parent.childNodes) {
    if (child.nodeType === child.TEXT_NODE) {
      tokens.push({ kind: 'text', text: child.textContent ?? '' });
    } else if (isElementNode(child) && labelPart(child, treeItem)) {
      tokens.push({ kind: 'element', element: child });
    }
  }
  return tokens;
}

function childTokens(
  token: TextToken,
  treeItem: boolean
): readonly TextToken[] {
  if (token.kind !== 'element') return [];
  const inner = renderedTokens(token.element, treeItem);
  return isBlock(token.element) ? [...inner, SPACE] : inner;
}

function tokenText(token: TextToken): string {
  if (token.kind === 'text') return token.text;
  if (token.kind === 'space') return ' ';
  return isBlock(token.element) ? ' ' : '';
}

export function visibleText(element: Element): string {
  if (unpainted(element) || ancestorsOf(element).some(unpainted)) return '';
  let out = '';
  const treeItem = roleOf(element) === 'treeitem';
  visitTree(
    renderedTokens(element, treeItem),
    (token) => childTokens(token, treeItem),
    (token) => {
      out += tokenText(token);
    }
  );
  return out;
}

function comparable(text: string): string {
  return normalizeName(text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' '));
}

const WIDGET_ROLES_FROM_CONTENT = new Set(
  [...NAME_FROM_CONTENT_ROLES].filter(
    (role) =>
      ![
        'cell',
        'columnheader',
        'heading',
        'row',
        'rowheader',
        'tooltip',
      ].includes(role)
  )
);

export const labelInName: ActRule = {
  id: '2ee8b8',
  title: 'Visible label is part of accessible name',
  wcag: ['2.5.3'],
  applicable: (element) =>
    exposedWithRole(WIDGET_ROLES_FROM_CONTENT)(element) &&
    comparable(visibleText(element)).length > 0,
  passes: (element) =>
    comparable(accessibleName(element)).includes(
      comparable(visibleText(element))
    ),
};
