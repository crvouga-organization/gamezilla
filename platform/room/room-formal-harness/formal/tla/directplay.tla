--------------------------- MODULE directplay ---------------------------
EXTENDS Naturals, Sequences, FiniteSets, TLC

CONSTANTS
  Peers, MaxMoves, MaxFaults,
  EnforceOneWay, EnforceRatedServerOnly,
  EnforceRelayForStrangers, EnforceHandoffOnEquivocation

VARIABLES
  stakes, vis, clock, rel, relayOnly, enabled,
  phase, prevPhase, maxRank,
  directLog, serverLog, peerLog, synced,
  nextMove, faults, hostCandidateExposed

vars == <<stakes, vis, clock, rel, relayOnly, enabled,
          phase, prevPhase, maxRank,
          directLog, serverLog, peerLog, synced,
          nextMove, faults, hostCandidateExposed>>

Phases == {"direct", "relayed", "server", "settled"}

PhaseRank(ph) ==
  CASE ph = "direct"  -> 0
    [] ph = "relayed" -> 1
    [] ph = "server"  -> 2
    [] OTHER          -> 3

MustStayServer(st, vi, cl, en) ==
  st = "rated" \/ vi = "hidden" \/ cl = "timed" \/ ~en

MustRelay(rl, ro) ==
  rl = "stranger" \/ ro

ResolvedStartPhase(st, vi, cl, rl, ro, en) ==
  IF EnforceRatedServerOnly /\ MustStayServer(st, vi, cl, en)
  THEN "server"
  ELSE IF EnforceRelayForStrangers /\ MustRelay(rl, ro)
       THEN "relayed"
       ELSE "direct"

IsPrefix(a, b) ==
  Len(a) <= Len(b) /\ \A i \in 1..Len(a) : a[i] = b[i]

AgreeOnShared(a, b) ==
  \A i \in 1..Len(a) : i <= Len(b) => a[i] = b[i]

Init ==
  /\ stakes \in {"rated", "casual"}
  /\ vis \in {"open", "hidden"}
  /\ clock \in {"untimed", "timed"}
  /\ rel \in {"friends", "stranger"}
  /\ relayOnly \in {FALSE, TRUE}
  /\ enabled \in {FALSE, TRUE}
  /\ LET start == ResolvedStartPhase(stakes, vis, clock, rel, relayOnly, enabled)
     IN /\ phase = start
        /\ prevPhase = start
        /\ maxRank = PhaseRank(start)
        /\ hostCandidateExposed = (start = "direct")
  /\ directLog = <<>>
  /\ serverLog = <<>>
  /\ peerLog = [p \in Peers |-> <<>>]
  /\ synced = [p \in Peers |-> TRUE]
  /\ nextMove = 1
  /\ faults = 0

DirectMove(p) ==
  /\ phase \in {"direct", "relayed"}
  /\ nextMove <= MaxMoves
  /\ \A q \in Peers : synced[q] /\ peerLog[q] = directLog
  /\ LET m == <<p, nextMove, "honest">>
     IN /\ directLog' = Append(directLog, m)
        /\ peerLog' = [q \in Peers |-> Append(peerLog[q], m)]
  /\ nextMove' = nextMove + 1
  /\ prevPhase' = phase
  /\ UNCHANGED <<stakes, vis, clock, rel, relayOnly, enabled,
                 phase, maxRank, serverLog, synced, faults, hostCandidateExposed>>

FallbackToRelayed ==
  /\ phase = "direct"
  /\ faults < MaxFaults
  /\ faults' = faults + 1
  /\ prevPhase' = phase
  /\ phase' = "relayed"
  /\ maxRank' = IF PhaseRank("relayed") > maxRank THEN PhaseRank("relayed") ELSE maxRank
  /\ UNCHANGED <<stakes, vis, clock, rel, relayOnly, enabled,
                 directLog, serverLog, peerLog, synced, nextMove, hostCandidateExposed>>

HandoffToServer ==
  /\ phase \in {"direct", "relayed"}
  /\ faults < MaxFaults
  /\ faults' = faults + 1
  /\ prevPhase' = phase
  /\ phase' = "server"
  /\ maxRank' = IF PhaseRank("server") > maxRank THEN PhaseRank("server") ELSE maxRank
  /\ serverLog' = directLog
  /\ synced' = [p \in Peers |-> FALSE]
  /\ UNCHANGED <<stakes, vis, clock, rel, relayOnly, enabled,
                 directLog, peerLog, nextMove, hostCandidateExposed>>

