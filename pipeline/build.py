#!/usr/bin/env python3
"""CreaseWise data pipeline.

Reads Cricsheet IPL JSON match files, normalises names, validates every match,
infers abandoned fixtures, trains the win model, and writes:
  <out>/core.json     matches, players, teams, venues
  <out>/balls.json    every delivery (compact arrays)
  <out>/model.json    win probability and projection model with validation
  <out>/quality.json  data quality report
  <db>                SQLite database (optional)
"""
import argparse, collections, csv, datetime, hashlib, json, os, sqlite3, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# franchise id -> (current name, short, colour, every name used in the source)
TEAMS = {
    "CSK": ("Chennai Super Kings", "#f2c200", ["Chennai Super Kings"]),
    "MI": ("Mumbai Indians", "#1f6fd1", ["Mumbai Indians"]),
    "RCB": ("Royal Challengers Bengaluru", "#d5202b", ["Royal Challengers Bangalore", "Royal Challengers Bengaluru"]),
    "KKR": ("Kolkata Knight Riders", "#6b3fa0", ["Kolkata Knight Riders"]),
    "RR": ("Rajasthan Royals", "#e5418a", ["Rajasthan Royals"]),
    "SRH": ("Sunrisers Hyderabad", "#f26522", ["Sunrisers Hyderabad"]),
    "DC": ("Delhi Capitals", "#2a52be", ["Delhi Daredevils", "Delhi Capitals"]),
    "PBKS": ("Punjab Kings", "#c8102e", ["Kings XI Punjab", "Punjab Kings"]),
    "GT": ("Gujarat Titans", "#4a6a8a", ["Gujarat Titans"]),
    "LSG": ("Lucknow Super Giants", "#12a3b8", ["Lucknow Super Giants"]),
    "DCH": ("Deccan Chargers", "#5b7c99", ["Deccan Chargers"]),
    "PWI": ("Pune Warriors", "#3aa6a0", ["Pune Warriors"]),
    "GL": ("Gujarat Lions", "#e8772e", ["Gujarat Lions"]),
    "RPS": ("Rising Pune Supergiant", "#9b4f96", ["Rising Pune Supergiant", "Rising Pune Supergiants"]),
    "KTK": ("Kochi Tuskers Kerala", "#b5651d", ["Kochi Tuskers Kerala"]),
}
TEAM_BY_NAME = {n: k for k, v in TEAMS.items() for n in v[2]}

# canonical venue -> (city, source spellings that start with these strings)
VENUES = {
    "Arun Jaitley Stadium": ("Delhi", ["Arun Jaitley Stadium", "Feroz Shah Kotla"]),
    "Wankhede Stadium": ("Mumbai", ["Wankhede Stadium"]),
    "Brabourne Stadium": ("Mumbai", ["Brabourne Stadium"]),
    "DY Patil Stadium": ("Navi Mumbai", ["Dr DY Patil Sports Academy"]),
    "Eden Gardens": ("Kolkata", ["Eden Gardens"]),
    "M Chinnaswamy Stadium": ("Bengaluru", ["M Chinnaswamy Stadium", "M.Chinnaswamy Stadium"]),
    "MA Chidambaram Stadium": ("Chennai", ["MA Chidambaram Stadium"]),
    "Rajiv Gandhi International Stadium": ("Hyderabad", ["Rajiv Gandhi International Stadium"]),
    "Sawai Mansingh Stadium": ("Jaipur", ["Sawai Mansingh Stadium"]),
    "PCA IS Bindra Stadium": ("Mohali", ["Punjab Cricket Association"]),
    "Maharaja Yadavindra Singh Stadium": ("New Chandigarh", ["Maharaja Yadavindra Singh"]),
    "Narendra Modi Stadium": ("Ahmedabad", ["Narendra Modi Stadium", "Sardar Patel Stadium"]),
    "Ekana Cricket Stadium": ("Lucknow", ["Bharat Ratna Shri Atal"]),
    "MCA Stadium": ("Pune", ["Maharashtra Cricket Association", "Subrata Roy Sahara"]),
    "HPCA Stadium": ("Dharamsala", ["Himachal Pradesh Cricket Association"]),
    "ACA-VDCA Stadium": ("Visakhapatnam", ["Dr. Y.S. Rajasekhara Reddy"]),
    "Barsapara Stadium": ("Guwahati", ["Barsapara"]),
    "Shaheed Veer Narayan Singh Stadium": ("Raipur", ["Shaheed Veer Narayan"]),
    "Zayed Cricket Stadium": ("Abu Dhabi", ["Sheikh Zayed Stadium", "Zayed Cricket Stadium"]),
}

