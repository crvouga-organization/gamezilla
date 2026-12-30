# Server enforcement and local actions

**Verdict — FAIL.** The requester confirmed on 2026-12-15 that server comparisons remain required. The [coverage gate](../../../product/developer-tools/release-gate-harness/conformance/required-evidence.ts) generates the expected inputs from each decision. The [evaluator](../../../product/developer-tools/release-gate-harness/conformance/evaluate.ts) checks the declared cases and output fields. No exemption applies to any of the following inputs. See [every missing input](server-gaps.tsv) and [results by observer](comparison-results.tsv).

## Local actions requiring owner review

|Action|Local evidence|Missing required comparisons|Review needed|
|---|---|---:|---|
|View subscription offer|The [access binding](../../../product/billing/billing-harness/tests/dmn/access.binding.ts) exercises the application decision and client gate for guests, accounts without subscriptions and subscribers with payments offered or unavailable. The app bundles its plan data.|6|Identify an authoritative service operation if one exists. The separate subscribe and portal operations cannot certify that a person may see the plans.|
|Request account deletion offline|The [privacy decision](../../../product/profile/specs/privacy-access.dmn) tests each account type with recent and older proof. A disconnected device cannot send the request. The [server binding](../../../product/profile/profile-harness/tests/dmn/privacy-access.binding.ts) exercises connected requests.|6|Review the device refusal and absence of a deferred request after reconnection. Keep the missing server evidence visible.|
|Request an export offline|The same account and proof combinations have a local decision. The server checks connected exports.|6|Review the device refusal and absence of an export on reconnection. A successful connected export cannot establish an offline refusal.|

These gaps concern the specified observation layer. They do not show that the app allowed a forbidden operation. Owner review must identify a meaningful server witness or settle the contract explicitly. No client result is counted twice.

## Space actions with a server decision

All three previously omitted capabilities now exercise a production server decision in a controlled fixture. Each has nine generated inputs covering account and space roles. The fixtures establish role admission. Delivery of subsequent gameplay, physical devices and a deployed service remain separate observations.

|Action|Observation|Server inputs|
|---|---|---:|
|Run the space from this device|[Room grants and connection mode](../../../product/spaces/spaces-harness/src/space-room-operations.ts) distinguish authority from dependent or presence access.|9 of 9|
|Find an opponent for the space|[Opponent search](../../../product/play/game-matchmaking-shared/src/opponent-search.ts) runs the production role check with stored membership and the mutation permission snapshot.|9 of 9|
|Control a matched game for the space|The [matched control fixture](../../../product/friends/friends-harness/tests/dmn/matched-space-control.ts) holds a valid viewing device constant, varies the stored role and asks [the live match controller](../../../product/play/game-session-shared/src/simulation-match-control.ts) to accept it. It also checks the space consulted.|9 of 9|

The [space-role binding](../../../product/friends/friends-harness/tests/dmn/space-roles.binding.ts) compared all 108 inputs for each of the application, client and server observers. Local presentation of a control alone supplies no server proof.
