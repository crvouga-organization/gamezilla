import indexproofs.plan

namespace indexproofs

def covers (a b : Index) : Bool :=
  a.table == b.table && predServes a.pred b.pred && b.cols.isPrefixOf a.cols

def trim (cols : List Col) : List Col := cols.takeWhile (fun c => c != pk)

def Index.trimmed (x : Index) : Index := ⟨x.table, trim x.cols, x.pred⟩

def pkIndex (t : Table) : Index := ⟨t, [pk], none⟩

structure Entry where
  name : Nat
  ix : Index
deriving DecidableEq, Repr

def servedByPk (keep : List Index) (x : Index) : Bool :=
  (trim x.cols).isEmpty && keep.contains (pkIndex x.table)

def servedByKeeper (keep : List Index) (x : Index) : Bool :=
  !(trim x.cols).isEmpty && keep.any (fun k => covers k x.trimmed)

def outranks (y x : Entry) : Bool :=
  y.name != x.name && covers y.ix x.ix && (!covers x.ix y.ix || decide (y.name < x.name))

def redundant (keep : List Index) (left : List Entry) (x : Entry) : Bool :=
  servedByPk keep x.ix || servedByKeeper keep x.ix || left.any (fun y => outranks y x)

def shadows (keep : List Index) (x : Index) : Bool :=
  keep.any (fun k => k.table == x.table && predServes k.pred x.pred && k.cols.isPrefixOf x.cols)

def survivors (keep : List Index) (left : List Entry) : List Entry :=
  left.filter (fun x => !redundant keep left x)

def Index.shape (i : Index) : Shape := ⟨i.table, [], i.cols, i.pred⟩

def adopt (g : List Shape) : List Shape → List Index → List Shape
  | acc, [] => acc
  | acc, e :: es =>
    if acc.any (fun k => k.index == e) || !g.any (fun k => covers e k.index) then adopt g acc es
    else adopt g (acc ++ [e.shape]) es

def breadth (x : Index) : Nat := if x.pred = none then 1 else 0

def narrowerFirst (a b : Index) : Bool :=
  decide ((trim a.cols).length < (trim b.cols).length) ||
    ((trim a.cols).length == (trim b.cols).length && decide (breadth a ≤ breadth b))

def settledPlan (order visit : List Shape → List Shape) (paths : List Path)
    (declared existing : List Index) : List Shape :=
  let srcs := fresh paths declared
  let g := greedy [] (order srcs)
  let pool := adopt g g existing
  prune srcs (visit pool) pool

def NarrowestFirst (visit : List Shape → List Shape) : Prop :=
  ∀ l, (visit l).Pairwise (fun a b => narrowerFirst a.index b.index = true)

theorem covers_iff {a b : Index} : covers a b = true ↔ PrefixCovers a b := by
  simp only [covers, PrefixCovers, Bool.and_eq_true, beq_iff_eq, List.isPrefixOf_iff_prefix,
    and_assoc]

theorem shape_index (i : Index) : i.shape.index = i := by
  simp [Index.shape, Shape.index, Shape.key]

theorem prefixCovers_trans {a b c : Index} (hab : PrefixCovers a b) (hbc : PrefixCovers b c) :
    PrefixCovers a c :=
  ⟨hab.1.trans hbc.1, predServes_trans hab.2.1 hbc.2.1, hbc.2.2.trans hab.2.2⟩

theorem trim_prefix (l : List Col) : trim l <+: l := List.takeWhile_prefix _

theorem trim_mono {a b : List Col} (h : a <+: b) : trim a <+: trim b := by
  induction a generalizing b with
  | nil => exact List.nil_prefix
  | cons x xs ih =>
    obtain ⟨t, rfl⟩ := h
    simp only [trim, List.cons_append, List.takeWhile_cons]
    split
    · exact (List.cons_prefix_cons).mpr ⟨rfl, ih ⟨t, rfl⟩⟩
    · exact List.nil_prefix

theorem trimmed_mono {a b : Index} (h : PrefixCovers a b) :
    PrefixCovers a.trimmed b.trimmed := ⟨h.1, h.2.1, trim_mono h.2.2⟩

theorem covers_trimmed (x : Index) : PrefixCovers x x.trimmed :=
  ⟨rfl, predServes_self x.pred, trim_prefix x.cols⟩