WKINDS = ["caught", "bowled", "run out", "lbw", "caught and bowled", "stumped",
          "hit wicket", "retired hurt", "retired out", "obstructing the field",
          "hit the ball twice", "handled the ball", "timed out", "retired not out"]
NOT_OUT_KINDS = {"retired hurt", "retired not out"}


def venue_name(raw, city):
    for name, (c, prefixes) in VENUES.items():
        if any(raw.startswith(p) for p in prefixes):
            return name, c
    base = raw.split(",")[0].strip()
    return base, city or base


class Index:
    def __init__(self):
        self.ids, self.items = {}, []

    def get(self, key, make):
        if key not in self.ids:
            self.ids[key] = len(self.items)
            self.items.append(make())
        return self.ids[key]


def load_matches(src):
    files = sorted(Path(src).glob("*.json"))
    if not files:
        sys.exit(f"No match files found in {src}")
    out = []
    for f in files:
        with open(f, encoding="utf-8") as fh:
            d = json.load(fh)
        if d["info"].get("gender", "male") != "male":
            continue
        out.append((f.stem, d))
    out.sort(key=lambda x: (x[1]["info"]["dates"][0], x[1]["info"].get("event", {}).get("match_number", 999), int(x[0]) if x[0].isdigit() else 0))
    return out


def convert(raw):
    players, venues = Index(), Index()
    matches, balls, issues = [], [], []
    for mid, d in raw:
        info = d["info"]
        reg = info.get("registry", {}).get("people", {})

        def pid(name):
            key = reg.get(name) or "name:" + name
            i = players.get(key, lambda: {"key": key, "name": name})
            players.items[i]["name"] = name  # latest spelling wins
            return i

        unknown = [t for t in info["teams"] if t not in TEAM_BY_NAME]
        if unknown:
            issues.append({"match": mid, "level": "warn", "issue": f"Unknown team name {unknown}"})
            for t in unknown:
                key = "".join(w[0] for w in t.split()).upper()
                TEAMS.setdefault(key, (t, "#777777", [t]))
                TEAM_BY_NAME[t] = key
        t1, t2 = (TEAM_BY_NAME[t] for t in info["teams"])
        vname, vcity = venue_name(info["venue"], info.get("city"))
        v = venues.get(vname, lambda: {"name": vname, "city": vcity, "aliases": []})
        if info["venue"] not in venues.items[v]["aliases"]:
            venues.items[v]["aliases"].append(info["venue"])
        oc, event = info.get("outcome", {}), info.get("event", {})
        m = {
            "id": mid, "date": info["dates"][0], "season": int(info["dates"][0][:4]),
            "no": event.get("match_number"), "stage": event.get("stage") or "League",
            "teams": [t1, t2], "venue": v,
            "toss": [TEAM_BY_NAME.get(info["toss"]["winner"]), info["toss"]["decision"]],
            "overs": info.get("overs", 20),
            "pom": [pid(n) for n in info.get("player_of_match", [])],
            "xi": [[pid(n) for n in info["players"].get(t, [])] for t in info["teams"]],
        }
        winner = oc.get("winner") or oc.get("eliminator") or oc.get("bowl_out")
        m["winner"] = TEAM_BY_NAME.get(winner) if winner else None
        m["result"] = oc.get("result") or ("tie" if "eliminator" in oc else "win")
        if "by" in oc:
            k, val = next(iter(oc["by"].items()))
            m["by"] = [k, val]
            if "innings" in oc["by"]:
                m["by"] = ["innings", oc["by"]["innings"]]
        if oc.get("method"):
            m["method"] = oc["method"]

        innings = []
        for inn in d.get("innings", []):
            if inn.get("super_over"):
                continue  # super overs never count towards statistics
            rec = {"team": TEAM_BY_NAME[inn["team"]], "overs": []}
            if "target" in inn:
                rec["target"] = [inn["target"].get("runs"), inn["target"].get("overs")]
            if inn.get("penalty_runs"):
                rec["pen"] = sum(inn["penalty_runs"].values())
            runs = wk = legal = 0
            for over in inn.get("overs", []):
                row = []
                for b in over["deliveries"]:
                    r, ex = b["runs"], b.get("extras", {})
                    parts = [ex.get(k, 0) for k in ("wides", "noballs", "byes", "legbyes", "penalty")]
                    if r["batter"] + sum(parts) != r["total"] or r["extras"] != sum(parts):
                        issues.append({"match": mid, "level": "error", "issue": f"Run mismatch in over {over['over'] + 1}"})
                    ws = []
                    for w in b.get("wickets", []):
                        if w["kind"] not in WKINDS:
                            WKINDS.append(w["kind"])
                        fielders = [pid(f["name"]) for f in w.get("fielders", []) if f.get("name")]
                        ws.append([WKINDS.index(w["kind"]), pid(w["player_out"]), fielders])
                        if w["kind"] not in NOT_OUT_KINDS:
                            wk += 1
                    rec_b = [pid(b["batter"]), pid(b["bowler"]), pid(b["non_striker"]), r["batter"],
                             parts if any(parts) else 0, ws if ws else 0, 1 if r.get("non_boundary") else 0]
                    while rec_b and len(rec_b) > 4 and rec_b[-1] == 0:
                        rec_b.pop()
                    row.append(rec_b)
                    runs += r["total"]
                    if not (parts[0] or parts[1]):
                        legal += 1
                rec["overs"].append([over["over"], row])
            rec["score"] = [runs + rec.get("pen", 0), wk, legal]
            if wk > 10:
                issues.append({"match": mid, "level": "error", "issue": "More than ten wickets"})
            innings.append(rec)

        # independent check: the published margin must agree with the ball data
        if m["result"] == "win" and "by" in m and len(innings) == 2 and not m.get("method"):
            a, b = innings[0], innings[1]
            kind, val = m["by"]
            if kind == "runs" and a["score"][0] - b["score"][0] != val:
                issues.append({"match": mid, "level": "warn", "issue": f"Margin says {val} runs, deliveries give {a['score'][0] - b['score'][0]}"})
            if kind == "wickets" and 10 - b["score"][1] != val:
                issues.append({"match": mid, "level": "warn", "issue": f"Margin says {val} wickets, deliveries give {10 - b['score'][1]}"})
        if not info.get("city"):
            issues.append({"match": mid, "level": "info", "issue": "City missing in source; taken from venue"})
        m["inns"] = [{k: v2 for k, v2 in i.items() if k != "overs"} for i in innings]
        matches.append(m)
        balls.append([i["overs"] for i in innings])
    return matches, balls, players.items, venues.items, issues


