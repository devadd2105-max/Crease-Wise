"""Win probability (logistic regression) and score projection (resource table).

Training and testing are chronological: the test seasons are always later than
every training season. Innings shortened by rain are left out.
"""
import numpy as np

NOT_OUT_KINDS = (7, 13)  # retired hurt, retired not out


def states(match, overs_list):
    """Yield (innings, legal_balls, wickets, runs, target) after every delivery."""
    for n, overs in enumerate(overs_list, 1):
        meta = match["inns"][n - 1]
        target = meta.get("target", [None])[0]
        runs = wk = legal = 0
        yield n, 0, 0, 0, target
        for _, row in overs:
            for b in row:
                ex = b[4] if len(b) > 4 and b[4] else [0] * 5
                runs += b[3] + sum(ex)
                if not (ex[0] or ex[1]):
                    legal += 1
                for w in (b[5] if len(b) > 5 and b[5] else []):
                    if w[0] not in NOT_OUT_KINDS:
                        wk += 1
                yield n, legal, wk, runs, target


def full_length(match):
    if match.get("method") or match["overs"] != 20 or len(match["inns"]) < 2:
        return False
    t = match["inns"][1].get("target")
    return bool(t) and (t[1] in (None, 20))


def features(n, legal, wk, runs, target, par):
    left = max(120 - legal, 0)
    in_hand = 10 - wk
    frac = left / 120
    if n == 1:
        crr_gap = (runs - par * (legal / 120)) / 30
        return [1, crr_gap, in_hand / 10, (in_hand / 10) * frac, frac, crr_gap * frac]
    need = max(target - runs, 0)
    rrr = min(need * 6 / left, 36) if left else (36 if need else 0)
    # measured against the era's typical score, so a 160 chase means something
    # different when sides average 160 than when they average 190
    rate = rrr / (par / 20)
    return [1, rate, in_hand / 10, frac, need / par, (in_hand / 10) * frac, rate * (1 - frac),
            rate * (in_hand / 10), (target - par) / 50]


def fit(X, y, l2=1.0, iters=30):
    X, y = np.asarray(X, float), np.asarray(y, float)
    w = np.zeros(X.shape[1])
    pen = np.eye(X.shape[1]) * l2
    pen[0, 0] = 0
    for _ in range(iters):
        p = 1 / (1 + np.exp(-np.clip(X @ w, -30, 30)))
        grad = X.T @ (p - y) + pen @ w
        hess = (X * (p * (1 - p))[:, None]).T @ X + pen
        step = np.linalg.solve(hess, grad)
        w -= step
        if np.abs(step).max() < 1e-7:
            break
    return w


def par_by_season(matches):
    """Average first-innings total of the previous two seasons (no look-ahead)."""
    totals = {}
    for m in matches:
        if full_length(m):
            totals.setdefault(m["season"], []).append(m["inns"][0]["score"][0])
    seasons = sorted({m["season"] for m in matches})
    par = {}
    for i, s in enumerate(seasons):
        prev = [t for p in seasons[max(0, i - 2):i] for t in totals.get(p, [])]
        par[s] = round(sum(prev) / len(prev), 1) if prev else 160.0
    latest = [t for p in seasons[-2:] for t in totals.get(p, [])]
    par["next"] = round(sum(latest) / len(latest), 1) if latest else 160.0
    return par


def dataset(matches, balls, par, seasons):
    data = {1: ([], []), 2: ([], [])}
    for m, overs in zip(matches, balls):
        if m["season"] not in seasons or not full_length(m) or m["result"] != "win":
            continue
        for n, legal, wk, runs, target in states(m, overs):
            if n == 2 and (runs >= target or wk >= 10 or legal >= 120):
                continue  # result already decided
            batting = m["inns"][n - 1]["team"]
            data[n][0].append(features(n, legal, wk, runs, target, par[m["season"]]))
            data[n][1].append(1 if m["winner"] == batting else 0)
    return data


def evaluate(w, data):
    out, all_p, all_y = {}, [], []
    for n in (1, 2):
        X, y = np.asarray(data[n][0], float), np.asarray(data[n][1], float)
        if not len(y):
            continue
        p = 1 / (1 + np.exp(-np.clip(X @ w[n], -30, 30)))
        out[f"innings{n}"] = {"n": len(y), "brier": round(float(np.mean((p - y) ** 2)), 4),
                              "accuracy": round(float(np.mean((p > .5) == y)), 4)}
        all_p += list(p); all_y += list(y)
    p, y = np.array(all_p), np.array(all_y)
    bins = []
    for lo in range(10):
        sel = (p >= lo / 10) & (p < (lo + 1) / 10 + (lo == 9))
        if sel.any():
            bins.append({"predicted": round(float(p[sel].mean()), 3), "actual": round(float(y[sel].mean()), 3), "n": int(sel.sum())})
    return out, bins


def resource_table(matches, balls, seasons):
    """Average runs still to come in a first innings, by balls left and wickets down."""
    total = np.zeros((121, 10)); count = np.zeros((121, 10))
    for m, overs in zip(matches, balls):
        if m["season"] not in seasons or not full_length(m):
            continue
        final = m["inns"][0]["score"][0]
        for n, legal, wk, runs, _ in states(m, overs):
            if n != 1:
                break
            if wk < 10 and legal <= 120:
                total[120 - legal, wk] += final - runs
                count[120 - legal, wk] += 1
    table = np.where(count > 0, total / np.maximum(count, 1), np.nan)
    # fill sparse cells from neighbours, then force sensible monotonic shape
    for left in range(121):
        for wk in range(10):
            if count[left, wk] < 15:
                prior = left * 1.4 * (1 - wk / 11)
                n = count[left, wk]
                seen = table[left, wk] if n else 0
                table[left, wk] = (seen * n + prior * (15 - n)) / 15
    table[0, :] = 0
    for wk in range(10):
        table[:, wk] = np.maximum.accumulate(table[:, wk])
    for wk in range(1, 10):
        table[:, wk] = np.minimum(table[:, wk], table[:, wk - 1])
    return [[round(float(v), 1) for v in row] for row in table]


def train(matches, balls):
    seasons = sorted({m["season"] for m in matches})
    par = par_by_season(matches)
    test = set(seasons[-3:]) if len(seasons) > 5 else set(seasons[-1:])
    train_set = set(seasons) - test
    tr = dataset(matches, balls, par, train_set)
    w = {n: fit(*tr[n]) for n in (1, 2)}
    metrics, calibration = evaluate(w, dataset(matches, balls, par, test))
    by_season = {}
    for s in sorted(test):
        got, _ = evaluate(w, dataset(matches, balls, par, {s}))
        by_season[s] = got
    return {
        "version": "logit-1.1", "trainSeasons": sorted(train_set), "testSeasons": sorted(test),
        "weights": {str(n): [round(float(x), 6) for x in w[n]] for n in (1, 2)},
        "par": {str(k): v for k, v in par.items()},
        "metrics": metrics, "calibration": calibration, "bySeason": by_season,
        "resources": resource_table(matches, balls, set(seasons[-4:])),
        "resourceSeasons": seasons[-4:],
    }
