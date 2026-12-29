# Real menus, checked

No home provider or sponsor has used Tally Plate yet. So instead of a user study, I ran the menus that real child care programs publish through the same rule engine the three sites use. The rules were not changed for this. The food list was: see the last section.

```
node evals/real_menus.mjs
```

## What went in

- **34 weekly menus, 494 meals**, published on the open web by 20 programs in 12 states: AZ, CA, FL, IL, IN, MI, MT, NY, OR, WA, WI and WY. They were collected on December 29, 2026, with no logins.
- **419 meals from 16 programs that serve children:** 3 family child care homes (147 meals), 9 centers and 3 Head Start grantees.
- **75 meals from sample menus** that a state agency or a sponsor wrote for providers to copy. These are planned to comply, so they test whether the engine raises false alarms.
- Foods are copied as each program wrote them, typos included ("Grean Beans", "Cantalope"). Sources: [`evals/real-menus/sources.md`](../evals/real-menus/sources.md). Home providers are people, so their names are left out.

## How each meal was judged

- By 7 CFR 226.20 as in force today, and by the last stage of USDA's proposed rule of December 4, 2026 (docket FNA-2026-0859).
- For children aged 3 to 5.
- **With milk added** at breakfast, lunch and supper wherever a menu names none. Snacks need no milk, so none is added there. Many menus leave milk off because it comes with every meal, and leaving it out would inflate the count.
- 202 food names the food list did not read by itself were given their part by a person, in [`evals/real-menus/parts.json`](../evals/real-menus/parts.json), from USDA's crediting handbook. **Where a food could count, it was counted**, so the shortfall below is a floor. The exceptions are foods USDA names as not creditable, such as granola bars and toaster pastries.

## What came out

| | Meals | Short of a required part | Paid today, not under the proposal |
| --- | --- | --- | --- |
| Breakfasts and lunches, 16 real programs | 258 | 44 (17.1%) | 77 of 214 (36.0%) |
| Snacks, 16 real programs | 161 | 34 (21.1%) | 0 of 127 |
| All meals, 16 real programs | 419 | 78 (18.6%) | 77 of 341 (22.6%) |
| All meals, 3 family child care homes | 147 | 32 (21.8%) | 21 of 115 (18.3%) |
| Sample menus from states and sponsors | 75 | 0 | 18 of 75 (24.0%) |

- **About one breakfast or lunch in six, as planned by real programs, would not be paid as written**: 44 of 258, most often short of a grain (19) or a fruit (18).
- **Snacks look worse, 34 of 161, but read that with care.** 30 of the 34 are snacks with one food listed, nearly all from centers. A menu often lists one food where two are served, and USDA found 99.3% of home snack menus complete (SNACS-II). That is why the figure on the page leaves snacks out.
- **The sample menus raised no flag.** Not one of the 75 meals written to comply was flagged. The food list was also taught on these menus (see the last section), so this is a check, not a blind test.
- **USDA's proposal would stop payment for 23 in 100 meals that pay today** (95 of 416). 86 of those 95 are breakfasts with no meat or meat alternate: from October 2028 the proposal would need one at every breakfast. The states' own sample menus lose 24 in 100.
- **How this compares with USDA's own figures.** SNACS-II counts days on which every meal was complete, and found 78% of home menus complete for children aged 3 to 5 (Table D.20); by single meal, lunch was 82%, breakfast 96.5% and snacks 99.3%. These programs' breakfasts and lunches come out worse than that, so they are worse planned, or the engine is stricter than USDA's reviewers, or both. They are not a national estimate.

## What this does not show

- These are menus as published, not meals as served. A program may serve milk, or a fruit, that its menu leaves off.
- The programs are the ones that post menus online, mostly centers. Three homes are not a sample of 64,543 homes, and two of them supply 132 of the 147 home meals.
- Portion sizes, infant meals and state rules are not checked.

## What it changed in the product

The first run read only 196 of the 494 meals. Real menus print a serving next to the food ("Diced Peaches ½ c."), shorten words ("WW Dinner Roll", "UF Milk") and offer choices ("1% or Fat-free Milk"). The food list now reads those, and `shared/tests/foods.test.mjs` holds the names it learned from.