# league games each side is scheduled to play (a competition rule, not a statistic)
LEAGUE_GAMES = {2012: 16, 2013: 16}


def mark_replayed(matches):
    """A washed-out game that was later replayed must not count twice in the table.
    It shows up as both sides having one game more than the schedule allows."""
    games = collections.Counter((m["season"], t) for m in matches if m["stage"] == "League" for t in m["teams"])
    for early in matches:
        if early["stage"] != "League" or early["result"] != "no result":
            continue
        s = early["season"]
        if all(games[(s, t)] > LEAGUE_GAMES.get(s, 14) for t in early["teams"]):
            early["void"] = True
            for t in early["teams"]:
                games[(s, t)] -= 1


def abandoned_fixtures(matches):
    """League games washed out before a ball have no file. A gap in match numbers
    shows how many there were; the teams short of games show who played them.
    Anything that cannot be determined is reported, never guessed."""
    found, unresolved = [], []
    for season in sorted({m["season"] for m in matches}):
        league = [m for m in matches if m["season"] == season and m["stage"] == "League" and m["no"] and not m.get("void")]
        # while a season is still being played, a team short of games is not a washout
        if not league or not any(m["season"] == season and m["stage"] == "Final" for m in matches):
            continue
        nums = {m["no"] for m in league}
        missing = sorted(set(range(1, max(nums) + 1)) - nums)
        games = collections.Counter(t for m in league for t in m["teams"])
        full = LEAGUE_GAMES.get(season, 14)
        short = {t: full - games[t] for t in games if games[t] < full}
        if not short and not missing:
            continue
        # a washed-out final league game leaves no gap, so count games from the shortfall
        count = sum(short.values()) // 2
        if sum(short.values()) % 2 or count < len(missing):
            unresolved.append({"season": season, "missing": missing, "short": short})
            continue
        met = collections.Counter(frozenset(m["teams"]) for m in league)
        solutions = []

        def solve(left, need, acc):
            if len(solutions) > 50:
                return
            if left == 0:
                if not any(need.values()):
                    solutions.append(sorted(acc))
                return
            first = next((t for t in sorted(need) if need[t]), None)
            if first is None:
                return
            for other in sorted(need):
                if other != first and need[other]:
                    pair = tuple(sorted((first, other)))
                    need[first] -= 1; need[other] -= 1
                    # prefer pairs that have met fewer than twice
                    if met[frozenset(pair)] + acc.count(pair) < 2:
                        solve(left - 1, need, acc + [pair])
                    need[first] += 1; need[other] += 1

        solve(count, dict(short), [])
        unique = {tuple(s) for s in solutions}
        if len(unique) == 1:
            for pair in unique.pop():
                found.append({"season": season, "teams": list(pair)})
        else:
            # points only depend on how many games each team lost, which is known
            for t, n in short.items():
                for _ in range(n):
                    found.append({"season": season, "teams": [t]})
    return found, unresolved


