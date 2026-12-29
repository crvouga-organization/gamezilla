--------------------------- MODULE unsaved ---------------------------
EXTENDS Naturals, Sequences, FiniteSets, TLC

CONSTANTS
  Players, MaxMoves, MaxCrashes, MaxDrops, MaxWaiting,
  KeepsOwn, WaitsForAll, SavesOnLeave, OnlyWhileAllHere, MarksLog

VARIABLES
  saved, more, tail, missing, back, here,
  conn, synced, log, kept, pend,
  made, crashes, drops, told, late

vars == <<saved, more, tail, missing, back, here, conn, synced, log, kept, pend,
          made, crashes, drops, told, late>>

Range(s) == {s[i] : i \in DOMAIN s}
Names(s) == {s[i].n : i \in DOMAIN s}
NamesInOrder(s) == [i \in DOMAIN s |-> s[i].n]
Same(a, b) == a.n = b.n /\ a.life = b.life
IsPrefix(a, b) == Len(a) <= Len(b) /\ \A i \in DOMAIN a : Same(a[i], b[i])
Everybody(value) == [p \in Players |-> value]
Room == saved \o tail
MadeSoFar == Cardinality({<<p, i>> \in Players \X (1..MaxMoves) : i <= made[p]})
UnsavedOf(p) == SubSeq(log[p], kept[p] + 1, Len(log[p]))
OwnUnsaved(p) == NamesInOrder(SelectSeq(UnsavedOf(p), LAMBDA e : e.n[1] = p))

Init ==
  /\ saved = <<>>
  /\ more = FALSE
  /\ tail = <<>>
  /\ missing = FALSE
  /\ back = {}
  /\ here = Everybody(TRUE)
  /\ conn = Everybody(TRUE)
  /\ synced = Everybody(TRUE)
  /\ log = Everybody(<<>>)
  /\ kept = Everybody(0)
  /\ pend = Everybody(<<>>)
  /\ made = Everybody(0)
  /\ crashes = 0
  /\ drops = 0
  /\ told = {}
  /\ late = FALSE

Make(p) ==
  /\ MadeSoFar < MaxMoves
  /\ made' = [made EXCEPT ![p] = @ + 1]
  /\ pend' = [pend EXCEPT ![p] = Append(@, <<p, made[p] + 1>>)]
  /\ UNCHANGED <<saved, more, tail, missing, back, here, conn, synced, log, kept,
                 crashes, drops, told, late>>

NextOf(p) ==
  {i \in DOMAIN pend[p] :
     /\ pend[p][i] \notin Names(Room)
     /\ \A j \in 1..(i - 1) : pend[p][j] \in Names(Room)}

Decide(p) ==
  LET waits == ~OnlyWhileAllHere \/ \A q \in Players : here[q]
      Entry(name, upTo) == [n |-> name, life |-> crashes, upTo |-> upTo]
  IN
  /\ synced[p]
  /\ ~missing
  /\ \E i \in NextOf(p) :
       IF waits /\ more /\ Len(tail) < MaxWaiting
       THEN /\ tail' = Append(tail, Entry(pend[p][i], Len(saved)))
            /\ UNCHANGED <<saved, more>>
       ELSE /\ saved' = Append(Room, Entry(pend[p][i], Len(Room) + 1))
            /\ tail' = <<>>
            /\ more' = waits
  /\ UNCHANGED <<missing, back, here, conn, synced, log, kept, pend, made, crashes,
                 drops, told, late>>

Hear(p) ==
  LET e == Room[Len(log[p]) + 1] IN
  /\ synced[p]
  /\ Len(log[p]) < Len(Room)
  /\ log' = [log EXCEPT ![p] = Append(@, e)]
  /\ kept' = [kept EXCEPT ![p] = e.upTo]
  /\ pend' = [pend EXCEPT ![p] = SelectSeq(@, LAMBDA n : n # e.n)]
  /\ told' = told \cup {<<p, e.n>>}
  /\ UNCHANGED <<saved, more, tail, missing, back, here, conn, synced, made, crashes,
                 drops, late>>

Drop(p) ==
  /\ conn[p]
  /\ drops < MaxDrops
  /\ drops' = drops + 1
  /\ conn' = [conn EXCEPT ![p] = FALSE]
  /\ synced' = [synced EXCEPT ![p] = FALSE]
  /\ UNCHANGED <<saved, more, tail, missing, back, here, log, kept, pend, made,
                 crashes, told, late>>

