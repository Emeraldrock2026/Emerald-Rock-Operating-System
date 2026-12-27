# Fixture provenance

## Microsoft Project (.mpp), committed

Copied unmodified on 27/12/2026 from the MPXJ project's own test data, `junit/data/` in https://github.com/joniles/mpxj (branch `master`,
`legacy/` for the password file). MPXJ is published under the GNU LGPL v2.1 or later; these are synthetic test files created by its
author and contain no real project or personal data. Expected values in `tests/run.py` are what MPXJ's own tests assert for them.

| File | Saved by | SHA-256 | What it proves |
| --- | --- | --- | --- |
| mpp9relations.mpp | Project 2000–2003 layout | 758c6f1e613b4bfde5c67839d9b5847f0c7d80534c5d231f17f5a786909da9fb | 5 tasks; FS, SS + 1 day, FF, SF |
| mpp12relations.mpp | Project 2007 layout | e73f7686da477d24a2eac39ff7e0834521b43e7433c5d15b6d8405eeb977684d | same, newer layout |
| mpp14relations.mpp | Project 2010 and later layout | 8f33cdb774aa090b664d90145879acc8a289057ca45a6575884eb0da9fd91f30 | same, current layout |
| mpp14duration.mpp | Project 2010+ | 1bb7752a049c05224dd1397d17273c26b1541755c2f13b70da33523506b7a705 | minute/hour/day/week/month and five elapsed units |
| mpp14task.mpp | Project 2010+ | aaef495dc99be1735de02940a6fb506573035e99de4acf0fa2ffe96344c8be4a | milestone flag, Must Start On, 45% progress |
| mpp14nulltasks.mpp | Project 2010+ | 61940c6250a357d7d899483e13931403a12af2cda5a05b62b8eddb824b291587 | blank rows, nested summaries, 7.5-hour day |
| mpp14subproject.mpp | Project 2010+ | 939f79d96cc1580c1a586cdc43b48e2493869a90516b6d7acca7cf1ed5631735 | inserted projects |
| readpassword9.mpp | Project 2000–2003 | 0b2a5e052287fe8cfea7a80f4644a3c42546318d0bb87e32187fee2951fdb9bb | password protection is refused |

## Asta Powerproject (.pp), not committed

`New_Asta.pp` (2,330,624 bytes, SHA-256 `02d889fda54cbd9ef8e5a9686e1098d39cc31d0e1e4875e694c4e755a4ff0dde`), attached to the public MPXJ issue
https://github.com/joniles/mpxj/issues/913 as `New_Asta.pp.zip` and described there by its author as a small synthetic sample with no real data.
It carries no licence, so it is used for local validation only and is not stored in this repository. To run the Asta checks, download and
unzip it and pass its path as `PLANSURE_PP_FIXTURE`; the test checks the fingerprint before using it. It is the newer SQLite layout
(Powerproject application version 170101).

Expected values were taken from the file itself with a read-only SQLite query, independently of MPXJ: the main chart ("Pine Rd - Programme")
holds 2 summary bars, 6 tasks and 3 links; the whole file holds 26 tasks, 2 milestones, 10 summaries and 18 links, most of them in a second chart.

## Not validated

No genuine sample of these was available, so the reader refuses them rather than guessing: Powerproject files in the older text layout,
password-protected Powerproject files, Microsoft Project 98 files, Microsoft Project files with status dates, resources, calendars
exceptions or baselines from a live project, and any real Emerald Rock programme.
