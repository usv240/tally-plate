# Green Gate Food Program: a sponsor's desk that AI agents can use

A website with its own assistant. Another site's agent can ask it which month is open for claims, what each meal pays, and whether it would pay for a certain lunch. It can also hand over a month's claim, which the provider checks and signs in this site's own window.

Green Gate Food Program is made up, and every page says so.

Made with the sponsor kit of Tally Plate. These are plain files: there is nothing to install and no server to run.

## Look at it on your computer

In this folder: `npx http-server . -p 8086 --cors`, then open the address it prints.

## Put it online

Any web host for plain files works, and each of these has a free plan:

- **Netlify**: drag this folder onto https://app.netlify.com/drop ([its guide](https://docs.netlify.com/deploy/create-deploys/)).
- **Cloudflare Pages**: in the dashboard, create a Pages project and drop this folder on it ([its guide](https://developers.cloudflare.com/pages/get-started/direct-upload/)).
- **GitHub Pages**: push this folder to a public repository and turn Pages on. That suits a demo or a trial, because [GitHub's rules](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) do not let Pages run a business.

`_headers` lets other sites' agents read this site's public files on the first two. GitHub Pages allows that by itself.

## Connect it to Tally Plate

Open http://127.0.0.1:8083/, go to "Connect your sponsor", and paste this site's address. From then on the provider's assistant asks Green Gate, and claims open in your window. Any agent site may read its public policy and pre-check a meal. Only Tally Plate's address may file a claim: it is named in `bridge/claim-window.js`.

## Before it takes real claims

This copy keeps claims in the browser of whoever signs them. Three functions in `js/sponsor-store.js` are where your own records go:

- `submit()` keeps a signed claim. Send it to your own server there.
- `findProvider()` looks a home up in `js/sponsor.js`. Ask your own server instead, and take the example homes out.
- `detailErrors()` checks the home, the tier and the count of meals before a claim is taken. Your server must check them again.

The page's words, dates, rules and colours are in `sponsor.json`. Build again from it to change them, or edit `js/sponsor.js`.

## Which rules belong here

List a rule only if it is in your agreement with your homes. The State agency writes that agreement or approves yours: [7 CFR 226.18(b)](https://www.ecfr.gov/current/title-7/section-226.18). USDA's optional best practices, such as serving whole fruit more often than juice, cannot be a reason to refuse payment: [memo CACFP 15-2016](https://www.cacfp.org/assets/pdf/2016.June.30_Optional_Best_Practices_to_Further_Improve_Nutrition_in_the_CACFP_Meal_Pattern+cacfp.org/).

The federal meal pattern and rates are in `shared/rulebook.mjs`, with their version and source.
