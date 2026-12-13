# CreaseWise

**Live:** [devadd2105-max.github.io/Crease-Wise/](https://devadd2105-max.github.io/Crease-Wise/)

Unofficial IPL analytics built from open ball-by-ball data: every season since 2008, computed in your browser.

**It is an archive, not a live score service.** Nothing is simulated and passed off as real; hypothetical tools are labelled.

## What is in it

* **Matches:** scorecards, run progression, runs per over, partnerships, ball by ball, in-match matchups, win probability with biggest swings, and a ball-by-ball replay with projections
* **Seasons:** points table with net run rate, a time machine for any match day, cap races, leaders, season comparison
* **Teams:** history, squads, phase analysis, ground records, head to head and side-by-side comparison
* **Players:** batting, bowling and fielding, splits, grounds, matchups, chasing under pressure, a published index, similar players, comparison of up to four
* **Venues:** scoring profile, toss and chasing tendencies, comparison, optional forecast
* **Analyse:** records, a query lab with shareable links and CSV export, qualification and playoff simulator, chase what-if, score projector, toss impact, auction squad builder
* Search (`/` or `Ctrl K`), dark and light themes, watchlist, chart export to PNG and CSV, phone layout

## Run it

You need Python 3.10+ with `numpy`, and Node 20+ for tests.

```sh
curl -L -o ipl_json.zip https://cricsheet.org/downloads/ipl_json.zip
unzip -q ipl_json.zip -d data/raw/ipl
python3 pipeline/build.py data/raw/ipl     # writes site/data/ and build/creasewise.db
python3 -m http.server -d site 8000        # open http://localhost:8000
```

## Publish it

In the repository on GitHub: **Settings → Pages → Source: GitHub Actions**, then run the *Build and test* workflow
(Actions tab). It rebuilds daily and deploys only when the tests pass.

## Layout

| Path | Contents |
|---|---|
| `pipeline/` | Cricsheet files → JSON for the site and a SQLite database; win probability model |
| `site/` | Static site in plain JavaScript, no build step and no runtime dependencies |
| `site/js/engine.js` | All statistics, as pure functions |
| `tests/` | Statistics tests, independent recount, browser test |
| `docs/` | [Data sources](docs/data-sources.md), [testing](docs/testing.md), [limitations](docs/limitations.md), [roadmap](docs/roadmap.md) |

## Credits

Match data from [Cricsheet](https://cricsheet.org/), under the
[Open Data Commons Attribution License](https://opendatacommons.org/licenses/by/1-0/).
Optional forecasts from [Open-Meteo](https://open-meteo.com/) (CC BY 4.0).
Not affiliated with or endorsed by the IPL, the BCCI or any franchise.