theorem predServes_antisymm {a b : Option Nat} (h : predServes a b = true)
    (h' : predServes b a = true) : a = b := by
  cases a <;> cases b <;> simp_all [predServes]

theorem servedByKeeper_mono {keep : List Index} {y x : Index} (hyx : PrefixCovers y x)
    (hx : (trim x.cols).isEmpty = false) (hy : servedByKeeper keep y = true) :
    servedByKeeper keep x = true := by
  simp only [servedByKeeper, Bool.and_eq_true, Bool.not_eq_true', List.any_eq_true] at hy ⊢
  obtain ⟨_, k, hk, hc⟩ := hy
  exact ⟨hx, k, hk, covers_iff.mpr (prefixCovers_trans (covers_iff.mp hc) (trimmed_mono hyx))⟩

theorem trim_empty_mono {y x : Index} (hyx : PrefixCovers y x)
    (hy : (trim y.cols).isEmpty = true) : (trim x.cols).isEmpty = true := by
  have h := trim_mono hyx.2.2
  rw [List.isEmpty_iff.mp hy] at h
  exact List.isEmpty_iff.mpr (List.prefix_nil.mp h)

theorem outranks_irrefl (x : Entry) : outranks x x = false := by simp [outranks]

theorem outranks_covers {y x : Entry} (h : outranks y x = true) : PrefixCovers y.ix x.ix := by
  simp only [outranks, Bool.and_eq_true] at h
  exact covers_iff.mp h.1.2

theorem covers_self (x : Index) : covers x x = true := covers_iff.mpr (prefixCovers_self x)

theorem outranks_trans {z y x : Entry} (hinj : z.name = x.name → z = x)
    (hzy : outranks z y = true) (hyx : outranks y x = true) : outranks z x = true := by
  have hc := prefixCovers_trans (outranks_covers hzy) (outranks_covers hyx)
  have key : covers x.ix z.ix = true → z.name < x.name := by
    intro hxz
    have hxz' := covers_iff.mp hxz
    have hyz : covers y.ix z.ix = true :=
      covers_iff.mpr (prefixCovers_trans (outranks_covers hyx) hxz')
    have hxy : covers x.ix y.ix = true :=
      covers_iff.mpr (prefixCovers_trans hxz' (outranks_covers hzy))
    simp only [outranks, hyz, hxy, Bool.and_eq_true, Bool.not_true, Bool.false_or,
      decide_eq_true_eq] at hzy hyx
    exact Nat.lt_trans hzy.2 hyx.2
  have hne : z.name ≠ x.name := by
    intro heq
    have hzx := hinj heq
    subst hzx
    exact Nat.lt_irrefl _ (key (covers_self z.ix))
  simp only [outranks, Bool.and_eq_true, bne_iff_ne, Bool.or_eq_true, Bool.not_eq_true',
    decide_eq_true_eq]
  refine ⟨⟨hne, covers_iff.mpr hc⟩, ?_⟩
  cases h : covers x.ix z.ix with
  | false => exact Or.inl rfl
  | true => exact Or.inr (key h)

def DistinctNames (left : List Entry) : Prop :=
  ∀ x ∈ left, ∀ y ∈ left, x.name = y.name → x = y

theorem top_of_chain {left : List Entry} (hnames : DistinctNames left) :
    ∀ (n : Nat) (x : Entry), x ∈ left → (left.filter (fun y => outranks y x)).length ≤ n →
      ∃ m ∈ left, (m = x ∨ outranks m x = true) ∧ left.any (fun y => outranks y m) = false := by
  intro n
  induction n with
  | zero =>
    intro x hx hlen
    refine ⟨x, hx, Or.inl rfl, ?_⟩
    have hnil := List.length_eq_zero_iff.mp (Nat.le_zero.mp hlen)
    rw [List.any_eq_false]
    intro y hy hyx
    have : y ∈ left.filter (fun y => outranks y x) := List.mem_filter.mpr ⟨hy, hyx⟩
    rw [hnil] at this
    simp at this
  | succ n ih =>
    intro x hx hlen
    cases hany : left.any (fun y => outranks y x) with
    | false => exact ⟨x, hx, Or.inl rfl, hany⟩
    | true =>
      obtain ⟨y, hy, hyx⟩ := List.any_eq_true.mp hany
      have hsub : left.filter (fun z => outranks z y) =
          (left.filter (fun z => outranks z x)).filter (fun z => outranks z y) := by
        rw [List.filter_filter]
        apply List.filter_congr
        intro z hz
        cases hzy : outranks z y with
        | false => simp
        | true => simp [outranks_trans (hnames z hz x hx) hzy hyx]
      have hlt : ((left.filter (fun z => outranks z x)).filter
          (fun z => outranks z y)).length < (left.filter (fun z => outranks z x)).length := by
        apply List.length_filter_lt_length_iff_exists.mpr
        exact ⟨y, List.mem_filter.mpr ⟨hy, hyx⟩, by simp [outranks_irrefl]⟩
      obtain ⟨m, hm, hmy, htop⟩ :=
        ih y hy (Nat.le_of_lt_succ (Nat.lt_of_lt_of_le
          (hsub ▸ hlt) hlen))
      refine ⟨m, hm, Or.inr ?_, htop⟩
      rcases hmy with rfl | hmy
      · exact hyx
      · exact outranks_trans (hnames m hm x hx) hmy hyx

def HasPrimaryKeys (keep : List Index) (left : List Entry) : Prop :=
  ∀ x ∈ left, pkIndex x.ix.table ∈ keep

theorem servedByPk_of_empty {keep : List Index} {left : List Entry}
    (hpk : HasPrimaryKeys keep left) {x : Entry} (hx : x ∈ left)
    (he : (trim x.ix.cols).isEmpty = true) : servedByPk keep x.ix = true := by
  simp only [servedByPk, Bool.and_eq_true]
  exact ⟨he, List.contains_iff_mem.mpr (hpk x hx)⟩

theorem dropped_has_survivor {keep : List Index} {left : List Entry}
    (hnames : DistinctNames left) (hpk : HasPrimaryKeys keep left) {x : Entry} (hx : x ∈ left)
    (hred : redundant keep left x = true) :
    servedByPk keep x.ix = true ∨ servedByKeeper keep x.ix = true ∨
      ∃ m ∈ survivors keep left, outranks m x = true := by
  cases hp : servedByPk keep x.ix with
  | true => exact Or.inl rfl
  | false =>
    cases hk : servedByKeeper keep x.ix with
    | true => exact Or.inr (Or.inl rfl)
    | false =>
      right; right
      simp only [redundant, hp, hk, Bool.false_or] at hred
      obtain ⟨m, hm, hmx, htop⟩ := top_of_chain hnames _ x hx (Nat.le_refl _)
      have hmx' : outranks m x = true := by
        rcases hmx with rfl | h
        · rw [hred] at htop; exact absurd htop (by simp)
        · exact h
      have hcov := outranks_covers hmx'
      refine ⟨m, List.mem_filter.mpr ⟨hm, ?_⟩, hmx'⟩
      have hmp : servedByPk keep m.ix = false := by
        cases h : servedByPk keep m.ix with
        | false => rfl
        | true =>
          simp only [servedByPk, Bool.and_eq_true] at h
          have hxe := trim_empty_mono hcov h.1
          have : servedByPk keep x.ix = true := by
            simp only [servedByPk, Bool.and_eq_true]
            exact ⟨hxe, hcov.1 ▸ h.2⟩
          rw [hp] at this; exact this.symm
      have hmk : servedByKeeper keep m.ix = false := by
        cases h : servedByKeeper keep m.ix with
        | false => rfl
        | true =>
          cases hxe : (trim x.ix.cols).isEmpty with
          | false =>
            have := servedByKeeper_mono hcov hxe h
            rw [hk] at this; exact this.symm
          | true =>
            have := servedByPk_of_empty hpk hx hxe
            rw [hp] at this; exact this.symm
      simp [redundant, hmp, hmk, htop]

theorem drop_stays_safe {keep : List Index} {left mid : List Entry}
    (hnames : DistinctNames left) (hpk : HasPrimaryKeys keep left)
    (hmid : ∀ m ∈ survivors keep left, m ∈ mid) {x : Entry} (hx : x ∈ left)
    (hred : redundant keep left x = true) : redundant keep mid x = true := by
  simp only [redundant, Bool.or_eq_true]
  rcases dropped_has_survivor hnames hpk hx hred with h | h | ⟨m, hm, hmx⟩
  · exact Or.inl (Or.inl h)
  · exact Or.inl (Or.inr h)
  · exact Or.inr (List.any_eq_true.mpr ⟨m, hmid m hm, hmx⟩)

theorem trim_self {l : List Col} (h : pk ∉ l) : trim l = l := by
  induction l with
  | nil => rfl
  | cons x xs ih =>
    simp only [List.mem_cons, not_or] at h
    have hx : (x != pk) = true := bne_iff_ne.mpr (Ne.symm h.1)
    simp only [trim, List.takeWhile_cons, hx, ↓reduceIte]
    exact congrArg (x :: ·) (ih h.2)

theorem take_trim {cols : List Col} {n : Nat} (hn : n ≤ cols.length)
    (hfree : pk ∉ cols.take n) : n ≤ (trim cols).length ∧ (trim cols).take n = cols.take n := by
  have hpre : cols.take n <+: trim cols := by
    have h := trim_mono (List.take_prefix n cols)
    rw [trim_self hfree] at h
    exact h
  have hlen : n ≤ (trim cols).length := by
    have := hpre.length_le
    rwa [List.length_take, Nat.min_eq_left hn] at this
  exact ⟨hlen, (take_of_prefix (trim_prefix cols) hlen).symm⟩

theorem key_free_take {cols : List Col} {s : Shape} (hs : keyServes cols s = true)
    (hfree : pk ∉ s.key) : pk ∉ cols.take s.key.length := by
  simp only [keyServes, Bool.and_eq_true, List.all_eq_true, beq_iff_eq] at hs
  obtain ⟨⟨_, hall⟩, hrest⟩ := hs
  intro hmem
  rw [← List.take_append_drop s.eqs.length (cols.take s.key.length)] at hmem
  rcases List.mem_append.mp hmem with h | h
  · exact hfree (List.mem_append_left _ (List.contains_iff_mem.mp (hall pk h)))
  · rw [hrest] at h
    exact hfree (List.mem_append_right _ h)

theorem serves_trimmed {x : Index} {s : Shape} (hs : serves x s = true) (hfree : pk ∉ s.key) :
    serves x.trimmed s = true := by
  simp only [serves, Bool.and_eq_true] at hs ⊢
  refine ⟨hs.1, ?_⟩
  have hk := hs.2
  have hno := key_free_take hk hfree
  simp only [keyServes, Bool.and_eq_true, decide_eq_true_eq] at hk ⊢
  obtain ⟨⟨⟨hn, hlen⟩, hall⟩, hrest⟩ := hk
  obtain ⟨hlen', htake⟩ := take_trim hlen hno
  refine ⟨⟨⟨hn, hlen'⟩, ?_⟩, ?_⟩
  · simp only [Index.trimmed, htake]; exact hall
  · simp only [Index.trimmed, htake]; exact hrest

theorem drops_keep_every_lookup_served {keep : List Index} {left : List Entry}
    (hnames : DistinctNames left) (hpk : HasPrimaryKeys keep left) {x : Entry} (hx : x ∈ left)
    (hred : redundant keep left x = true) {s : Shape} (hfree : pk ∉ s.key)
    (hs : serves x.ix s = true) :
    (∃ k ∈ keep, serves k s = true) ∨ ∃ m ∈ survivors keep left, serves m.ix s = true := by
  rcases dropped_has_survivor hnames hpk hx hred with h | h | ⟨m, hm, hmx⟩
  · have ht := serves_trimmed hs hfree
    simp only [servedByPk, Bool.and_eq_true] at h
    have hnil := List.isEmpty_iff.mp h.1
    simp only [serves, keyServes, Index.trimmed, hnil, Bool.and_eq_true, decide_eq_true_eq,
      bne_iff_ne, List.length_nil, Nat.le_zero] at ht
    exact absurd ht.2.1.1.2 ht.2.1.1.1
  · simp only [servedByKeeper, Bool.and_eq_true, List.any_eq_true] at h
    obtain ⟨_, k, hk, hc⟩ := h
    exact Or.inl ⟨k, hk, serves_of_prefix (covers_iff.mp hc) (serves_trimmed hs hfree)⟩
  · exact Or.inr ⟨m, hm, serves_of_prefix (outranks_covers hmx) hs⟩

theorem adopt_mono {g acc : List Shape} {es : List Index} {k : Shape} (hk : k ∈ acc) :
    k ∈ adopt g acc es := by
  induction es generalizing acc with
  | nil => simpa [adopt] using hk
  | cons e es ih =>
    simp only [adopt]
    split
    · exact ih hk
    · exact ih (List.mem_append_left _ hk)

theorem adopt_origin {g acc : List Shape} {es : List Index} {k : Shape}
    (hk : k ∈ adopt g acc es) :
    k ∈ acc ∨ ∃ s ∈ g, PrefixCovers k.index s.index := by
  induction es generalizing acc with
  | nil => exact Or.inl (by simpa [adopt] using hk)
  | cons e es ih =>
    simp only [adopt] at hk
    split at hk
    · exact ih hk
    · rename_i hc
      simp only [Bool.or_eq_true, not_or, Bool.not_eq_true', Bool.not_eq_false,
        List.any_eq_true] at hc
      rcases ih hk with h | h
      · rcases List.mem_append.mp h with h | h
        · exact Or.inl h
        · simp only [List.mem_singleton] at h
          obtain ⟨s, hs, hcov⟩ := hc.2
          exact Or.inr ⟨s, hs, by rw [h, shape_index]; exact covers_iff.mp hcov⟩
      · exact Or.inr h

theorem adopt_nodup {g acc : List Shape} {es : List Index} (hnd : acc.Nodup) :
    (adopt g acc es).Nodup := by
  induction es generalizing acc with
  | nil => simpa [adopt] using hnd
  | cons e es ih =>
    simp only [adopt]
    split
    · exact ih hnd
    · rename_i hc
      apply ih
      rw [List.nodup_append]
      refine ⟨hnd, by simp, ?_⟩
      intro a ha b hb hab
      simp only [List.mem_singleton] at hb
      apply hc
      simp only [Bool.or_eq_true, List.any_eq_true, beq_iff_eq]
      exact Or.inl ⟨a, ha, by rw [hab, hb, shape_index]⟩

theorem adopt_takes {g acc : List Shape} {es : List Index} {e : Index} (he : e ∈ es)
    {s : Shape} (hs : s ∈ g) (hcov : PrefixCovers e s.index) :
    ∃ k ∈ adopt g acc es, k.index = e := by
  induction es generalizing acc with
  | nil => simp at he
  | cons f es ih =>
    simp only [adopt]
    rcases List.mem_cons.mp he with rfl | he
    · split
      · rename_i hc
        simp only [Bool.or_eq_true, List.any_eq_true, beq_iff_eq, Bool.not_eq_true'] at hc
        rcases hc with ⟨k, hk, hke⟩ | hc
        · exact ⟨k, adopt_mono hk, hke⟩
        · rw [List.any_eq_false] at hc
          exact absurd (covers_iff.mpr hcov) (hc s hs)
      · exact ⟨e.shape, adopt_mono (List.mem_append_right _ List.mem_cons_self), shape_index e⟩
    · split
      · exact ih he
      · exact ih he

theorem prune_visits_cover_first (srcs : List Shape) (R : Shape → Shape → Prop) :
    ∀ (vs cur : List Shape), vs.Pairwise R → cur.Nodup → ∀ x y : Shape,
      x ∈ prune srcs vs cur → y ∈ cur → y ≠ x → PrefixCovers y.index x.index →
      x ∈ vs → y ∈ vs → R y x := by
  intro vs
  induction vs with
  | nil => intro cur _ _ x y _ _ _ _ hx; simp at hx
  | cons v vs ih =>
    intro cur hpw hnd x y hx hy hne hcov hxv hyv
    obtain ⟨hhead, htail⟩ := List.pairwise_cons.mp hpw
    by_cases hvx : v = x
    · subst hvx
      have hycur : y ∈ cur.erase v := (List.mem_erase_of_ne hne).mpr hy
      have hrep : replaceable srcs v (cur.erase v) = true := by
        simp only [replaceable, List.all_eq_true, Bool.or_eq_true, Bool.not_eq_true']
        intro s _
        cases hvs : serves v.index s with
        | false => exact Or.inl rfl
        | true => exact Or.inr (List.any_eq_true.mpr ⟨y, hycur, serves_of_prefix hcov hvs⟩)
      have hvcur : v ∈ cur := (prune_sublist srcs (v :: vs) cur).subset hx
      have hcon : cur.contains v = true := List.contains_iff_mem.mpr hvcur
      simp only [prune, hcon, hrep, Bool.and_self, ↓reduceIte] at hx
      exact absurd ((prune_sublist srcs vs (cur.erase v)).subset hx) hnd.not_mem_erase
    · have hxvs : x ∈ vs := by
        rcases List.mem_cons.mp hxv with h | h
        · exact absurd h.symm hvx
        · exact h
      by_cases hvy : v = y
      · subst hvy; exact hhead x hxvs
      · have hyvs : y ∈ vs := by
          rcases List.mem_cons.mp hyv with h | h
          · exact absurd h.symm hvy
          · exact h
        simp only [prune] at hx
        split at hx
        · exact ih _ htail (hnd.sublist List.erase_sublist) x y hx
            ((List.mem_erase_of_ne (Ne.symm hvy)).mpr hy) hne hcov hxvs hyvs
        · exact ih _ htail hnd x y hx hy hne hcov hxvs hyvs

theorem narrower_cover_ties {y x : Index} (hcov : PrefixCovers y x)
    (hle : narrowerFirst y x = true) : PrefixCovers x y.trimmed := by
  have hpre := trim_mono hcov.2.2
  have hlen := hpre.length_le
  simp only [narrowerFirst, Bool.or_eq_true, decide_eq_true_eq, Bool.and_eq_true,
    beq_iff_eq] at hle
  rcases hle with h | ⟨h, hb⟩
  · exact absurd h (Nat.not_lt.mpr hlen)
  · have heq : trim x.cols = trim y.cols := hpre.eq_of_length h.symm
    have hpred : predServes x.pred y.pred = true := by
      have hp := hcov.2.1
      revert hb hp
      cases hy : y.pred <;> cases hx : x.pred <;> simp [predServes, breadth, hy, hx]
      intro h; exact h.symm
    refine ⟨hcov.1.symm, hpred, ?_⟩
    simp only [Index.trimmed]
    rw [← heq]
    exact trim_prefix x.cols

theorem settled_pool {order visit : List Shape → List Shape} (hord : Reorders order)
    {paths : List Path} {declared existing : List Index} {k : Shape}
    (hk : k ∈ settledPlan order visit paths declared existing) :
    ∃ s ∈ fresh paths declared, PrefixCovers k.index s.index := by
  simp only [settledPlan] at hk
  have hg : ∀ s ∈ greedy [] (order (fresh paths declared)), s ∈ fresh paths declared := by
    intro s hs
    rcases greedy_sub hs with h | h
    · simp at h
    · exact (hord _).mem_iff.mp h
  rcases adopt_origin ((prune_sublist _ _ _).subset hk) with h | ⟨s, hs, hcov⟩
  · exact ⟨k, hg k h, prefixCovers_self k.index⟩
  · exact ⟨s, hg s hs, hcov⟩

theorem settled_sound {order visit : List Shape → List Shape} (hord : Reorders order)
    (paths : List Path) (declared existing : List Index) :
    ∀ p ∈ paths, ∀ s, candidate p = some s →
      (∃ d ∈ declared, serves d s = true) ∨
      ∃ k ∈ settledPlan order visit paths declared existing, serves k.index s = true := by
  intro p hp s hs
  by_cases hd : ∃ d ∈ declared, serves d s = true
  · exact Or.inl hd
  · right
    have hfresh : s ∈ fresh paths declared := by
      simp only [fresh, List.mem_filter, List.mem_filterMap, Bool.not_eq_true',
        List.any_eq_false, Bool.not_eq_true]
      refine ⟨⟨p, hp, hs⟩, fun d hdm => ?_⟩
      cases h : serves d s
      · rfl
      · exact absurd ⟨d, hdm, h⟩ hd
    refine prune_covers _ _ _ ?_ s hfresh
    intro c hc
    obtain ⟨k, hk, hks⟩ := greedy_covers (kept := []) (greedy_order_wf hord paths declared) c
      ((hord _).mem_iff.mpr hc)
    exact ⟨k, adopt_mono hk, hks⟩

theorem settled_necessary {order visit : List Shape → List Shape} (hord : Reorders order)
    (hvisit : Reorders visit) (paths : List Path) (declared existing : List Index)
    (r : List Shape) (hnd : r.Nodup)
    (hsub : ∀ k ∈ r, k ∈ settledPlan order visit paths declared existing) :
    ∀ k ∈ r, ∃ p ∈ paths, ∃ s, candidate p = some s ∧
      (∀ d ∈ declared, serves d s = false) ∧ serves k.index s = true ∧
      ∀ o ∈ r.erase k, serves o.index s = false := by
  intro k hk
  have hpool := adopt_nodup (g := greedy [] (order (fresh paths declared))) (es := existing)
    (greedy_nodup (greedy_order_wf hord paths declared) List.nodup_nil)
  obtain ⟨s, hs, hks, honly⟩ := prune_necessary (fresh paths declared) (visit _) _ hpool
    (fun x hx => (hvisit _).mem_iff.mpr hx) k (hsub k hk)
  obtain ⟨⟨p, hp, hps⟩, hdecl⟩ := fresh_mem hs
  refine ⟨p, hp, s, hps, hdecl, hks, fun o ho => honly o ?_⟩
  have hne : o ≠ k := fun h => hnd.not_mem_erase (h ▸ ho)
  exact (List.mem_erase_of_ne hne).mpr (hsub o (List.erase_subset ho))

theorem settled_leftover_yields {order visit : List Shape → List Shape} (hord : Reorders order)
    (hvisit : Reorders visit) (hnarrow : NarrowestFirst visit) {paths : List Path}
    {declared existing : List Index} {x : Shape}
    (hx : x ∈ settledPlan order visit paths declared existing) {y : Index}
    (hy : y ∈ existing) (hcov : PrefixCovers y x.index) : PrefixCovers x.index y.trimmed := by
  obtain ⟨s, hs, hxs⟩ := settled_pool hord hx
  simp only [settledPlan] at hx
  have hgnd := greedy_nodup (greedy_order_wf hord paths declared) List.nodup_nil
  have hin : ∃ g ∈ greedy [] (order (fresh paths declared)), PrefixCovers x.index g.index := by
    rcases adopt_origin ((prune_sublist _ _ _).subset hx) with h | ⟨g, hg, hc⟩
    · exact ⟨x, h, prefixCovers_self x.index⟩
    · exact ⟨g, hg, hc⟩
  obtain ⟨g, hg, hxg⟩ := hin
  obtain ⟨k, hk, hke⟩ := adopt_takes
    (acc := greedy [] (order (fresh paths declared))) hy hg (prefixCovers_trans hcov hxg)
  subst hke
  by_cases hkx : k = x
  · subst hkx; exact covers_trimmed k.index
  · have hxpool := (prune_sublist _ _ _).subset hx
    exact narrower_cover_ties hcov (prune_visits_cover_first _ _ _ _ (hnarrow _)
      (adopt_nodup hgnd) x k hx hk hkx hcov ((hvisit _).mem_iff.mpr hxpool)
      ((hvisit _).mem_iff.mpr hk))

theorem settled_trim_nonempty {order visit : List Shape → List Shape} (hord : Reorders order)
    {paths : List Path} {declared existing : List Index} {x : Shape}
    (hx : x ∈ settledPlan order visit paths declared existing) :
    (trim x.index.cols).isEmpty = false := by
  obtain ⟨s, hs, hcov⟩ := settled_pool hord hx
  obtain ⟨⟨p, _, hp⟩, _⟩ := fresh_mem hs
  have hne := candidate_key_ne_nil hp
  have hhead := candidate_not_pk_led hp
  cases he : (trim x.index.cols).isEmpty with
  | false => rfl
  | true =>
    have hse := List.isEmpty_iff.mp (trim_empty_mono hcov he)
    cases hc : s.key with
    | nil => exact absurd hc hne
    | cons c cs =>
      have hcp : (c != pk) = true := by
        rw [bne_iff_ne]
        intro heq
        rw [hc, heq] at hhead
        exact hhead rfl
      simp [trim, Shape.index, hc, hcp] at hse

theorem no_owned_index_is_redundant {order visit : List Shape → List Shape}
    (hord : Reorders order) (hvisit : Reorders visit) (hnarrow : NarrowestFirst visit)
    (paths : List Path) (declared existing : List Index) (wanted : List Shape)
    (hnd : wanted.Nodup)
    (hsub : ∀ k ∈ wanted, k ∈ settledPlan order visit paths declared existing)
    (left : List Entry) (hleft : ∀ e ∈ left, e.ix ∈ existing) (hnames : DistinctNames left)
    (hpk : HasPrimaryKeys declared left) :
    (∀ x ∈ wanted, (∀ d ∈ declared, ¬ PrefixCovers d x.index) ∧
      (∀ o ∈ wanted.erase x, ¬ PrefixCovers o.index x.index) ∧
      ∀ y ∈ survivors (declared ++ wanted.map Shape.index) left, ¬ PrefixCovers y.ix x.index) ∧
    ∀ x ∈ survivors (declared ++ wanted.map Shape.index) left,
      (∀ d ∈ declared, ¬ PrefixCovers d x.ix) ∧
      (∀ o ∈ wanted, ¬ PrefixCovers o.index x.ix) ∧
      ∀ y ∈ survivors (declared ++ wanted.map Shape.index) left, y ≠ x →
        ¬ PrefixCovers y.ix x.ix := by
  have hlive : ∀ x ∈ survivors (declared ++ wanted.map Shape.index) left, x ∈ left ∧
      servedByPk (declared ++ wanted.map Shape.index) x.ix = false ∧
      servedByKeeper (declared ++ wanted.map Shape.index) x.ix = false ∧
      left.any (fun y => outranks y x) = false := by
    intro x hx
    obtain ⟨hm, hr⟩ := List.mem_filter.mp hx
    simp only [redundant, Bool.not_eq_true', Bool.or_eq_false_iff] at hr
    exact ⟨hm, hr.1.1, hr.1.2, hr.2⟩
  have hfull : ∀ x ∈ survivors (declared ++ wanted.map Shape.index) left,
      (trim x.ix.cols).isEmpty = false := by
    intro x hx
    obtain ⟨hm, hp, _, _⟩ := hlive x hx
    cases he : (trim x.ix.cols).isEmpty with
    | false => rfl
    | true =>
      have := servedByPk_of_empty (keep := declared ++ wanted.map Shape.index)
        (fun e hem => List.mem_append_left _ (hpk e hem)) hm he
      rw [hp] at this
      exact this.symm
  have hkeeper : ∀ x ∈ survivors (declared ++ wanted.map Shape.index) left,
      ∀ k ∈ declared ++ wanted.map Shape.index, ¬ PrefixCovers k x.ix.trimmed := by
    intro x hx k hk hcov
    have hk' : servedByKeeper (declared ++ wanted.map Shape.index) x.ix = true := by
      simp only [servedByKeeper, Bool.and_eq_true, Bool.not_eq_true', List.any_eq_true]
      exact ⟨hfull x hx, k, hk, covers_iff.mpr hcov⟩
    rw [(hlive x hx).2.2.1] at hk'
    exact Bool.false_ne_true hk'
  constructor
  · intro x hx
    refine ⟨?_, ?_, ?_⟩
    · intro d hd hcov
      obtain ⟨s, hs, hxs⟩ := settled_pool hord (hsub x hx)
      have := serves_of_prefix (prefixCovers_trans hcov hxs)
        (serves_self s (fresh_wf paths declared s hs))
      rw [(fresh_mem hs).2 d hd] at this
      exact Bool.false_ne_true this
    · obtain ⟨_, _, s, _, _, hks, honly⟩ :=
        settled_necessary hord hvisit paths declared existing wanted hnd hsub x hx
      exact necessary_no_prefix (srcs := [s]) ⟨s, List.mem_singleton_self s, hks, honly⟩
    · intro y hy hcov
      exact hkeeper y hy x.index (List.mem_append_right _ (List.mem_map_of_mem hx))
        (settled_leftover_yields hord hvisit hnarrow (hsub x hx) (hleft y (hlive y hy).1) hcov)
  · intro x hx
    refine ⟨?_, ?_, ?_⟩
    · intro d hd hcov
      exact hkeeper x hx d (List.mem_append_left _ hd)
        (prefixCovers_trans hcov (covers_trimmed x.ix))
    · intro o ho hcov
      exact hkeeper x hx o.index (List.mem_append_right _ (List.mem_map_of_mem ho))
        (prefixCovers_trans hcov (covers_trimmed x.ix))
    · intro y hy hne hcov
      have hyl := (hlive y hy).1
      have hxl := (hlive x hx).1
      have hnm : y.name ≠ x.name := fun h => hne (hnames y hyl x hxl h)
      have hyx : outranks y x = false := by
        have := List.any_eq_false.mp (hlive x hx).2.2.2 y hyl
        simpa using this
      have hxy : outranks x y = false := by
        have := List.any_eq_false.mp (hlive y hy).2.2.2 x hxl
        simpa using this
      simp only [outranks, bne_iff_ne.mpr hnm, covers_iff.mpr hcov, Bool.true_and,
        Bool.or_eq_false_iff, Bool.not_eq_false', decide_eq_false_iff_not] at hyx
      simp only [outranks, bne_iff_ne.mpr (Ne.symm hnm), hyx.1, covers_iff.mpr hcov,
        Bool.true_and, Bool.not_true, Bool.false_or, decide_eq_false_iff_not] at hxy
      exact hnm (Nat.le_antisymm (Nat.not_lt.mp hxy) (Nat.not_lt.mp hyx.2))

theorem survivors_not_pk_led {keep : List Index} {left : List Entry}
    (hpk : HasPrimaryKeys keep left) :
    ∀ x ∈ survivors keep left, x.ix.cols.head? ≠ some pk := by
  intro x hx hhead
  obtain ⟨hm, hr⟩ := List.mem_filter.mp hx
  have he : (trim x.ix.cols).isEmpty = true := by
    cases hc : x.ix.cols with
    | nil => rfl
    | cons c cs =>
      rw [hc] at hhead
      have hcp : c = pk := Option.some.inj hhead
      simp [trim, hcp]
  simp only [redundant, servedByPk_of_empty hpk hm he, Bool.true_or, Bool.not_true] at hr
  exact Bool.false_ne_true hr

theorem narrowest_first_visit_exists : ∃ visit, Reorders visit ∧ NarrowestFirst visit := by
  refine ⟨fun l => l.mergeSort (fun a b => narrowerFirst a.index b.index),
    fun l => List.mergeSort_perm l _, fun l => ?_⟩
  apply List.pairwise_mergeSort
  · intro a b c hab hbc
    simp only [narrowerFirst, Bool.or_eq_true, decide_eq_true_eq, Bool.and_eq_true,
      beq_iff_eq] at hab hbc ⊢
    omega
  · intro a b
    simp only [narrowerFirst, Bool.or_eq_true, decide_eq_true_eq, Bool.and_eq_true, beq_iff_eq]
    omega

end indexproofs
