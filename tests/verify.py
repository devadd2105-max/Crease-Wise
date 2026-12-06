"""Independent recount straight from the raw Cricsheet files, using none of the pipeline code."""
import collections, json, sys
from pathlib import Path

BOWLER = {"bowled", "caught", "lbw", "stumped", "caught and bowled", "hit wicket"}
runs, balls, wkts, conceded, bowled, sixes = (collections.Counter() for _ in range(6))
for f in Path(sys.argv[1]).glob("*.json"):
    d = json.loads(f.read_text())
    reg = d["info"]["registry"]["people"]
    for inn in d.get("innings", []):
        if inn.get("super_over"):
            continue
        for over in inn.get("overs", []):
            for b in over["deliveries"]:
                ex = b.get("extras", {})
                bat, bow = reg[b["batter"]], reg[b["bowler"]]
                runs[bat] += b["runs"]["batter"]
                balls[bat] += "wides" not in ex
                sixes[bat] += b["runs"]["batter"] == 6 and not b["runs"].get("non_boundary")
                conceded[bow] += b["runs"]["batter"] + ex.get("wides", 0) + ex.get("noballs", 0)
                bowled[bow] += "wides" not in ex and "noballs" not in ex
                wkts[bow] += sum(w["kind"] in BOWLER for w in b.get("wickets", []))
keys = set(runs) | set(conceded)
print(json.dumps({k: [runs[k], balls[k], sixes[k], wkts[k], conceded[k], bowled[k]] for k in keys}))
