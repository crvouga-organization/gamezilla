import indexproofs.settle

namespace indexproofs

def gate (schema : List Index) (planned : List Entry) : List Entry :=
  planned.filter (fun x =>
    !(schema.any (fun d => covers d x.ix)) && !(planned.any (fun y => outranks y x)))

theorem gate_mem {schema : List Index} {planned : List Entry} {x : Entry} :
    x ∈ gate schema planned ↔ x ∈ planned ∧
      schema.any (fun d => covers d x.ix) = false ∧
      planned.any (fun y => outranks y x) = false := by
  simp only [gate, List.mem_filter, Bool.and_eq_true, Bool.not_eq_true']

theorem gate_no_schema_cover {schema : List Index} {planned : List Entry} {x : Entry}
    (hx : x ∈ gate schema planned) {d : Index} (hd : d ∈ schema) :
    ¬ PrefixCovers d x.ix := by
  intro h
  exact List.any_eq_false.mp (gate_mem.mp hx).2.1 d hd (covers_iff.mpr h)

theorem gate_no_planned_cover {schema : List Index} {planned : List Entry} {x y : Entry}
    (hx : x ∈ gate schema planned) (hy : y ∈ gate schema planned) (hne : y.name ≠ x.name) :
    ¬ PrefixCovers y.ix x.ix := by
  intro h
  obtain ⟨hxp, _, hxt⟩ := gate_mem.mp hx
  obtain ⟨hyp, _, hyt⟩ := gate_mem.mp hy
  have hyx := List.any_eq_false.mp hxt y hyp
  have hxy := List.any_eq_false.mp hyt x hxp
  cases hb : covers x.ix y.ix with
  | false => exact hyx (by simp [outranks, hne, covers_iff.mpr h, hb])
  | true =>
    rcases Nat.lt_or_gt_of_ne hne with hlt | hgt
    · exact hyx (by simp [outranks, hne, covers_iff.mpr h, hlt])
    · exact hxy (by simp [outranks, Ne.symm hne, hb, hgt])

theorem gate_removed_covered {schema : List Index} {planned : List Entry} {x : Entry}
    (hnames : DistinctNames planned) (hx : x ∈ planned) (hg : x ∉ gate schema planned) :
    (∃ d ∈ schema, PrefixCovers d x.ix) ∨
      (∃ y ∈ gate schema planned, y ≠ x ∧ PrefixCovers y.ix x.ix) := by
  obtain ⟨m, hm, hmx, htop⟩ := top_of_chain hnames _ x hx (Nat.le_refl _)
  have hcov : PrefixCovers m.ix x.ix := by
    rcases hmx with rfl | h
    · exact prefixCovers_self _
    · exact outranks_covers h
  cases hd : schema.any (fun d => covers d m.ix) with
  | true =>
    obtain ⟨d, hmem, hc⟩ := List.any_eq_true.mp hd
    exact Or.inl ⟨d, hmem, prefixCovers_trans (covers_iff.mp hc) hcov⟩
  | false =>
    have hkeep := gate_mem.mpr ⟨hm, hd, htop⟩
    exact Or.inr ⟨m, hkeep, fun he => hg (he ▸ hkeep), hcov⟩

end indexproofs
