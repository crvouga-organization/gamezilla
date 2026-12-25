import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { specLocationProblems } from './spec-location';

const domains = new Set(['product/friends/specs', 'product/profile/specs']);

describe('specLocationProblems', () => {
  test('keeps code and interpretations out of the canonical spec tree', () => {
    const files = [
      ...['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs'].map(
        (extension) => ({
          path: `product/friends/specs/binding.${extension}`,
          text: 'export const binding = {};',
        })
      ),
      {
        path: 'product/friends/specs/interpreted.qnt',
        text: '// @spec-interpretation\nmodule interpreted {}',
      },
      {
        path: 'product/friends/specs/fixture.qnt',
        text: '// @spec-meta\nmodule fixture {}',
      },
    ];
    expect(specLocationProblems(files, domains)).toEqual([
      ...files
        .slice(0, 8)
        .map(
          (file) =>
            `${file.path}: specs/ contains no implementation code — bindings and runners live outside specs/`
        ),
      'product/friends/specs/interpreted.qnt: marked Quint modules require a registered spec campaign domain',
      'product/friends/specs/fixture.qnt: marked Quint modules require a registered spec campaign domain',
    ]);
  });

  test('accepts canonical specs and marked test-only Quint fixtures', () => {
    expect(
      specLocationProblems(
        [
          {
            path: 'product/friends/specs/friendship.qnt',
            text: 'module friendship {}',
          },
          {
            path: 'platform/spec-languages/quint-server/tests/fixtures/door.qnt',
            text: '// @spec-meta — parser fixture\nmodule door {}',
          },
        ],
        domains
      )
    ).toEqual([]);
  });
});

describe('composed product models', () => {
  test('keeps composed product models and their helpers in a registered spec campaign', () => {
    const files = [
      {
        path: 'specs/system/whole-system.qnt',
        text: '// @spec-interpretation\n// Sources: product/friends/specs, product/profile/specs\nmodule whole_system {}',
      },
      {
        path: 'specs/system/universe.qnt',
        text: '// @spec-meta — finite model bounds\nmodule universe {}',
      },
    ];
    expect(specLocationProblems(files, domains, new Set(['system']))).toEqual(
      []
    );
    expect(specLocationProblems(files, domains)).toHaveLength(2);
    expect(
      specLocationProblems(
        [
          {
            ...present(files[0], 'files[0]'),
            path: 'apps/stack/tests/quint/system/whole-system.qnt',
          },
        ],
        domains
      )
    ).toEqual([
      "apps/stack/tests/quint/system/whole-system.qnt: product Quint interpretations live in a context's specs folder",
    ]);
  });
});

describe('product specs outside specs/', () => {
  test('rejects product specs and ambiguous exceptions outside specs', () => {
    expect(
      specLocationProblems(
        [
          {
            path: 'product/friends/friends-harness/tests/friend.feature',
            text: 'Feature: Friends',
          },
          {
            path: 'product/friends/friends-harness/src/friendship.qnt',
            text: '// @spec-meta',
          },
          {
            path: 'product/friends/friends-harness/tests/friendship.qnt',
            text: 'module friendship {}',
          },
          {
            path: 'product/friends/friends-harness/tests/both.qnt',
            text: '// @spec-meta\n// @spec-interpretation',
          },
        ],
        domains
      )
    ).toEqual([
      "product/friends/friends-harness/tests/friend.feature: Gherkin product specifications live in a context's specs folder",
      'product/friends/friends-harness/src/friendship.qnt: Quint outside specs/ is allowed only as test machinery under tests/',
      'product/friends/friends-harness/tests/friendship.qnt: begin with exactly one of "// @spec-meta" or "// @spec-interpretation"',
      'product/friends/friends-harness/tests/both.qnt: begin with exactly one of "// @spec-meta" or "// @spec-interpretation"',
    ]);
  });

  test('requires every interpretation source to be a real spec domain', () => {
    expect(
      specLocationProblems(
        [
          {
            path: 'specs/system/missing.qnt',
            text: '// @spec-interpretation\nmodule missing {}',
          },
          {
            path: 'specs/system/foreign.qnt',
            text: '// @spec-interpretation\n// Sources: product/friends/specs, specs/missing\nmodule foreign {}',
          },
        ],
        domains,
        new Set(['system'])
      )
    ).toEqual([
      'specs/system/missing.qnt: a spec interpretation must declare "// Sources: specs/<domain>[, specs/<domain>...]"',
      'specs/system/foreign.qnt: interpretation source specs/missing/ does not exist',
    ]);
  });
});
