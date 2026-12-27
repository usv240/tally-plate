// Everything that makes this sponsor itself. The rest of the site is the same for every sponsor.
export const SPONSOR = {
  "name": "Green Gate Food Program",
  "short": "Green Gate",
  "slug": "green-gate",
  "place": "Asheville, North Carolina",
  "about": "A nonprofit sponsor of family child care homes in the mountains, on the federal Child and Adult Care Food Program.",
  "fictional": true,
  "reference": "GG",
  "onTimeDay": 5,
  "colors": {
    "ink": "#0a4230",
    "ground": "#dde3d3"
  },
  "mark": [
    100,
    58,
    58,
    58,
    100
  ],
  "homes": [
    {
      "number": "NC-0417",
      "home": "Maple Street Family Child Care",
      "tier": "tier_1",
      "enrolled": 6
    },
    {
      "number": "NC-0638",
      "home": "Blue Door Child Care",
      "tier": "tier_2",
      "enrolled": 5
    }
  ],
  "rules": [
    {
      "text": "A hot dog or a sausage does not count as the meat at lunch or supper. Serve chicken, fish, beans, eggs or cheese.",
      "meals": [
        "lunch",
        "supper"
      ],
      "setAside": {
        "foods": [
          "hot dogs",
          "sausages",
          "frankfurters"
        ],
        "as": "meat_alt"
      },
      "source": {
        "modelled": true,
        "from": "Southern Adirondack Child Care Network, a real sponsor in New York",
        "document": "Policies and Procedures of October 2022",
        "quote": "these meats are not recommended",
        "note": "That sponsor pays for frankfurters that are all meat. Green Gate, which is made up, goes one step further.",
        "url": "https://www.saccn.org/wp-content/uploads/2022/11/Policies-and-Procedures-10.22-Vers.-for-Web-.pdf"
      }
    }
  ],
  "example": {
    "foods": [
      {
        "name": "milk",
        "component": "milk"
      },
      {
        "name": "brown rice",
        "component": "grain"
      },
      {
        "name": "green beans",
        "component": "vegetable"
      },
      {
        "name": "orange slices",
        "component": "fruit"
      }
    ],
    "pick": "a meat",
    "choices": [
      {
        "name": "hot dogs",
        "component": "meat_alt"
      },
      {
        "name": "chicken",
        "component": "meat_alt"
      }
    ]
  }
};
