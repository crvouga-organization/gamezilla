------------------------------ MODULE reconcile ------------------------------
EXTENDS Naturals, FiniteSets, TLC

CONSTANTS Owned, Foreign, Procs, InitDesired, Window,
          MaxUses, MaxResets, MaxCrashes, MaxStalls, MaxDeploys, MaxBuilds,
          HoldUsage, OwnedOnly, CoverNeedsKeeper, RefreshOnReset, DetectEpoch,
          IndexResetMovesEpoch, RecheckAtDrop, UseLease, Fence, BuildGuard, ClearFirst,
          Mutual, InheritWindow

Idx == Owned \cup Foreign
Rank == CHOOSE f \in [Owned -> 1..Cardinality(Owned)] : \A i, j \in Owned : f[i] = f[j] => i = j
Covers == {p \in Owned \X Owned : p[1] # p[2] /\ (Mutual \/ Rank[p[1]] < Rank[p[2]])}
Outranks(j, i) == <<j, i>> \in Covers /\ (<<i, j>> \notin Covers \/ Rank[j] < Rank[i])
NONE == "none"

VARIABLES present, valid, building, desired, deprecated, age, base, scans, used,
          epoch, baseEpoch, phase, todo, builds, want, inflight, lease,
          uses, resets, crashes, stalls, deploys, restarted, ev

vars == <<present, valid, building, desired, deprecated, age, base, scans, used,
          epoch, baseEpoch, phase, todo, builds, want, inflight, lease,
          uses, resets, crashes, stalls, deploys, restarted, ev>>

usageVars == <<age, base, used, baseEpoch>>
runVars == <<phase, todo, builds, want, inflight>>
budgetVars == <<uses, resets, crashes, stalls, deploys>>

Act(k, i, w) == [kind |-> k, idx |-> i, why |-> w]
NoEv == [kind |-> "none", idx |-> NONE, why |-> "none", quiet |-> TRUE, covered |-> TRUE,
         wanted |-> TRUE, building |-> FALSE, dup |-> FALSE, aged |-> TRUE, inherited |-> TRUE]

TypeOK ==
  /\ present \subseteq Idx /\ valid \subseteq present /\ building \subseteq present
  /\ valid \cap building = {}
  /\ desired \subseteq Owned /\ deprecated \subseteq Idx
  /\ age \in [Idx -> 0..Window] /\ base \in [Idx -> 0..MaxUses]
  /\ scans \in [Idx -> 0..MaxUses] /\ used \in [Idx -> BOOLEAN]
  /\ epoch \in 0..MaxResets /\ baseEpoch \in [Idx -> 0..MaxResets]
  /\ phase \in [Procs -> {"idle", "run"}] /\ builds \in [Procs -> 0..MaxBuilds]
  /\ want \in [Procs -> SUBSET Owned] /\ inflight \in [Procs -> Idx \cup {NONE}]
  /\ lease \in Procs \cup {NONE} /\ restarted \in [Procs -> SUBSET Owned]

Init ==
  /\ present = Foreign /\ valid = Foreign /\ building = {}
  /\ desired = InitDesired /\ deprecated = {}
  /\ age = [i \in Idx |-> 0] /\ base = [i \in Idx |-> 0]
  /\ scans = [i \in Idx |-> 0] /\ used = [i \in Idx |-> FALSE]
  /\ epoch = 0 /\ baseEpoch = [i \in Idx |-> 0]
  /\ phase = [p \in Procs |-> "idle"] /\ todo = [p \in Procs |-> {}]
  /\ builds = [p \in Procs |-> 0] /\ want = [p \in Procs |-> InitDesired]
  /\ inflight = [p \in Procs |-> NONE] /\ lease = NONE
  /\ uses = 0 /\ resets = 0 /\ crashes = 0 /\ stalls = 0 /\ deploys = 0
  /\ restarted = [p \in Procs |-> {}] /\ ev = NoEv

Keeper(j, w) == j \in Foreign \/ j \in w

KeeperCovers(i, w, pres, val) ==
  \E j \in Idx \ {i} : <<j, i>> \in Covers /\ j \in pres /\ j \in val /\ Keeper(j, w)

LeftoverCovers(j, i, w, pres, val) ==
  /\ j \in pres /\ j \in val /\ ~Keeper(j, w)
  /\ IF CoverNeedsKeeper THEN Outranks(j, i) ELSE <<j, i>> \in Covers

CoveredBy(i, w, pres, val) ==
  KeeperCovers(i, w, pres, val) \/ \E j \in Owned \ {i} : LeftoverCovers(j, i, w, pres, val)

Shadows(i, w, pres, val) ==
  \E j \in Idx \ {i} : <<i, j>> \in Covers /\ j \in pres /\ j \in val /\ Keeper(j, w)

Heirs(i, w, pres, val) ==
  IF KeeperCovers(i, w, pres, val) THEN {}
  ELSE {j \in Owned \ {i} : LeftoverCovers(j, i, w, pres, val) /\ ~CoveredBy(j, w, pres, val)}

Managed == IF OwnedOnly THEN Owned ELSE Idx

Changed(i) ==
  \/ DetectEpoch /\ epoch # baseEpoch[i]
  \/ IF RefreshOnReset THEN scans[i] # base[i] ELSE scans[i] > base[i]

QuietAt(i, bs, be) ==
  /\ ~HoldUsage \/ scans[i] = bs[i]
  /\ ~HoldUsage \/ ~DetectEpoch \/ epoch = be[i]

Refresh(i, w, pres, val) ==
  /\ HoldUsage /\ i \in deprecated /\ Changed(i)
  /\ ~CoveredBy(i, w, pres, val) /\ ~Shadows(i, w, pres, val)

Retired(i, w, pres, val, ag, bs, be) ==
  i \in deprecated /\ ag[i] = Window /\ (Shadows(i, w, pres, val) \/ QuietAt(i, bs, be))

Retiring(w) == (Managed \cap present) \ w

PlanActs(w, ag, bs, be) ==
  LET pres == present \cup w
      val == valid \cup w
      covered == {x \in Retiring(w) : CoveredBy(x, w, pres, val)}
      handing == {x \in covered : ~Retired(x, w, pres, val, ag, bs, be)}
      heirs == IF InheritWindow THEN UNION {Heirs(x, w, pres, val) : x \in handing} ELSE {}
      open == Retiring(w) \ covered
      starting == {x \in open : x \notin deprecated \/ x \in heirs}
      done == {x \in open \ starting : Retired(x, w, pres, val, ag, bs, be)}
  IN { Act("repair", i, "none") : i \in w \cap (present \ valid) }
     \cup { Act("create", i, "none") : i \in w \ present }
     \cup { Act("clear", i, "none") : i \in w \cap deprecated }
     \cup { Act("deprecate", i, "none") : i \in starting }
     \cup { Act("drop", i, "cover") : i \in covered }
     \cup { Act("drop", i, "retire") : i \in done }

Holds(p) == ~UseLease \/ lease = p

Plan(p) ==
  /\ phase[p] = "idle" /\ inflight[p] = NONE
  /\ ~UseLease \/ lease \in {NONE, p}
  /\ LET w == desired
         r == {i \in Idx : Refresh(i, w, present \cup w, valid \cup w)}
         ag == [i \in Idx |-> IF i \in r THEN 0 ELSE age[i]]
         bs == [i \in Idx |-> IF i \in r THEN scans[i] ELSE base[i]]
         be == [i \in Idx |-> IF i \in r THEN epoch ELSE baseEpoch[i]]
         acts == PlanActs(w, ag, bs, be)
     IN /\ age' = ag /\ base' = bs /\ baseEpoch' = be
        /\ used' = [i \in Idx |-> IF i \in r THEN FALSE ELSE used[i]]
        /\ todo' = [todo EXCEPT ![p] = acts]
        /\ phase' = [phase EXCEPT ![p] = IF acts = {} THEN "idle" ELSE "run"]
        /\ want' = [want EXCEPT ![p] = w]
        /\ lease' = IF ~UseLease THEN lease ELSE IF acts = {} THEN NONE ELSE p
  /\ builds' = [builds EXCEPT ![p] = 0] /\ restarted' = [restarted EXCEPT ![p] = {}] /\ ev' = NoEv
  /\ UNCHANGED <<present, valid, building, desired, deprecated, scans, epoch, inflight, budgetVars>>

Finish(p) ==
  /\ phase[p] = "run" /\ todo[p] = {} /\ inflight[p] = NONE
  /\ phase' = [phase EXCEPT ![p] = "idle"]
  /\ lease' = IF UseLease /\ lease = p THEN NONE ELSE lease
  /\ restarted' = [restarted EXCEPT ![p] = {}] /\ ev' = NoEv
  /\ UNCHANGED <<present, valid, building, desired, deprecated, scans, epoch,
                 todo, builds, want, inflight, usageVars, budgetVars>>

Take(p, a) == todo' = [todo EXCEPT ![p] = todo[p] \ {a}]

Record(p, a, bld, dup) ==
  ev' = [NoEv EXCEPT !.kind = a.kind, !.idx = a.idx, !.why = a.why,
                     !.wanted = a.idx \in want[p], !.building = bld, !.dup = dup]

