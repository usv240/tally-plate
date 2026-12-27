// Everything that makes this sponsor itself: its name, its homes, its own meal rules and its dates.
// The rest of the site is the same for every sponsor, and kit/README.md says how to make another.
export const SPONSOR = {
  name: "Wren Hill Food Program",
  short: "Wren Hill",
  slug: "wren-hill",
  place: "Durham, North Carolina",
  about: "A nonprofit sponsor of family child care homes on the federal Child and Adult Care Food Program.",

  // A made-up sponsor says so on its page, in its window and to every agent that asks.
  fictional: true,

  // Claim references start with this: WH-2026-11-0001.
  reference: "WH",

  // A day of the month, such as 5: a claim that arrives after it is paid a month later. Null when
  // the sponsor pays every claim that arrives by the due date together.
  onTimeDay: null,

  // The homes to try the desk with. A real sponsor keeps its homes on its own server.
  homes: [
    { number: "NC-0417", home: "Maple Street Family Child Care", tier: "tier_1", enrolled: 6 },
    { number: "NC-0522", home: "Sunrise Lane Home Care", tier: "tier_2", enrolled: 5 },
  ],

  // Rules this sponsor's agreement with its homes adds to the federal meal pattern. The State agency
  // writes or approves that agreement (7 CFR 226.18(b)). Each rule names the meals it covers and what
  // it sets aside: one component, or foods by name. The meal is then judged again without them.
  // A rule's source names the real sponsor whose published manual it comes from. A rule with none is
  // made up, and the page says so under it.
  rules: [
    {
      text: "Shop-bought chicken nuggets, fish sticks and meatballs count as the meat only with a CN label on file. Without one, serve chicken, fish, beans, eggs or cheese.",
      meals: ["breakfast", "lunch", "supper", "snack"],
      setAside: { foods: ["chicken nuggets", "nuggets", "fish sticks", "meatballs"], as: "meat_alt" },
      source: {
        from: "Western Dairyland Child Care Partnership, a real sponsor in Wisconsin",
        document: "Provider Manual, updated September 2025",
        quote: "these items cannot be claimed as a reimbursable component",
        note: "A CN label is the Child Nutrition label on a package. It says how much meat the food holds. This demo desk has no labels on file.",
        url: "https://www.childcarepartnership.org/tools-data/documents/cacfp-provider-manual-updated-9-2025.pdf",
      },
    },
    {
      text: "Juice does not count as the fruit or the vegetable at lunch or supper. Serve whole or cut fruit or a vegetable.",
      meals: ["lunch", "supper"],
      setAside: { component: "juice" },
      note: "It shows a sponsor going past the federal pattern. No sponsor's manual we read has this rule.",
    },
  ],

  // The lunch this page tries: four parts, and two choices for the fifth.
  example: {
    foods: [
      { name: "milk", component: "milk" },
      { name: "brown rice", component: "grain" },
      { name: "green beans", component: "vegetable" },
      { name: "orange slices", component: "fruit" },
    ],
    pick: "a meat",
    choices: [
      { name: "chicken nuggets", component: "meat_alt" },
      { name: "baked chicken", component: "meat_alt" },
    ],
  },
};
