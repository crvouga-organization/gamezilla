namespace roomproofs

inductive Stakes where
  | casual
  | rated
  deriving DecidableEq

inductive Visibility where
  | openInfo
  | hiddenInfo
  deriving DecidableEq

inductive ClockPolicy where
  | untimed
  | daily
  | timed
  deriving DecidableEq

inductive Relationship where
  | verifiedUnblockedFriends
  | stranger
  deriving DecidableEq

inductive DurabilityMode where
  | serverFull
  | serverGrouped
  | serverEndOnly
  deriving DecidableEq

inductive TransportMode where
  | server
  | direct
  | relayed
  | nearbyOffline
  deriving DecidableEq

inductive IcePolicy where
  | none
  | all
  | relay
  deriving DecidableEq

inductive DirectPlayPhase where
  | direct
  | relayed
  | server
  | settled
  deriving DecidableEq

structure ModeConfig where
  stakes : Stakes
  visibility : Visibility
  clock : ClockPolicy
  durability : DurabilityMode
  transport : TransportMode
  relationship : Relationship
  relayOnly : Bool
  directPlayEnabled : Bool

structure EffectiveMode where
  stakes : Stakes
  visibility : Visibility
  clock : ClockPolicy
  durability : DurabilityMode
  transport : TransportMode
  icePolicy : IcePolicy
  directPlayAllowed : Bool

def resolveDurability (cfg : ModeConfig) : DurabilityMode :=
  match cfg.visibility with
  | Visibility.hiddenInfo => DurabilityMode.serverFull
  | Visibility.openInfo =>
    match cfg.durability, cfg.stakes with
    | DurabilityMode.serverFull, _ => DurabilityMode.serverFull
    | DurabilityMode.serverEndOnly, Stakes.casual => DurabilityMode.serverEndOnly
    | _, _ => DurabilityMode.serverGrouped

def resolveTransportPair (cfg : ModeConfig) : TransportMode × IcePolicy :=
  match cfg.stakes, cfg.visibility, cfg.clock with
  | Stakes.casual, Visibility.openInfo, ClockPolicy.untimed =>
    match cfg.transport with
    | TransportMode.nearbyOffline => (TransportMode.nearbyOffline, IcePolicy.none)
    | TransportMode.server => (TransportMode.server, IcePolicy.none)
    | TransportMode.relayed =>
      if cfg.directPlayEnabled then (TransportMode.relayed, IcePolicy.relay)
      else (TransportMode.server, IcePolicy.none)
    | TransportMode.direct =>
      if !cfg.directPlayEnabled then (TransportMode.server, IcePolicy.none)
      else if cfg.relationship = Relationship.verifiedUnblockedFriends && !cfg.relayOnly then
        (TransportMode.direct, IcePolicy.all)
      else (TransportMode.relayed, IcePolicy.relay)
  | Stakes.casual, Visibility.openInfo, ClockPolicy.daily =>
    match cfg.transport with
    | TransportMode.nearbyOffline => (TransportMode.nearbyOffline, IcePolicy.none)
    | TransportMode.server => (TransportMode.server, IcePolicy.none)
    | TransportMode.relayed =>
      if cfg.directPlayEnabled then (TransportMode.relayed, IcePolicy.relay)
      else (TransportMode.server, IcePolicy.none)
    | TransportMode.direct =>
      if !cfg.directPlayEnabled then (TransportMode.server, IcePolicy.none)
      else if cfg.relationship = Relationship.verifiedUnblockedFriends && !cfg.relayOnly then
        (TransportMode.direct, IcePolicy.all)
      else (TransportMode.relayed, IcePolicy.relay)
  | _, _, _ => (TransportMode.server, IcePolicy.none)

def resolveMode (cfg : ModeConfig) : EffectiveMode :=
  let pair := resolveTransportPair cfg
  { stakes := cfg.stakes
    visibility := cfg.visibility
    clock := cfg.clock
    durability := resolveDurability cfg
    transport := pair.1
    icePolicy := pair.2
    directPlayAllowed :=
      decide (pair.1 = TransportMode.direct ∨ pair.1 = TransportMode.relayed) }

def phaseRank : DirectPlayPhase → Nat
  | DirectPlayPhase.direct => 0
  | DirectPlayPhase.relayed => 1
  | DirectPlayPhase.server => 2
  | DirectPlayPhase.settled => 3

def stepPhase (cur target : DirectPlayPhase) : DirectPlayPhase :=
  if phaseRank target > phaseRank cur then target else cur