def write_db(path, matches, balls, players, venues):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    if os.path.exists(path):
        os.remove(path)
    db = sqlite3.connect(path)
    db.executescript((ROOT / "pipeline" / "schema.sql").read_text())
    db.executemany("INSERT INTO teams VALUES (?,?)", [(k, v[0]) for k, v in TEAMS.items()])
    db.executemany("INSERT INTO players VALUES (?,?,?)", [(i, p["key"], p["name"]) for i, p in enumerate(players)])
    db.executemany("INSERT INTO venues VALUES (?,?,?)", [(i, v["name"], v["city"]) for i, v in enumerate(venues)])
    db.execute("INSERT INTO data_sources VALUES (1,'Cricsheet','https://cricsheet.org','ODC-BY 1.0',?)",
               (datetime.date.today().isoformat(),))
    for m, inns in zip(matches, balls):
        db.execute("INSERT INTO matches VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1)",
                   (m["id"], m["season"], m["date"], m["no"], m["stage"], m["venue"], m["teams"][0], m["teams"][1],
                    m["toss"][0], m["toss"][1], m["winner"], m["result"]))
        for n, overs in enumerate(inns, 1):
            meta = m["inns"][n - 1]
            db.execute("INSERT INTO innings VALUES (?,?,?,?,?,?)", (m["id"], n, meta["team"], *meta["score"]))
            seq = 0
            for over_no, row in overs:
                for b in row:
                    seq += 1
                    ex = b[4] if len(b) > 4 and b[4] else [0] * 5
                    db.execute("INSERT INTO deliveries VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                               (m["id"], n, seq, over_no, b[0], b[1], b[2], b[3], *ex))
                    for kind, out, fielders in (b[5] if len(b) > 5 and b[5] else []):
                        db.execute("INSERT INTO dismissals VALUES (?,?,?,?,?,?)",
                                   (m["id"], n, seq, WKINDS[kind], out, fielders[0] if fielders else None))
    db.commit()
    db.close()


def read_optional_csv(name):
    p = ROOT / "data" / name
    if not p.exists():
        return []
    with open(p, newline="", encoding="utf-8") as fh:
        rows = [r for r in csv.DictReader(fh) if any(r.values())]
    # every hand-added row must say where it came from
    return [r for r in rows if r.get("source")]


def dump(path, obj):
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, separators=(",", ":"), ensure_ascii=False)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("source", help="folder of Cricsheet IPL JSON files")
    ap.add_argument("--out", default=str(ROOT / "site" / "data"))
    ap.add_argument("--db", default=str(ROOT / "build" / "creasewise.db"))
    ap.add_argument("--no-model", action="store_true")
    args = ap.parse_args()

    raw = load_matches(args.source)
    matches, balls, players, venues, issues = convert(raw)
    mark_replayed(matches)
    abandoned, unresolved = abandoned_fixtures(matches)
    ids = [m["id"] for m in matches]
    for dup in [k for k, v in collections.Counter(ids).items() if v > 1]:
        issues.append({"match": dup, "level": "error", "issue": "Duplicate match id"})

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256("".join(ids).encode()).hexdigest()[:12]
    dump(out / "core.json", {
        "meta": {"source": "Cricsheet", "licence": "ODC-BY 1.0", "built": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
                 "matches": len(matches), "latest": max(m["date"] for m in matches), "version": digest},
        "teams": {k: {"name": v[0], "colour": v[1], "aliases": v[2]} for k, v in TEAMS.items()},
        "venues": venues, "players": [p["name"] for p in players],
        "pids": [p["key"] for p in players], "wkinds": WKINDS,
        "matches": matches, "abandoned": abandoned,
        "attributes": read_optional_csv("player_attributes.csv"),
        "auctions": read_optional_csv("auctions.csv"),
    })
    dump(out / "balls.json", balls)
    dump(out / "quality.json", {
        "matches": len(matches),
        "deliveries": sum(len(r) for m in balls for i in m for _, r in i),
        "players": len(players), "venues": len(venues),
        "seasons": dict(sorted(collections.Counter(m["season"] for m in matches).items())),
        "abandoned": abandoned, "unresolved": unresolved, "issues": issues,
    })
    if not args.no_model:
        sys.path.insert(0, str(ROOT / "pipeline"))
        import model
        dump(out / "model.json", model.train(matches, balls))
    if args.db:
        write_db(args.db, matches, balls, players, venues)
    errors = sum(i["level"] == "error" for i in issues)
    print(f"{len(matches)} matches, {len(players)} players, {len(venues)} venues, "
          f"{len(abandoned)} abandoned entries, {errors} errors, {len(issues)} notes, unresolved: {unresolved}")
    if errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