StartBuild(p, a) ==
  /\ a.kind \in {"create", "repair"}
  /\ ~ClearFirst \/ \A x \in todo[p] : x.kind # "clear"
  /\ Take(p, a)
  /\ IF builds[p] >= MaxBuilds \/ (BuildGuard /\ a.idx \in building)
       THEN /\ ev' = NoEv
            /\ UNCHANGED <<present, valid, building, builds, inflight, scans>>
       ELSE /\ present' = present \cup {a.idx} /\ valid' = valid \ {a.idx}
            /\ building' = building \cup {a.idx}
            /\ scans' = [scans EXCEPT ![a.idx] = 0]
            /\ builds' = [builds EXCEPT ![p] = builds[p] + 1]
            /\ inflight' = [inflight EXCEPT ![p] = a.idx]
            /\ Record(p, a, a.idx \in building,
                      a.kind = "create" /\ a.idx \in present)
  /\ UNCHANGED <<desired, deprecated, epoch, phase, want, lease, restarted, usageVars, budgetVars>>

Ended(i, w) == Retired(i, w, present, valid, age, base, baseEpoch)

HandedOver(p, i) ==
  LET heirs == Heirs(i, want[p], present, valid)
  IN heirs = {} \/ Ended(i, want[p]) \/ heirs \cap restarted[p] # {}