def runPhases (start : DirectPlayPhase) (qs : List DirectPlayPhase) : DirectPlayPhase :=
  qs.foldl stepPhase start

def uncheckedStepPhase (_cur target : DirectPlayPhase) : DirectPlayPhase := target

def uncheckedResolveTransport (cfg : ModeConfig) : TransportMode := cfg.transport

theorem direct_play_rated_never_direct (cfg : ModeConfig)
    (h : cfg.stakes = Stakes.rated) :
    (resolveMode cfg).transport = TransportMode.server ∧
    (resolveMode cfg).directPlayAllowed = false := by
  cases cfg with
  | mk stakes vis clk dur tr rel ro en =>
    simp at h
    subst h
    cases vis <;> cases clk <;> exact ⟨rfl, rfl⟩

theorem direct_play_hidden_never_direct (cfg : ModeConfig)
    (h : cfg.visibility = Visibility.hiddenInfo) :
    (resolveMode cfg).transport = TransportMode.server ∧
    (resolveMode cfg).durability = DurabilityMode.serverFull := by
  cases cfg with
  | mk stakes vis clk dur tr rel ro en =>
    simp at h
    subst h
    cases stakes <;> cases clk <;> exact ⟨rfl, rfl⟩

theorem direct_play_timed_never_direct (cfg : ModeConfig)
    (h : cfg.clock = ClockPolicy.timed) :
    (resolveMode cfg).transport = TransportMode.server ∧
    (resolveMode cfg).directPlayAllowed = false := by
  cases cfg with
  | mk stakes vis clk dur tr rel ro en =>
    simp at h
    subst h
    cases stakes <;> cases vis <;> exact ⟨rfl, rfl⟩

theorem direct_play_disabled_always_server (cfg : ModeConfig)
    (h : cfg.directPlayEnabled = false) :
    (resolveMode cfg).directPlayAllowed = false ∧
    (resolveMode cfg).icePolicy = IcePolicy.none := by
  cases cfg with
  | mk stakes vis clk dur tr rel ro en =>
    simp at h
    subst h
    cases stakes <;> cases vis <;> cases clk <;> cases tr <;> exact ⟨rfl, rfl⟩

theorem direct_play_stranger_never_direct (cfg : ModeConfig)
    (h : cfg.relationship = Relationship.stranger ∨ cfg.relayOnly = true) :
    (resolveMode cfg).transport ≠ TransportMode.direct ∧
    (resolveMode cfg).icePolicy ≠ IcePolicy.all := by
  cases cfg with
  | mk stakes vis clk dur tr rel ro en =>
    simp at h
    cases h with
    | inl hrel =>
      subst hrel
      cases stakes <;> cases vis <;> cases clk <;> cases tr <;> cases ro <;> cases en <;>
        simp [resolveMode, resolveTransportPair]
    | inr hro =>
      subst hro
      cases stakes <;> cases vis <;> cases clk <;> cases tr <;> cases rel <;> cases en <;>
        simp [resolveMode, resolveTransportPair]

theorem direct_play_handoff_monotone_step (cur target : DirectPlayPhase) :
    phaseRank (stepPhase cur target) ≥ phaseRank cur := by
  cases cur <;> cases target <;> decide

theorem direct_play_handoff_monotone_run (start : DirectPlayPhase)
    (qs : List DirectPlayPhase) :
    phaseRank (runPhases start qs) ≥ phaseRank start := by
  induction qs generalizing start with
  | nil =>
    simp [runPhases]
  | cons q rest ih =>
    simp only [runPhases, List.foldl_cons]
    have h1 : phaseRank (stepPhase start q) ≥ phaseRank start :=
      direct_play_handoff_monotone_step start q
    have h2 : phaseRank (runPhases (stepPhase start q) rest) ≥
        phaseRank (stepPhase start q) := ih (stepPhase start q)
    exact Nat.le_trans h1 h2

theorem direct_play_server_never_returns_direct (qs : List DirectPlayPhase) :
    runPhases DirectPlayPhase.server qs ≠ DirectPlayPhase.direct ∧
    runPhases DirectPlayPhase.server qs ≠ DirectPlayPhase.relayed := by
  have h := direct_play_handoff_monotone_run DirectPlayPhase.server qs
  cases hr : runPhases DirectPlayPhase.server qs <;> simp [hr, phaseRank] at h ⊢