HostileEquivocate(p) ==
  /\ phase \in {"direct", "relayed"}
  /\ Len(directLog) > 0
  /\ faults < MaxFaults
  /\ faults' = faults + 1
  /\ IF EnforceHandoffOnEquivocation
     THEN /\ prevPhase' = phase
          /\ phase' = "server"
          /\ maxRank' = IF PhaseRank("server") > maxRank THEN PhaseRank("server") ELSE maxRank
          /\ serverLog' = directLog
          /\ synced' = [q \in Peers |-> FALSE]
          /\ UNCHANGED peerLog
     ELSE /\ peerLog' = [peerLog EXCEPT ![p] = [i \in 1..Len(directLog) |->
                           IF i = Len(directLog)
                           THEN <<p, i, "fork">>
                           ELSE directLog[i]]]
          /\ prevPhase' = phase
          /\ UNCHANGED <<phase, maxRank, serverLog, synced>>
  /\ UNCHANGED <<stakes, vis, clock, rel, relayOnly, enabled,
                 directLog, nextMove, hostCandidateExposed>>

AttemptDowngrade(target) ==
  /\ target \in {"direct", "relayed"}
  /\ PhaseRank(target) < PhaseRank(phase)
  /\ IF EnforceOneWay
     THEN /\ prevPhase' = phase
          /\ UNCHANGED <<phase, maxRank, hostCandidateExposed>>
     ELSE /\ prevPhase' = phase
          /\ phase' = target
          /\ hostCandidateExposed' = (hostCandidateExposed \/ target = "direct")
          /\ UNCHANGED maxRank
  /\ UNCHANGED <<stakes, vis, clock, rel, relayOnly, enabled,
                 directLog, serverLog, peerLog, synced, nextMove, faults>>

ServerMove(p) ==
  /\ phase = "server"
  /\ nextMove <= MaxMoves
  /\ serverLog' = Append(serverLog, <<p, nextMove, "server">>)
  /\ nextMove' = nextMove + 1
  /\ prevPhase' = phase
  /\ UNCHANGED <<stakes, vis, clock, rel, relayOnly, enabled,
                 phase, maxRank, directLog, peerLog, synced, faults, hostCandidateExposed>>

PeerSyncFromServer(p) ==
  /\ phase \in {"server", "settled"}
  /\ (~synced[p] \/ peerLog[p] # serverLog)
  /\ peerLog' = [peerLog EXCEPT ![p] = serverLog]
  /\ synced' = [synced EXCEPT ![p] = TRUE]
  /\ prevPhase' = phase
  /\ UNCHANGED <<stakes, vis, clock, rel, relayOnly, enabled,
                 phase, maxRank, directLog, serverLog, nextMove, faults, hostCandidateExposed>>

Settle ==
  /\ phase = "server"
  /\ \A p \in Peers : synced[p] /\ peerLog[p] = serverLog
  /\ prevPhase' = phase
  /\ phase' = "settled"
  /\ maxRank' = PhaseRank("settled")
  /\ UNCHANGED <<stakes, vis, clock, rel, relayOnly, enabled,
                 directLog, serverLog, peerLog, synced, nextMove, faults, hostCandidateExposed>>

Next ==
  \/ \E p \in Peers : \/ DirectMove(p)
                      \/ HostileEquivocate(p)
                      \/ ServerMove(p)
                      \/ PeerSyncFromServer(p)
  \/ FallbackToRelayed
  \/ HandoffToServer
  \/ \E target \in {"direct", "relayed"} : AttemptDowngrade(target)
  \/ Settle

Fairness ==
  /\ \A p \in Peers : WF_vars(PeerSyncFromServer(p))
  /\ WF_vars(HandoffToServer)
  /\ WF_vars(Settle)

SpecNoFair == Init /\ [][Next]_vars
Spec == SpecNoFair /\ Fairness

TypeOK ==
  /\ phase \in Phases
  /\ prevPhase \in Phases
  /\ maxRank \in 0..3
  /\ faults \in 0..MaxFaults
  /\ nextMove \in 1..(MaxMoves + 1)

OneWayHandoffMonotone ==
  /\ PhaseRank(phase) >= maxRank
  /\ PhaseRank(phase) >= PhaseRank(prevPhase)

RatedNeverDirect ==
  MustStayServer(stakes, vis, clock, enabled) => phase \in {"server", "settled"}

StrangerNeverDirect ==
  MustRelay(rel, relayOnly) => (phase # "direct" /\ ~hostCandidateExposed)

NoSplitBrainAcrossHandoff ==
  /\ \A p, q \in Peers :
       (synced[p] /\ synced[q]) => AgreeOnShared(peerLog[p], peerLog[q])
  /\ (phase \in {"server", "settled"}) =>
       \A p \in Peers : synced[p] => IsPrefix(peerLog[p], serverLog)
  /\ (phase \in {"server", "settled"}) =>
       IsPrefix(directLog, serverLog)

EventuallyConvergesOnServer ==
  [](phase = "server" => <>(\A p \in Peers : synced[p] /\ peerLog[p] = serverLog))

=============================================================================
