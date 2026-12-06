# Testing

```sh
RAW=data/raw/ipl npm test      # statistics
python3 tests/browser.py       # every page and tab, desktop and phone (needs playwright)
```

* `tests/verify.py` recounts runs, balls, sixes, wickets and overs per player straight from the raw files,
  without any pipeline code. The site's engine must agree for every player.
* Every innings scorecard must equal its summary, and batters plus extras must equal the total.
* Points and net run rate for the top four of 2022, 2023 and 2024 are checked against published tables
  (the reference figures in the test file were typed in by hand, not fetched).
* The browser and training code must build identical model inputs.
* The browser test fails on console errors, `NaN`/`undefined` text and sideways overflow.

Not covered: Safari and Firefox, screen-reader testing, and checking career figures against an official scorer.
