namespace sessionproofs

structure Session where
  id : Nat
  moves : List Nat
  rest : Nat
deriving DecidableEq, Repr

structure Sessions where
  current : Option Session
  history : List Session
deriving DecidableEq, Repr

structure Progress where
  game : Session
  base : Nat
  moves : List Nat
deriving DecidableEq, Repr

inductive Event where
  | changed : Sessions → Event
  | progressed : Progress → Event
deriving DecidableEq, Repr

def lastKept (b a : List Nat) : Bool :=
  b.length = 0 || b.getLast? == a[b.length - 1]?

def appended (prev next : Sessions) : Option (List Nat) :=
  match prev.current, next.current with
  | some b, some a =>
    if b.id = a.id && prev.history.length = next.history.length
        && b.moves.length < a.moves.length && lastKept b.moves a.moves
    then some (a.moves.drop b.moves.length)
    else none
  | _, _ => none

def compact (prev next : Sessions) : Event :=
  match appended prev next, prev.current, next.current with
  | some xs, some b, some a => .progressed ⟨{ a with moves := [] }, b.moves.length, xs⟩
  | _, _, _ => .changed next

def apply (s : Sessions) : Event → Sessions
  | .changed n => n
  | .progressed p =>
    match s.current with
    | some b =>
      if b.id = p.game.id && b.moves.length = p.base
      then { s with current := some { p.game with moves := b.moves ++ p.moves } }
      else s
    | none => s

def preservesHistory (prev next : Sessions) : Bool :=
  let fresh := match next.current with
    | none => true
    | some a => !prev.history.any (fun h => h.id == a.id)
  fresh && match prev.current with
    | none => next.history.take prev.history.length == prev.history
    | some b =>
      if next.current.map Session.id == some b.id then next.history == prev.history
      else next.history == prev.history ++ [b]

def replay (prev : Sessions) (event : Event) : Sessions :=
  let next := apply prev event
  if preservesHistory prev next then next else prev

def AppendOnly (prev next : Sessions) : Prop :=
  ∀ b a, prev.current = some b → next.current = some a → b.id = a.id →
    (∃ t, a.moves = b.moves ++ t) ∧
    (prev.history.length = next.history.length → prev.history = next.history)

def compactRun : Sessions → List Sessions → List Event
  | _, [] => []
  | s, n :: ns => compact s n :: compactRun n ns

def lastOr : Sessions → List Sessions → Sessions
  | s, [] => s
  | _, n :: ns => lastOr n ns

inductive Run : Sessions → List Sessions → Prop where
  | nil (s : Sessions) : Run s []
  | cons (s n : Sessions) (ns : List Sessions) : AppendOnly s n → Run n ns → Run s (n :: ns)

end sessionproofs
