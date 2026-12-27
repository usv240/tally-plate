// The two reads this sponsor offers, described once. The page's assistant (site-actions.js)
// and the bridge that other sites call (bridge/bridge-actions.js) register the same
// definitions, each with its own store, so the network's instructions fit both.

const COMPONENTS = ["milk", "fruit", "vegetable", "grain", "meat_alt", "juice", "none"];

export class ActionDefinitions {
  /**
   * :param store: Returns the SponsorStore to read from.
   * :param extra: Fields to add to each definition, such as the bridge's availability.
   * :return: The claim policy read and the meal pre-check read.
   */
  static reads(store, extra = {}) {
    return [
      {
        name: "get_claim_policy",
        description:
          "Read this food program sponsor's claim policy: which month's claim is open today and when it is due, when a claim is paid if this sponsor has a date for that, the payment rates per child per meal for tier 1 and tier 2 homes, the daily maximum per child, this sponsor's own meal rules and the meal pattern's source. Changes nothing. Call it before answering about deadlines, rates or this sponsor's rules, and never state a rate or a date without it.",
        effect: "read",
        ...extra,
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        execute: () => store().policy(),
      },
      {
        name: "precheck_meal",
        description:
          "Decide whether this sponsor would pay for a meal: the federal meal pattern first, then the rules this sponsor's agreement with its homes adds. You only name the foods and their components: this tool decides. Returns wouldBePaid, the missing components, smallestFix (the one sentence to pass on), flags and which of this sponsor's rules applied. Changes nothing and records nothing. Call it for every meal before saying whether it would be paid.",
        effect: "read",
        ...extra,
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["items", "mealType"],
          properties: {
            items: {
              type: "array",
              minItems: 1,
              maxItems: 40,
              description: "Every food and drink in the meal, one entry each. Split a dish into its foods: a turkey sandwich is turkey and bread.",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["name", "component"],
                properties: {
                  name: { type: "string", minLength: 1, maxLength: 80, description: 'The food in plain words, such as "green beans".' },
                  component: {
                    type: "string",
                    enum: COMPONENTS,
                    description:
                      "The one meal component this food counts toward. Fluid milk is milk. Cheese, yogurt, eggs, beans, meat, fish and nut butter are meat_alt. Bread, rice, pasta, cereal, oatmeal, crackers and tortillas are grain. 100% juice is juice, not fruit. Water, condiments, sweets and chips are none.",
                  },
                },
              },
            },
            mealType: {
              type: "string",
              enum: ["breakfast", "lunch", "supper", "snack"],
              description: "Which meal this is.",
            },
          },
        },
        execute: (args) => store().precheckMeal(args),
      },
    ];
  }
}
