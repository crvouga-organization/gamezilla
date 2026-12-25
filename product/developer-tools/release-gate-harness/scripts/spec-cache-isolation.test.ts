import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  partOf,
  type SpecUnit,
  specUnits,
} from '@product/test-world-harness/spec-parts';
import fc from 'fast-check';

function identitiesOf(items: readonly SpecUnit[]): string[] {
  return items.map((unit) => `${unit.path}:${unit.slice?.index ?? 0}`);
}

test('feature edits retain every unit and never move unrelated specs or model batches', () => {
  assertProperty(
    'ci-stable-spec-ownership',
    fc.property(
      fc.array(fc.integer({ min: 1, max: 100 }), {
        minLength: 1,
        maxLength: 15,
      }),
      fc.integer({ min: 1, max: 64 }),
      (weights, count) => {
        const features = weights.map((weight, index) => ({
          path: `specs/example/feature-${index}.feature`,
          weight,
        }));
        const models = specUnits('specs/example/model.qnt', '', count);
        const units = [...models, ...features];
        const edited = units.map((unit) =>
          unit.path === present(features[0], 'features[0]').path
            ? { ...unit, weight: unit.weight * 100 }
            : unit
        );
        const assignments = Array.from({ length: count }, (_, index) => {
          const part = { index, count };
          const before = partOf(units, part);
          const after = partOf(edited, part);
          expect(identitiesOf(after)).toEqual(identitiesOf(before));
          return identitiesOf(after);
        });
        expect(assignments.flat()).toHaveLength(units.length);
        expect(new Set(assignments.flat()).size).toBe(units.length);
      }
    )
  );
});
