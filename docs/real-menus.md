# Real menus, checked

No home provider or sponsor has used Tally Plate yet. So instead of a user study, I ran the menus that real child care programs publish through the same rule engine the three sites use, unchanged.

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
- **With milk added** at breakfast and lunch wherever a menu names none. Many menus leave milk off because it comes with every meal, and leaving it out would inflate the count.
- 202 food names the food list did not read by itself were given their part by a person, in [`evals/real-menus/parts.json`](../evals/real-menus/parts.json), from USDA's crediting handbook. **Where a food could count, it was counted**, so the shortfall below is a floor. The exceptions are foods USDA names as not creditable, such as granola bars and toaster pastries.

## What came out

| | Meals | Short of a required part | Paid today, not under the proposal |
| --- | --- | --- | --- |
| Family child care homes | 147 | 32 (21.8%) | 21 of 115 (18.3%) |
| All 16 real programs | 419 | 78 (18.6%) | 77 of 341 (22.6%) |
| Sample menus from states and sponsors | 75 | 0 | 18 of 75 (24.0%) |

- **About one meal in five, as planned by real programs, would not be paid as written.** In homes, fruit is the part most often missing (18 of 32), then grain (8). Across all programs, the commonest gaps were a snack with only one part, a breakfast with no fruit or vegetable, and a lunch with no grain.
- **No false alarms on the sample menus.** Not one of the 75 meals written to comply was flagged.
- **USDA's proposal would stop payment for about a quarter of the meals that pay today.** Of those 95 meals, 86 are breakfasts with no meat or meat alternate. From October 2028 the proposal would need one at every breakfast. This holds even for the states' own sample menus.

## What this does not show

- These are menus as published, not meals as served. A program may serve milk, or a fruit, that its menu leaves off.
- The programs are the ones that post menus online, mostly centers. Three homes are not a sample of 64,543 homes.
- Portion sizes, infant meals and state rules are not checked.

## What it changed in the product

The first run read only 196 of the 494 meals. Real menus print a serving next to the food ("Diced Peaches ½ c."), shorten words ("WW Dinner Roll", "UF Milk") and offer choices ("1% or Fat-free Milk"). The food list now reads those, and `shared/tests/foods.test.mjs` holds the names it learned from.