DropSafe(p, a) ==
  /\ a.idx \in present
  /\ IF CoveredBy(a.idx, want[p], present, valid)
       THEN ~InheritWindow \/ HandedOver(p, a.idx)
       ELSE Ended(a.idx, want[p])

DropReason(i, w) ==
  IF CoveredBy(i, w, present, valid) THEN "cover"
  ELSE IF Shadows(i, w, present, valid) THEN "shadow" ELSE "retire"

RecordDrop(p, a) ==
  LET i == a.idx
      w == want[p]
      why == IF RecheckAtDrop THEN DropReason(i, w) ELSE a.why
  IN ev' = [NoEv EXCEPT !.kind = "drop", !.idx = i, !.why = why, !.wanted = i \in w,
                        !.quiet = ~used[i], !.aged = i \in deprecated /\ age[i] = Window,
                        !.covered = CoveredBy(i, w, present \ {i}, valid \ {i}),
                        !.inherited = HandedOver(p, i)]

Cancel(p, a) ==
  /\ ev' = NoEv
  /\ IF Refresh(a.idx, want[p], present, valid)
       THEN /\ age' = [age EXCEPT ![a.idx] = 0]
            /\ base' = [base EXCEPT ![a.idx] = scans[a.idx]]
            /\ baseEpoch' = [baseEpoch EXCEPT ![a.idx] = epoch]
            /\ used' = [used EXCEPT ![a.idx] = FALSE]
       ELSE UNCHANGED usageVars
  /\ UNCHANGED <<present, valid, building, deprecated, scans, inflight>>

