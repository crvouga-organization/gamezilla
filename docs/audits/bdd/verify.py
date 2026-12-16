"""Read-only consistency check for the BDD audit snapshot. Run with Python 3."""
import argparse
import csv
import hashlib
import json
import re
import subprocess
import tarfile
from io import BytesIO
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
E = HERE / "evidence"


def check(condition, note):
    if not condition:
        raise ValueError(note)


def table(name):
    with (E / (name + ".tsv")).open(encoding="utf-8", newline="") as source:
        reader = csv.DictReader(source, delimiter="\t", quoting=csv.QUOTE_NONE)
        for row in reader:
            check(None not in row and None not in row.values(), (name, reader.line_num))
            yield row


def key(row, *columns):
    return tuple(row[c] for c in columns)


def unique(name, *columns):
    result = {}
    for row in table(name):
        k = key(row, *columns)
        check(k not in result, (name, k))
        result[k] = row
    return result


def tally(name, column):
    return dict(Counter(row[column] for row in table(name)))


def repair_rows(name, *columns):
    rows = {}
    with (HERE / (name + ".tsv")).open(encoding="utf-8", newline="") as file:
        for row in csv.DictReader(file, delimiter="\t", quoting=csv.QUOTE_NONE):
            item = key(row, *columns)
            check(None not in row and None not in row.values(), (name, item))
            check(item not in rows, (name, "duplicate", item))
            rows[item] = row
    return rows


def verify_test_run(ledger):
    jobs = repair_rows("test-run", "suite", "package", "script")
    expected = set()
    for tier in ("apps", "libs", "pkgs"):
        for path in (ROOT / tier).glob("*/package.json"):
            package = path.parent.relative_to(ROOT).as_posix()
            for task in json.loads(path.read_text()).get("scripts", {}):
                if re.fullmatch(r"test:spec:[0-9]+", task):
                    suite = "spec"
                elif task == "test" or task.startswith(("test:unit:", "test:contract")):
                    suite = "unit"
                elif task in ("test:posix", "test:integration", "storybook:mcp:test"):
                    suite = "additional"
                else:
                    continue
                expected.add((suite, package, task))
    check(set(jobs) == expected, ("runner inventory changed", expected ^ set(jobs)))
    totals = Counter()
    for (suite, package, task), row in jobs.items():
        counts = [int(row[c]) for c in ("passed", "failed", "skipped", "todo")]
        check(min(counts) >= 0 and not counts[3], (package, task))
        status = row["job_verdict"]
        if status == "UNVERIFIED":
            check(not any(counts) and row["note"], (package, task))
        else:
            check(status == ("FAIL" if counts[1] else "PASS") and sum(counts), (package, task))
        check(not counts[2] or row["note"], (package, task, "undocumented skip"))
        totals[suite] += counts[0]
    for suite, count in totals.items():
        check(f"{count:,} {suite} tests" in ledger, ("outdated test totals", suite))
    print("Reconciled", len(jobs), "package jobs", dict(totals))


def verify_release_run():
    samples = repair_rows("release-run", "feature", "example")
    partitions = Counter()
    passed = 0
    for (path, example), row in samples.items():
        source = ROOT / path
        check(source.is_file() and path.startswith("specs/") and source.suffix == ".feature", path)
        check(example and row["partition"] in {"0", "1", "2"}, (path, example))
        check(row["failure"] and row["scenario_verdict"] ==
              ("PASS" if row["failure"] == "-" else "FAIL"), (path, example, row["failure"]))
        partitions[row["partition"]] += 1
        passed += row["scenario_verdict"] == "PASS"
    check(sorted(partitions.values()) == [15, 18, 18], ("release selection changed", partitions))
    check(f"{passed} of {len(samples)} scenarios passing" in (HERE / "RUN.md").read_text(),
          "release totals")
    print("Reconciled", len(samples), "release examples,", passed, "passing")


