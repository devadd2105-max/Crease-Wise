# Data sources

| Source | Used for | Terms |
|---|---|---|
| [Cricsheet](https://cricsheet.org/) `ipl_json.zip` | Matches, deliveries, players, results | ODC-BY 1.0, attribute |
| [Open-Meteo](https://open-meteo.com/) | Forecast near a ground, only when the visitor asks | CC BY 4.0, free tier is for non-commercial use |
| ESPNcricinfo Statsguru | A link for manual cross-checking | Nothing is fetched or copied; ESPN's owner restricts scraping and copying |
| Cricbuzz stats | A link for manual cross-checking | Link only; terms not reviewed |
| Franchise websites | "Official site" link on eight team pages | Link only, no content taken. RCB, CSK, GT and PBKS terms restrict copying or reuse; DC's restriction was seen only in a search excerpt. MI and KKR require written permission even to link, so they are not linked. No linking restriction was found for CSK, RCB, GT, PBKS or LSG. The DC and RR linking clauses could not be read, and no terms page was found for SRH |

## What the pipeline does

* Players are identified by Cricsheet register ids, so spelling changes do not split a career.
* Renamed franchises and grounds are merged.
* Super overs are excluded.
* A replayed match is flagged and left out of the league table.
* Washed-out league games have no file. In completed seasons they are inferred from teams' shortfall of games.
* Each build checks run totals, wicket counts, winning margins and duplicate ids. Errors fail the build; notes are shown on the Data and methods page.

## Win probability

Logistic regression, one per innings (`pipeline/model.py`). The last three seasons are held out from fitting.
Version 1.1 measures chases against the typical score of the previous two seasons. That change was prompted by an
implausible jump in the 2026 final, so held-out scores are not a completely blind trial.
It ignores who is batting and bowling, the ground, weather and substitutions.