Drop(p, a) ==
  /\ a.kind = "drop"
  /\ \A x \in todo[p] : x.kind # "deprecate"
  /\ Take(p, a)
  /\ IF RecheckAtDrop /\ ~DropSafe(p, a)
       THEN Cancel(p, a)
       ELSE /\ present' = present \ {a.idx} /\ valid' = valid \ {a.idx}
            /\ building' = building \ {a.idx}
            /\ deprecated' = deprecated \ {a.idx}
            /\ inflight' = [q \in Procs |-> IF inflight[q] = a.idx THEN NONE ELSE inflight[q]]
            /\ age' = [age EXCEPT ![a.idx] = 0] /\ used' = [used EXCEPT ![a.idx] = FALSE]
            /\ scans' = [scans EXCEPT ![a.idx] = 0] /\ base' = [base EXCEPT ![a.idx] = 0]
            /\ UNCHANGED baseEpoch
            /\ RecordDrop(p, a)
  /\ UNCHANGED <<desired, epoch, phase, builds, want, lease, restarted, budgetVars>>

Meta(p, a) ==
  /\ a.kind \in {"clear", "deprecate"}
  /\ Take(p, a)
  /\ IF a.kind = "clear"
       THEN deprecated' = deprecated \ {a.idx}
       ELSE deprecated' = deprecated \cup {a.idx}
  /\ age' = [age EXCEPT ![a.idx] = 0] /\ base' = [base EXCEPT ![a.idx] = scans[a.idx]]
  /\ used' = [used EXCEPT ![a.idx] = FALSE]
  /\ baseEpoch' = [baseEpoch EXCEPT ![a.idx] = epoch]
  /\ restarted' = IF a.kind = "deprecate"
                    THEN [restarted EXCEPT ![p] = restarted[p] \cup {a.idx}] ELSE restarted
  /\ Record(p, a, FALSE, FALSE)
  /\ UNCHANGED <<present, valid, building, desired, scans, epoch, phase, builds, want,
                 inflight, lease, budgetVars>>

Exec(p) ==
  /\ phase[p] = "run" /\ inflight[p] = NONE
  /\ ~Fence \/ Holds(p)
  /\ \E a \in todo[p] : StartBuild(p, a) \/ Drop(p, a) \/ Meta(p, a)

BuildDone(i) ==
  /\ i \in building
  /\ valid' = valid \cup {i} /\ building' = building \ {i}
  /\ inflight' = [q \in Procs |-> IF inflight[q] = i THEN NONE ELSE inflight[q]]
  /\ ev' = NoEv
  /\ UNCHANGED <<restarted, present, desired, deprecated, scans, epoch, phase, todo, builds, want,
                 lease, usageVars, budgetVars>>

OrphanFails(i) ==
  /\ i \in building /\ \A q \in Procs : inflight[q] # i
  /\ building' = building \ {i} /\ ev' = NoEv
  /\ UNCHANGED <<restarted, present, valid, desired, deprecated, scans, epoch, runVars, lease,
                 usageVars, budgetVars>>

Crash(p) ==
  /\ phase[p] = "run" /\ crashes < MaxCrashes
  /\ crashes' = crashes + 1
  /\ phase' = [phase EXCEPT ![p] = "idle"] /\ todo' = [todo EXCEPT ![p] = {}]
  /\ inflight' = [inflight EXCEPT ![p] = NONE] /\ restarted' = [restarted EXCEPT ![p] = {}] /\ ev' = NoEv
  /\ UNCHANGED <<present, valid, building, desired, deprecated, scans, epoch, builds, want,
                 lease, usageVars, uses, resets, stalls, deploys>>

LeaseExpires ==
  /\ UseLease /\ lease # NONE
  /\ IF phase[lease] = "idle" THEN UNCHANGED stalls ELSE stalls < MaxStalls /\ stalls' = stalls + 1
  /\ lease' = NONE /\ ev' = NoEv
  /\ UNCHANGED <<restarted, present, valid, building, desired, deprecated, scans, epoch, runVars,
                 usageVars, uses, resets, crashes, deploys>>