Notice(p) ==
  /\ here[p]
  /\ ~conn[p]
  /\ here' = [here EXCEPT ![p] = FALSE]
  /\ IF SavesOnLeave /\ ~missing
     THEN saved' = Room /\ tail' = <<>> /\ more' = FALSE
     ELSE UNCHANGED <<saved, tail, more>>
  /\ UNCHANGED <<missing, back, conn, synced, log, kept, pend, made, crashes, drops,
                 told, late>>

Crash ==
  /\ crashes < MaxCrashes
  /\ crashes' = crashes + 1
  /\ tail' = <<>>
  /\ more' = (more /\ MarksLog)
  /\ missing' = (more /\ MarksLog)
  /\ back' = {}
  /\ here' = Everybody(FALSE)
  /\ conn' = Everybody(FALSE)
  /\ synced' = Everybody(FALSE)
  /\ UNCHANGED <<saved, log, kept, pend, made, drops, told, late>>

Connect(p) ==
  /\ ~conn[p]
  /\ conn' = [conn EXCEPT ![p] = TRUE]
  /\ here' = [here EXCEPT ![p] = TRUE]
  /\ UNCHANGED <<saved, more, tail, missing, back, synced, log, kept, pend, made,
                 crashes, drops, told, late>>

Sync(p) ==
  LET mine == log[p]
      restores == missing /\ Len(mine) > Len(Room) /\ IsPrefix(Room, mine)
      agrees == IsPrefix(mine, Room)
      arrived == back \cup {p}
      complete == missing /\ (~WaitsForAll \/ arrived = Players)
      again == IF KeepsOwn THEN OwnUnsaved(p) ELSE <<>>
  IN
  /\ conn[p]
  /\ ~synced[p]
  /\ synced' = [synced EXCEPT ![p] = TRUE]
  /\ saved' = IF restores
              THEN [i \in DOMAIN mine |-> [mine[i] EXCEPT !.upTo = Len(mine)]]
              ELSE saved
  /\ IF restores \/ agrees
     THEN UNCHANGED <<log, kept, pend>>
     ELSE /\ log' = [log EXCEPT ![p] = <<>>]
          /\ kept' = [kept EXCEPT ![p] = 0]
          /\ pend' = [pend EXCEPT ![p] = again \o @]
  /\ back' = IF missing THEN arrived ELSE back
  /\ missing' = (missing /\ ~complete)
  /\ more' = (more /\ ~complete)
  /\ UNCHANGED <<tail, here, conn, made, crashes, drops, told, late>>

GiveUp ==
  /\ missing
  /\ missing' = FALSE
  /\ more' = FALSE
  /\ late' = TRUE
  /\ UNCHANGED <<saved, tail, back, here, conn, synced, log, kept, pend, made,
                 crashes, drops, told>>

Next ==
  \/ \E p \in Players : \/ Make(p) \/ Decide(p) \/ Hear(p) \/ Drop(p)
                        \/ Notice(p) \/ Connect(p) \/ Sync(p)
  \/ Crash
  \/ GiveUp

Fairness ==
  /\ \A p \in Players : /\ WF_vars(Decide(p)) /\ WF_vars(Hear(p))
                        /\ WF_vars(Connect(p)) /\ WF_vars(Sync(p))
  /\ WF_vars(GiveUp)

SpecNoFair == Init /\ [][Next]_vars
Spec == SpecNoFair /\ Fairness

TypeOK ==
  /\ Len(tail) <= MaxWaiting
  /\ back \subseteq Players
  /\ \A p \in Players : synced[p] => conn[p] /\ here[p]
  /\ missing => more /\ tail = <<>>

NoMoveTwice == \A i, j \in DOMAIN Room : i # j => Room[i].n # Room[j].n

OneStory == \A p \in Players : synced[p] => IsPrefix(log[p], Room)

BelievedSavedIsSaved == \A p \in Players : kept[p] <= Len(saved)

WaitingMovesAreKeptByEverybody ==
  tail # <<>> => more /\ \A p \in Players : here[p]

ConfirmedMoveStaysWithItsPlayer ==
  \A t \in told :
    t[2][1] = t[1] =>
      t[2] \in Names(saved) \cup Range(pend[t[1]]) \cup Range(OwnUnsaved(t[1]))

NothingToldIsLostWhenAllReturnInTime ==
  (~late /\ ~missing /\ \A p \in Players : synced[p]) =>
    \A t \in told : t[2] \in Names(Room)

EventuallyEveryMoveIsPlayed ==
  <>[](\A p \in Players : pend[p] = <<>> /\ IsPrefix(log[p], Room) /\ IsPrefix(Room, log[p]))

=============================================================================
