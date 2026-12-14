import { expect, test } from 'bun:test';
import { swiftPresentationIssues } from './swift-format';

test('Swift presentation checks inspect constructors, aliases and member access in the parse tree', () => {
  expect(
    swiftPresentationIssues(
      [
        '(unresolved_decl_ref_expr type="<null>" name="VStack" function_ref=unapplied)',
        ' (unresolved_dot_expr type="<null>" field="padding" function_ref=unapplied)',
        ' (type_unqualified_ident id="Color" unbound)',
        ' (unresolved_dot_expr type="<null>" field="Button" function_ref=unapplied)',
      ].join('\n')
    )
  ).toEqual(['VStack', 'padding', 'Color', 'Button']);
});

test('Swift launch content, composition and text literals are data', () => {
  expect(
    swiftPresentationIssues(
      [
        '(unresolved_decl_ref_expr type="<null>" name="ProductWelcome" function_ref=unapplied)',
        '(unresolved_dot_expr type="<null>" field="environment" function_ref=unapplied)',
        '(string_literal_expr type="<null>" encoding=utf8 value="Button")',
      ].join('\n')
    )
  ).toEqual([]);
});