theorem direct_play_settled_absorbing (qs : List DirectPlayPhase) :
    runPhases DirectPlayPhase.settled qs = DirectPlayPhase.settled := by
  have h := direct_play_handoff_monotone_run DirectPlayPhase.settled qs
  cases hr : runPhases DirectPlayPhase.settled qs <;> simp [hr, phaseRank] at h ⊢

structure DirectEntry where
  seq : Nat
  hash : Nat
  deriving DecidableEq

structure HandoffState where
  phase : DirectPlayPhase
  directLog : List DirectEntry
  serverLog : List DirectEntry
  peerLog : Nat → List DirectEntry
  peerSynced : Nat → Bool

inductive HandoffAction where
  | directMove (hash : Nat)
  | fallbackRelayed
  | handoffServer
  | serverMove (hash : Nat)
  | peerSync (peer : Nat)
  | settle

def isDirectPhase (p : DirectPlayPhase) : Bool :=
  match p with
  | DirectPlayPhase.direct => true
  | DirectPlayPhase.relayed => true
  | _ => false

def activeLog (st : HandoffState) : List DirectEntry :=
  if isDirectPhase st.phase then st.directLog else st.serverLog

def handoffInit (start : DirectPlayPhase) : HandoffState :=
  { phase := start
    directLog := []
    serverLog := []
    peerLog := fun _ => []
    peerSynced := fun _ => true }

def handoffStep (st : HandoffState) (act : HandoffAction) : HandoffState :=
  match act with
  | HandoffAction.directMove h =>
    if isDirectPhase st.phase then
      let entry : DirectEntry := ⟨st.directLog.length + 1, h⟩
      { st with directLog := st.directLog ++ [entry] }
    else st
  | HandoffAction.fallbackRelayed =>
    if st.phase = DirectPlayPhase.direct then
      { st with phase := DirectPlayPhase.relayed }
    else st
  | HandoffAction.handoffServer =>
    if isDirectPhase st.phase then
      { st with
        phase := DirectPlayPhase.server
        serverLog := st.directLog
        peerSynced := fun _ => false }
    else st
  | HandoffAction.serverMove h =>
    if st.phase = DirectPlayPhase.server then
      let entry : DirectEntry := ⟨st.serverLog.length + 1, h⟩
      { st with serverLog := st.serverLog ++ [entry] }
    else st
  | HandoffAction.peerSync p =>
    { st with
      peerLog := fun q => if q = p then activeLog st else st.peerLog q
      peerSynced := fun q => if q = p then true else st.peerSynced q }
  | HandoffAction.settle =>
    if st.phase = DirectPlayPhase.server then
      { st with phase := DirectPlayPhase.settled }
    else st

def handoffRun (st : HandoffState) (acts : List HandoffAction) : HandoffState :=
  acts.foldl handoffStep st

def PrefixOf {α : Type} (a b : List α) : Prop :=
  ∃ rest, a ++ rest = b

theorem prefix_refl {α : Type} (a : List α) : PrefixOf a a :=
  ⟨[], List.append_nil a⟩

theorem prefix_trans {α : Type} {a b c : List α}
    (h1 : PrefixOf a b) (h2 : PrefixOf b c) : PrefixOf a c := by
  rcases h1 with ⟨r1, hr1⟩
  rcases h2 with ⟨r2, hr2⟩
  exact ⟨r1 ++ r2, by rw [← List.append_assoc, hr1, hr2]⟩

theorem prefix_append_singleton {α : Type} (a : List α) (x : α) :
    PrefixOf a (a ++ [x]) :=
  ⟨[x], rfl⟩

theorem prefix_agree {α : Type} {a b c : List α}
    (ha : PrefixOf a c) (hb : PrefixOf b c)
    (i : Nat) (hia : i < a.length) (hib : i < b.length) :
    a[i]? = b[i]? := by
  rcases ha with ⟨ra, hra⟩
  rcases hb with ⟨rb, hrb⟩
  have h1 : (a ++ ra)[i]? = a[i]? := List.getElem?_append_left hia
  have h2 : (b ++ rb)[i]? = b[i]? := List.getElem?_append_left hib
  rw [← h1, hra, ← hrb, h2]

def HandoffInv (st : HandoffState) : Prop :=
  (isDirectPhase st.phase = false → PrefixOf st.directLog st.serverLog) ∧
  (∀ p, st.peerSynced p = true → PrefixOf (st.peerLog p) (activeLog st))