Fenced(p) ==
  /\ Fence /\ phase[p] = "run" /\ inflight[p] = NONE /\ ~Holds(p)
  /\ phase' = [phase EXCEPT ![p] = "idle"] /\ todo' = [todo EXCEPT ![p] = {}]
  /\ restarted' = [restarted EXCEPT ![p] = {}] /\ ev' = NoEv
  /\ UNCHANGED <<present, valid, building, desired, deprecated, scans, epoch, builds, want,
                 inflight, lease, usageVars, budgetVars>>

Use(i) ==
  /\ i \in valid /\ uses < MaxUses
  /\ scans' = [scans EXCEPT ![i] = scans[i] + 1]
  /\ used' = [used EXCEPT ![i] = TRUE]
  /\ uses' = uses + 1 /\ ev' = NoEv
  /\ UNCHANGED <<restarted, present, valid, building, desired, deprecated, age, base, baseEpoch, epoch,
                 runVars, lease, resets, crashes, stalls, deploys>>

ResetIndex(i) ==
  /\ resets < MaxResets
  /\ scans' = [scans EXCEPT ![i] = 0] /\ resets' = resets + 1 /\ ev' = NoEv
  /\ epoch' = IF IndexResetMovesEpoch THEN epoch + 1 ELSE epoch
  /\ UNCHANGED <<restarted, present, valid, building, desired, deprecated, runVars, lease, usageVars,
                 uses, crashes, stalls, deploys>>

Tick ==
  /\ age' = [i \in Idx |-> IF i \in deprecated /\ age[i] < Window THEN age[i] + 1 ELSE age[i]]
  /\ age' # age /\ ev' = NoEv
  /\ UNCHANGED <<restarted, present, valid, building, desired, deprecated, base, scans, used, epoch,
                 baseEpoch, runVars, lease, budgetVars>>

Deploy ==
  /\ deploys < MaxDeploys
  /\ \E d \in SUBSET Owned : desired' = d /\ d # desired
  /\ deploys' = deploys + 1 /\ ev' = NoEv
  /\ UNCHANGED <<restarted, present, valid, building, deprecated, scans, epoch, runVars, lease,
                 usageVars, uses, resets, crashes, stalls>>

Reconcile(p) == Plan(p) \/ Exec(p) \/ Finish(p) \/ Fenced(p)

Next ==
  \/ \E p \in Procs : Reconcile(p) \/ Crash(p)
  \/ \E i \in Idx : BuildDone(i) \/ OrphanFails(i) \/ Use(i) \/ ResetIndex(i)
  \/ LeaseExpires \/ Tick \/ Deploy

Spec == Init /\ [][Next]_vars

ProcSymmetry == Permutations(Procs)

FairSpec ==
  /\ Spec
  /\ \A p \in Procs : WF_vars(Reconcile(p))
  /\ \A i \in Idx : WF_vars(BuildDone(i))
  /\ WF_vars(LeaseExpires) /\ WF_vars(Tick)

ForeignUntouched == Foreign \subseteq valid

RetireOnlyWhenQuiet == (ev.kind = "drop" /\ ev.why = "retire") => ev.quiet

CoverDropKeepsCoverer == (ev.kind = "drop" /\ ev.why = "cover") => ev.covered

ShadowOnlyAfterWindow == (ev.kind = "drop" /\ ev.why = "shadow") => ev.aged

WindowInherited == (ev.kind = "drop" /\ ev.why = "cover") => ev.inherited

WantedNeverDropped == ev.kind = "drop" => ~ev.wanted

OnlyWantedBuilt == ev.kind \in {"create", "repair"} => ev.wanted

RepairNeverInterruptsBuild == ev.kind = "repair" => ~ev.building

NoDuplicateBuild == ev.kind = "create" => ~ev.dup

BuildsBounded == \A p \in Procs : builds[p] <= MaxBuilds

Converges ==
  <>[](present \cap Owned = desired /\ desired \subseteq valid /\ deprecated = {})

=============================================================================
