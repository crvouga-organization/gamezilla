# Server enforcement and local actions

## Follow-up on 2026-12-28

The seven decision suites now exercise all 21 product decision tables. The comparison runner recorded 3,804 agreements across 70 observers and no excluded inputs. These results include the 18 inputs in the original review below.

- For the subscription offer, the [access binding](../../../product/billing/billing-harness/tests/dmn/access.binding.ts) runs the query permission guard for `billingView`. The catalogue ships with the client. The six comparisons test server policy without implying that a remote plan-list endpoint exists.
- For offline deletion and export, the [privacy binding](../../../product/profile/profile-harness/tests/dmn/privacy-access.binding.ts) uses the [disconnected mutation client](../../../product/profile/account-privacy-harness/src/offline-request.ts). It requires an offline refusal and checks the outgoing queue for work that could be delivered on reconnect. The [server observer](../../../product/permissions/permissions-shared/src/server.ts) checks that the stored rows it monitors remain unchanged. These twelve comparisons cover non-delivery. Connected requests exercise the server authorization path.

The original evidence files below describe the earlier run. Release readiness also requires the system and live evidence listed in the [conformance manifest](../../../product/developer-tools/specs/conformance.yaml).

## Original review

On 2026-12-15, the requester confirmed that all server comparisons remained required. The [original missing inputs](server-gaps.tsv) and [original results by observer](comparison-results.tsv) record the 18 gaps before the follow-up. The [coverage gate](../../../product/developer-tools/release-gate-harness/conformance/required-evidence.ts) generates expected inputs, and the [evaluator](../../../product/developer-tools/release-gate-harness/conformance/evaluate.ts) checks cases and fields.

### Space actions with a server decision

All three previously omitted capabilities now exercise a production server decision in a controlled fixture. Each has nine generated inputs covering account and space roles. The fixtures establish role admission. Delivery of subsequent gameplay, physical devices and a deployed service remain separate observations.

|Action|Observation|Server inputs|
|---|---|---:|
|Run the space from this device|[Room grants and connection mode](../../../product/spaces/spaces-harness/src/space-room-operations.ts) distinguish authority from dependent or presence access.|9 of 9|
|Find an opponent for the space|[Opponent search](../../../product/play/game-matchmaking-shared/src/opponent-search.ts) runs the production role check with stored membership and the mutation permission snapshot.|9 of 9|
|Control a matched game for the space|The [matched control fixture](../../../product/friends/friends-harness/tests/dmn/matched-space-control.ts) holds a valid viewing device constant, varies the stored role and asks [the live match controller](../../../product/play/game-session-shared/src/simulation-match-control.ts) to accept it. It also checks the space consulted.|9 of 9|

The [space-role binding](../../../product/friends/friends-harness/tests/dmn/space-roles.binding.ts) compared all 108 inputs for each of the application, client and server observers. Local presentation of a control alone supplies no server proof.
