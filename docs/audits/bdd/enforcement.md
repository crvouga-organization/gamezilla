# Enforcement design

Engineering proposals based on [findings](findings.md). The [source rubric](rubric.md) defines BDD. These controls defend the repository's specific promises. A tool can demonstrate a failed obligation without understanding why a person values the behavior.

## Statically enforceable

|Control|Deterministic rejection|Limit|
|---|---|---|
|Inventory closure|Walk the tree including hidden files. Compare tracked and physical files, hash bytes, require an explicit owner and role for each item. Parse all supported formats. Reject a root model with no declared consumption or validation route.|Ownership cannot establish business intent.|
|Discovery and expansion|Use Cucumber messages for features, rules, backgrounds, tags, examples and row locations. Compare expanded IDs to host manifests and slice union. Reject omitted or duplicated assignments, unexpanded parameters, duplicate result IDs, broken references and empty required outlines.|Do not reject an implicit initial state or standing assertion merely for its keyword shape.|
|Registration|Inspect each real entry point in isolation. Resolve every concrete phrase, argument type, table and world. Reject undefined, ambiguous or pending matches, zero variants, orphan definitions and host disagreement without a declared semantic mapping.|Runtime registration belongs in a deterministic discovery job. A string match cannot check that the right action happened.|
|Value use|Use the TypeScript compiler to trace parameters through tuple positions, aliases and closures. Reject provably unread captures and inert empty outcomes. Review opaque forwarding, default setup and derived values. Detect literal truth comparisons and flags that unconditionally replace observed failure.|Reading a value for a log does not show dependence. A negative monitor may start earlier.|
|Vocabulary and references|Resolve authority, imports, forms, stable rule IDs, links and fragment targets. Check longest phrases in scope. Report conflicting definitions, duplicated bodies, temporal adjectives and operational terms for review.|Do not ban shared words, technical contracts, interface behavior or multi-action journeys indiscriminately.|
|Generated expectations|Compute decision inputs, fired rule IDs, required comparison fields, expected host variants, time units, alert and target IDs from the requirements. Reject empty mandatory scopes, inconsistent units and unapproved omissions from a declared matrix.|The meaning of a qualifying population and exceptions needs agreement.|
|Process evidence|Check that a decision, rationale or caller contract, agreed example and testing challenge are linked for changed behavior. Compare revisions and preserve history of requirement changes.|A timestamp or commit prefix cannot prove consensus or development order by itself.|

## Enforceable during test execution

1. Generate the expected set independently of the emitting runner. Use a canonical tuple of source ID and digest, declaration, row, variant, layer, host class, observation and configuration revision. Retain readable names and source lines for diagnosis. Never reduce by display name or file alone.
2. Record start, preparation, event, observed effects, completion and teardown. Preserve the first error, relevant redacted observations and the source location of the failed clause. Distinguish a host limitation from a completed assertion. For every scheduled replacement, require the same semantic obligation and a suitable observing host.
3. Reject missing, stale, malformed, conflicting or duplicate results, unexecuted variants, empty required populations and dropped outputs. Verify the expected result set for each summary line. Reconcile every capability, direction, indicator, budget and required alert. A successful registration only proves registration.
4. Replay the [argument changes](evidence/unread-values.tsv) with valid alternatives and instrument the operation or observation. Verify the material difference or specific refusal. Deliberately supply the wrong person with the right count, wrong message with the right status, empty category with the right key, wrong recipient and stale view. Require failure at the intended check. Preserve all original cases.
5. For time windows, validate population, cadence, complete dimensions, opportunity count, data quality and time basis before computing the target. Test no observations, sparse data, partial windows, duplicate runs, exact boundaries, delayed events and a healthy control. Keep paging policy independent.
6. Require model event applicability, expected region changes or explicit refusal, intermediate observations, parallel effects and end conditions. Run a production-facing driver separately from the reference model. Retain seeds, fault position, virtual time, accepted event history and the shortest failing replay. Verify monitors are armed, hit relevant states and disposed.
7. For repeated requests record the attempted inputs, whether they overlapped and each resulting transition. Keep separate counters for attempts and completed outcomes. Require the start and end of timed observations. Check the actual transition independently from the saved setting.
8. Test enforcement itself. Delete a required result, swap two IDs, alter one threshold, remove a server operation, drop an event, disable a host and feed malformed evidence in temporary fixtures. Each corresponding check must refuse certification for the right reason. Verify complete controls still pass.

A deterministic reduction can use the following logic. A missing observation violates the release evidence policy even when the behavioral truth remains unknown.

```text
if any observed violation or violated release evidence rule
    return FAIL
if any applicable requirement lacks evidence, agreement or review
    return UNVERIFIED
return PASS
```

Store behavioral verdict, execution result and release eligibility separately. A release requiring evidence cannot proceed with an unresolved item.

## Requiring semantic review

Use the complete changed rule with narrative, domain terms, one real example, alternatives, bindings, driver and observed result. Ask a reviewer to predict what would fail if the product made a plausible mistake. Review each BRIEF lens separately. Explain implicit context and whether the event is a standing observation. Distinguish mechanisms from actual user requirements such as hearing a warning, using a keyboard, waiting less than a specified time or seeing the correct side. Verify no meaningful result disappeared in a rewrite.

For lower-level contracts identify the caller, initial facts, operation, result and allowed state change. Check independence from the subject, convergence and side effects. Demand evidence that the failure diagnoses the stated rule. Inspect callback factories, lazy accessors, dynamic dispatch, shared defaults, hooks and temporal monitors that a syntax tree cannot fully resolve.

## Requiring stakeholder judgment

The decision owner settles intent, audience, meaningful terminology, conflicts, exclusions, real-world boundaries, acceptable omissions and the value of alternative outcomes. Development describes feasibility and observability. Testing offers a different example and a plausible counterexample. Record how disagreement was resolved, including rejected cases and open questions. AI may draft, implement and challenge a claim. A shared source of assumptions can make all three responses agree for the same wrong reason.

## Rollout and evidence retention

Run parsing, graph and manifest checks in the existing specification and conformance jobs. Bind and run affected hosts during change verification. Run full variant closure, service evidence and matrix reconciliation at the appropriate release stage. Use the existing worker and resource ceilings. Index by content plus dependency and runner versions, invalidate transitively, retain old evidence only for comparison and redact personal data. Report by source and obligation with direct links to examples and missing witnesses.

Start with a published failure ledger, preserve all known failures and promote proven checks to hard gates. Do not whitelist old failures to turn the aggregate green. Version the rubric and approved requirement separately from implementation. A passing linter never overrides an unresolved semantic or stakeholder decision.
