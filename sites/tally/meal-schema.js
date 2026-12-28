// The input a meal check takes, shared by the page's actions (site-actions.js) and the
// action bridge that other agent sites call (bridge/bridge-actions.js). It loads nothing
// from the page, so the bridge's hidden frame can import it.
const COMPONENTS = ["milk", "fruit", "vegetable", "grain", "meat_alt", "juice", "none"];
const MEALS = ["breakfast", "lunch", "supper", "snack"];
export const AGE_GROUPS = ["infant", "1-2", "3-5", "6-12", "13-18"];

export const ITEMS_SCHEMA = {
  type: "array",
  minItems: 1,
  maxItems: 40,
  description: "Every food and drink on the plate, one entry each, as the provider named it or as seen in their photo. Split a dish into its foods: a turkey sandwich is turkey and bread.",
  items: {
    type: "object",
    additionalProperties: false,
    required: ["name", "component"],
    properties: {
      name: {
        type: "string",
        minLength: 1,
        maxLength: 80,
        description: 'The food in plain English words, such as "green beans", also when the provider writes in another language.',
      },
      component: {
        type: "string",
        enum: COMPONENTS,
        description:
          "The one meal component this food counts toward. Fluid milk is milk. Cheese, yogurt, eggs, beans, meat, fish and nut butter are meat_alt. Bread, rice, pasta, cereal, oatmeal, crackers and tortillas are grain. 100% juice is juice, not fruit. Water, condiments, sweets and chips are none.",
      },
    },
  },
};

export const MEAL_TYPE_SCHEMA = {
  type: "string",
  enum: MEALS,
  description: "Which meal this is. Ask the provider when they have not said and the time of day does not make it plain.",
};

/** What a meal check takes: the foods, the meal and, when asked about them, the ages. */
export const CHECK_MEAL_INPUT = {
  type: "object",
  additionalProperties: false,
  required: ["items", "mealType"],
  properties: {
    items: ITEMS_SCHEMA,
    mealType: MEAL_TYPE_SCHEMA,
    ageGroups: {
      type: "array",
      maxItems: 5,
      description: "The age groups of the children who eat this meal.",
      items: { type: "string", enum: AGE_GROUPS },
    },
  },
};
