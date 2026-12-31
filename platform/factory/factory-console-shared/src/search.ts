export function matches(
  query: string,
  ...fields: readonly (string | number | undefined)[]
): boolean {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return true;
  return fields.some(
    (field) =>
      field !== undefined && String(field).toLowerCase().includes(wanted)
  );
}