def verify_repairs():
    decisions = repair_rows("comparison-results", "path", "obligation")
    gaps = repair_rows("server-gaps", "path", "obligation", "input")
    specs = ROOT / "specs"
    hashes = {p.relative_to(ROOT).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
              for p in specs.rglob("*.dmn")}
    check(set(hashes) == {path for path, _ in decisions}, "decision file coverage")
    missing = Counter()
    for (path, obligation, example), gap in gaps.items():
        source = decisions[path, obligation]
        check("server" in obligation and gap["verdict"] == "FAIL", (path, obligation))
        check(example and gap["owner_review"] and gap["outputs_required"] == source["expected_outputs"],
              (path, example))
        missing[path, obligation] += 1
    expected = observed = 0
    for (path, obligation), row in decisions.items():
        check(hashes[path] == row["spec_sha256"], (path, "source changed"))
        need = int(row["expected_case_count"])
        seen = int(row["matched_case_count"])
        absent = missing[path, obligation]
        check(0 <= seen <= need and need - seen == absent, (path, obligation))
        check(row["comparison_verdict"] == ("FAIL" if absent else "PASS"), (path, obligation))
        check(bool(row["problem"]) == bool(absent), (path, obligation, "diagnostic"))
        expected += need
        observed += seen
    routes = repair_rows("route-results", "route")
    model = hashlib.sha256((specs / "product.machine.json").read_bytes() + b"\0"
                           + (specs / "journeys.yaml").read_bytes()).hexdigest()
    check(set(routes) == set(unique("model-journeys", "title")), "journey coverage")
    verified = 0
    for (name,), row in routes.items():
        check(row["model_sha256"] == model and row["chart_replay"] == "PASS", name)
        check(int(row["terminal_checks"]) > 0 and
              int(row["target_checks"]) >= int(row["events"]) >= 0, name)
        path = row["exercised_by"]
        if path:
            source = (ROOT / path).read_bytes()
            check(hashlib.sha256(source).hexdigest() == row["feature_sha256"], path)
            scenario = row["observed_scenario"].removeprefix("scenario:")
            check(scenario and scenario in source.decode() and row["product_run"] == "PASS", name)
            verified += 1
        else:
            check(row["product_run"] == "UNVERIFIED" and not row["feature_sha256"]
                  and not row["observed_scenario"], name)
    ledger = (HERE / "REPAIRS.md").read_text()
    verify_test_run(ledger)
    verify_release_run()
    check(f"{observed:,} of {expected:,} required comparisons" in ledger, "decision totals")
    check(f"reports {verified} of {len(routes)}" in ledger, "journey totals")
    print("Reconciled", len(decisions), "obligations,", len(gaps), "missing comparisons,",
          len(routes), "model journeys and", verified, "observed routes")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--working-tree", action="store_true", help="compare the current specs to the historical manifest")
    parser.add_argument("--repairs", action="store_true", help="also verify the follow-up ledgers and current source hashes")
    args = parser.parse_args()
    if args.repairs:
        verify_repairs()
    if args.working_tree:
        physical = {
            p.relative_to(ROOT).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in (ROOT / "specs").rglob("*") if p.is_file()
        }
    else:
        revision = "e83e29f4f097f8adfc2a796757cfeb17adecd615"
        archive = subprocess.check_output(["git", "archive", revision, "specs"], cwd=ROOT)
        with tarfile.open(fileobj=BytesIO(archive)) as tree:
            physical = {
                item.name: hashlib.sha256(tree.extractfile(item).read()).hexdigest()
                for item in tree if item.isfile()
            }
    manifest = {}
    for line in (E / "manifest.sha256").read_text().splitlines():
        digest, name = line.split(maxsplit=1)
        check(name not in manifest, name)
        manifest[name] = digest
        check(physical.get(name) == digest, name)
    files = {name: r for (name,), r in unique("files", "path").items()}
    check(set(physical) == set(manifest) == set(files), "file set changed")
    units = unique("units", "path", "line")
    assessments = unique("assessment", "path", "line")
    check(set(units) == set(assessments), "assessment coverage")
    for k, r in assessments.items():
        unit = units[k]
        check(key(r, "specification", "classification", "verdict", "findings") ==
              key(unit, "specification", "classification", "verdict", "findings"), k)
        check(sum(int(r[f]) for f in ("observed_pass", "observed_fail", "unverified"))
              == int(unit["examples_or_checks"]), ("assessment counts", k))
    counts = Counter(p for p, _ in units)
    check(all(counts[p] == int(row["units"]) for p, row in files.items()), "units by file")
    check(set(counts) <= set(physical), "orphaned units")
    scenarios = unique("scenarios", "path", "case_line")
    rules = unique("rules", "path", "line")
    declarations = {(r["path"], r["line"]) for r in table("structures")
                    if r["construct"].startswith("Scenario")}
    check(declarations == {key(s, "path", "declaration_line") for s in scenarios.values()},
          "scenario declaration mismatch")
    check(set(rules) == {key(s, "path", "rule_line") for s in scenarios.values()
                         if s["rule_line"]}, "rule mismatch")
    check(set(scenarios) == set(unique("outcomes", "path", "line")), "outcome mismatch")
    contrasts = unique("contrasts", "path", "case_line")
    check(set(scenarios) == set(contrasts), "case comparison mismatch")
    coverage = unique("rule-coverage", "path", "rule_line")
    check(set(rules) == set(coverage), "rule coverage mismatch")
    for key_, r in contrasts.items():
        original = scenarios[key_]
        check(r["verdict"] == original["review"] and r["findings"] == original["findings"],
              ("comparison verdict", key_))
        parent = rules[r["path"], r["rule_line"]]
        peers = set(json.loads(parent["case_lines"])) - {int(r["case_line"])}
        alternative = set(json.loads(r["alternative_inputs_and_outcomes"]))
        same_input = set(json.loads(r["identical_inputs"]))
        same_output = set(json.loads(r["identical_outcomes"]))
        check(peers == alternative | same_input | same_output and
              not alternative & (same_input | same_output), ("sibling set", key_))
    clauses = unique("clauses", "path", "example_line", "ordinal")
    callbacks = unique("steps", "site")
    used = Counter((r["binding"],) for r in clauses.values())
    check(set(used) == set(callbacks), "binding closure")
    check(all(used[k] == int(v["uses"]) for k, v in callbacks.items()), "use counts")
    check(set(scenarios) == {(p, i) for p, i, _ in clauses}, "clause ownership")
    observed = {(r["path"], r["obligation"]) for r in table("observations")
                if r["obligation"].startswith("scenario:")}
    expected = unique("variants", "path", "expected_obligation")
    check(observed == {k for k, r in expected.items() if r["execution"] != "UNVERIFIED"},
          "recorded scenario evidence")
    exceptions = unique("exceptions", "path", "obligation")
    check({k for k, v in exceptions.items() if v["execution"] == "FAIL"} ==
          {k for k, v in expected.items() if v["execution"] == "FAIL"}, "failure mismatch")
    check(set(exceptions) == {k for k, r in expected.items() if r["execution"] != "PASS"},
          "missing exception detail")
    for k, r in exceptions.items():
        e = expected[k]
        check(e["case_line"] == r["case_line"] and e["execution"] == r["execution"], k)
        if r["clause_line"]:
            check(any(c["path"] == r["path"] and c["example_line"] == r["case_line"]
                      and c["clause_line"] == r["clause_line"] and c["binding"] == r["binding"]
                      for c in clauses.values()), ("failure reference", k))
    by_case = Counter((r["path"], r["case_line"], r["execution"]) for r in expected.values())
    for (path, line), s in scenarios.items():
        for status, field in (("PASS", "observed_pass"), ("FAIL", "observed_fail"),
                              ("UNVERIFIED", "unverified_fast")):
            check(by_case[path, line, status] == int(s[field]), (path, line, field))
    check(all(int(r["seen_slices"]) == int(r["expected_slices"]) for r in
              table("partition-validation")), "partition coverage")
    for r in table("shards"):
        parts = json.loads(r["assignments"])
        sizes = {s.get("count", 1) for _, s, _ in parts}
        check(sizes == {len(parts)} and sorted(s.get("index", 0) for _, s, _ in parts)
              == list(range(len(parts))), r["path"])
    for row in table("feature-findings"):
        s = scenarios[row["path"], row["case_line"]]
        check(row["finding"] in s["findings"].split(), row["evidence"])
        check(s["review"] == "FAIL", s["title"])
    cases = unique("decision-cases", "path", "decision", "case")
    layers = Counter((path, decision, layer) for (path, decision, _), c in cases.items()
                     for layer in json.loads(c["active_layers"]))
    for r in table("decision-layers"):
        check(layers[key(r, "path", "decision", "layer")] == int(r["applied"]), r["binding"])
    for r in table("decision-rules"):
        for c in json.loads(r["case_ids"]):
            case = cases[r["path"], r["decision"], str(c)]
            check(r["rule"] in json.loads(case["rules"]), r["rule"])
    check({key(r, "path", "indicator") for r in table("objectives")} ==
          set(unique("measures", "path", "indicator")), "indicator coverage")
    replay = Counter(r["journey_line"] for r in table("model-replay"))
    for r in table("model-journeys"):
        check(replay[r["line"]] == int(r["event_count"]), r["title"])
    ids = dict(re.findall(r"^### (\w+) · (\w+) ·", (HERE / "findings.md").read_text(), re.M))
    mapping = {i: fields.split(", ") for i, fields in re.findall(
        r"^### (\w+) · \w+ · ([A-Z, ]+) ·", (HERE / "findings.md").read_text(), re.M)}
    check(set(mapping) == set(ids), "rubric mapping")
    for rows, axes in [(assessments, "CDBRIEFSAUXLT"), (scenarios, "BRIEF")]:
        for k, r in rows.items():
            for axis in axes:
                if not r[axis] and axis in ("S", "L"):
                    continue
                failed = any(axis in mapping[i] for i in r["findings"].split())
                check((r[axis] == "FAIL") == failed, ("criterion", axis, k))
    for file in sorted(E.glob("*.tsv")):
        for r in table(file.stem):
            for field in ("finding", "findings"):
                for code in r.get(field, "").split():
                    check(code in ids, (file, code))
    summary = (HERE / "summary.md").read_text()
    counts_by_unit = tally("units", "verdict")
    requirement_row = "|**Specifications**|**" + "**|**".join(map(str, [
        len(units), *(counts_by_unit.get(s, 0) for s in ("PASS", "FAIL", "UNVERIFIED"))
    ])) + "**|"
    check(requirement_row in summary, "summary totals")
    check(f"[{sum(1 for _ in table('feature-findings'))} feature finding rows]" in summary,
          "summary finding rows")
    results = tally("variants", "execution")
    check(", ".join(f"{results.get(s, 0):,} {s}" for s in ("PASS", "FAIL", "UNVERIFIED"))
          in summary, "fast totals")
    for file in HERE.glob("*.md"):
        for link in re.findall(r"\]\(([^)]+)\)", file.read_text()):
            if not link.startswith("https://"):
                check((HERE / link.split("#")[0]).exists(), (file, link))
    print("Reconciled", len(files), "files,", len(units), "units,", len(declarations),
          "declarations,", len(scenarios), "examples,", len(clauses), "clauses,",
          len(callbacks), "definitions and", len(expected), "fast instances")
    for name, field in (("files", "verdict"), ("units", "verdict"), ("scenarios", "review"),
                        ("variants", "execution"), ("adapter-checks", "result")):
        print(name, tally(name, field))
    print("Violation severities", dict(Counter(v for k, v in ids.items() if k != "Q03")))


if __name__ == "__main__":
    main()