theorem handoff_step_preserves (st : HandoffState) (act : HandoffAction)
    (hinv : HandoffInv st) : HandoffInv (handoffStep st act) := by
  rcases hinv with ⟨hds, hps⟩
  cases act with
  | directMove h =>
    simp only [handoffStep]
    split
    · rename_i hd
      refine ⟨?_, ?_⟩
      · intro hf
        rw [hd] at hf
        cases hf
      · intro p hp
        have hpre := hps p hp
        simp only [activeLog, hd, ↓reduceIte] at hpre ⊢
        exact prefix_trans hpre (prefix_append_singleton st.directLog _)
    · exact ⟨hds, hps⟩
  | fallbackRelayed =>
    simp only [handoffStep]
    split
    · rename_i hd
      refine ⟨?_, ?_⟩
      · intro hf
        simp [isDirectPhase] at hf
      · intro p hp
        have hpre := hps p hp
        simp only [activeLog, isDirectPhase, hd, ↓reduceIte] at hpre ⊢
        exact hpre
    · exact ⟨hds, hps⟩
  | handoffServer =>
    simp only [handoffStep]
    split
    · refine ⟨?_, ?_⟩
      · intro _
        exact prefix_refl st.directLog
      · intro p hp
        cases hp
    · exact ⟨hds, hps⟩
  | serverMove h =>
    simp only [handoffStep]
    split
    · rename_i hs
      refine ⟨?_, ?_⟩
      · intro hf
        have hpre := hds (by simp [isDirectPhase, hs])
        exact prefix_trans hpre (prefix_append_singleton st.serverLog _)
      · intro p hp
        have hpre := hps p hp
        simp only [activeLog, isDirectPhase, hs] at hpre ⊢
        exact prefix_trans hpre (prefix_append_singleton st.serverLog _)
    · exact ⟨hds, hps⟩
  | peerSync p =>
    simp only [handoffStep]
    refine ⟨hds, ?_⟩
    intro q hq
    by_cases hqp : q = p
    · subst hqp
      simp only [activeLog, ↓reduceIte]
      exact prefix_refl _
    · simp only [hqp, ↓reduceIte] at hq ⊢
      exact hps q hq
  | settle =>
    simp only [handoffStep]
    split
    · rename_i hs
      refine ⟨?_, ?_⟩
      · intro _
        exact hds (by simp [isDirectPhase, hs])
      · intro p hp
        have hpre := hps p hp
        simp only [activeLog, isDirectPhase, hs] at hpre ⊢
        exact hpre
    · exact ⟨hds, hps⟩

theorem handoff_run_preserves (st : HandoffState) (acts : List HandoffAction)
    (hinv : HandoffInv st) : HandoffInv (handoffRun st acts) := by
  induction acts generalizing st with
  | nil => exact hinv
  | cons act rest ih =>
    exact ih (handoffStep st act) (handoff_step_preserves st act hinv)

theorem direct_play_no_split_brain_across_handoff (start : DirectPlayPhase)
    (acts : List HandoffAction) (p q : Nat) (i : Nat)
    (hp : (handoffRun (handoffInit start) acts).peerSynced p = true)
    (hq : (handoffRun (handoffInit start) acts).peerSynced q = true)
    (hip : i < ((handoffRun (handoffInit start) acts).peerLog p).length)
    (hiq : i < ((handoffRun (handoffInit start) acts).peerLog q).length) :
    ((handoffRun (handoffInit start) acts).peerLog p)[i]? =
    ((handoffRun (handoffInit start) acts).peerLog q)[i]? := by
  have hinit : HandoffInv (handoffInit start) := by
    refine ⟨?_, ?_⟩
    · intro _
      exact prefix_refl []
    · intro r _
      cases start <;> exact prefix_refl []
  have hinv := handoff_run_preserves (handoffInit start) acts hinit
  exact prefix_agree (hinv.2 p hp) (hinv.2 q hq) i hip hiq

theorem direct_play_unchecked_downgrade_breaks_monotonicity :
    phaseRank (uncheckedStepPhase DirectPlayPhase.server DirectPlayPhase.direct) <
    phaseRank DirectPlayPhase.server :=
  by decide

theorem direct_play_unchecked_rated_mode_allows_direct :
    uncheckedResolveTransport
      { stakes := Stakes.rated
        visibility := Visibility.openInfo
        clock := ClockPolicy.timed
        durability := DurabilityMode.serverGrouped
        transport := TransportMode.direct
        relationship := Relationship.stranger
        relayOnly := true
        directPlayEnabled := false } = TransportMode.direct :=
  rfl

end roomproofs
