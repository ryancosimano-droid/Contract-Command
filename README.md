# Contract Command

A free website for finding government requests, checking suppliers and working out the money before you quote.

Open it: https://ryancosimano-droid.github.io/Contract-Command/

## Your data
- What you type stays in your own browser. It isn't sent to this repository.
- Download a backup in Settings after each session. Backups from the first version still restore.
- This repository is public. Never add quotes, tax numbers, bank details, passwords or API keys to it.

## Request list
A free GitHub Action runs `scripts/update_opportunities.py` daily. It reads the public SAM.gov data file, so it needs no API key. To run it by hand, open the Actions tab, choose **Update government requests**, then **Run workflow**.

## Files
| Path | Purpose |
| --- | --- |
| `js/core.js` | Money, dates, cash flow, scoring and saved-data upgrades |
| `js/safety.js` | The financial safety policy, the decision on each deal and payment comparisons |
| `js/flow.js`, `js/steps.js` | Proof checks, submission and order reviews, next steps and the daily briefing |
| `js/talk.js`, `js/sim.js` | Message templates, supplier answers and practice calls |
| `js/ui.js`, `js/views.js`, `js/command.js`, `js/protect.js`, `js/actions.js` | Pages and buttons |
| `js/learn.js`, `js/start.js`, `js/research.js` | Lessons, setup steps, rules and researched deals |
| `js/docs.js` | Word, Excel, CSV and locked backups |

## Test
```bash
node --test tests/core.test.js tests/deal.test.js tests/safety.test.js
python3 -m http.server 8123 --directory ..
BASE=http://localhost:8123/Contract-Command/ node tests/app.test.js
```
See `IMPLEMENTATION.md` for what is finished.
