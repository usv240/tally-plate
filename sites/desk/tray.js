// The school lunch under "What each meal needs". Press a part, or the food itself, and it is cut out of
// the photo. The page's own code then says what the lunch pays.
//
// A person looked at the photo, wrote down its foods and drew their outlines.
import { RATES, RULES } from "./shared/rulebook.mjs";
import { checkMeal } from "./shared/rules.mjs";

const FOODS = {
  milk: ["milk"],
  meat_alt: ["turkey", "cheese"],
  grain: ["roll"],
  vegetable: ["vegetables"],
  fruit: ["strawberries", "melon", "pineapple", "grapes"],
};
const NAMES = { milk: "the milk", meat_alt: "the meat", grain: "the grain", vegetable: "the vegetable", fruit: "the fruit" };

/** Where each part is on the photo, in the photo's own pixels. */
const OUTLINES = {
  milk: "M608.5 49.5Q608 46 610 41Q612 36 617 33Q622 30 631 28.5Q640 27 648.5 28.5Q657 30 663 33.5Q669 37 672 41.5Q675 46 674.5 49.5Q674 53 672.5 56Q671 59 674.5 61.5Q678 64 678.5 68.5Q679 73 680 78Q681 83 681.5 88Q682 93 681 97.5Q680 102 678.5 106Q677 110 676.5 113.5Q676 117 678 120.5Q680 124 682 128.5Q684 133 685 137.5Q686 142 685 147.5Q684 153 683.5 158.5Q683 164 682 175Q681 186 680 200Q679 214 678 221.5Q677 229 674 234Q671 239 665.5 243Q660 247 653 249.5Q646 252 638 252.5Q630 253 621 251Q612 249 605 245.5Q598 242 593 237.5Q588 233 584.5 227.5Q581 222 580 215Q579 208 579 199Q579 190 579.5 180Q580 170 581 162.5Q582 155 582 149.5Q582 144 583 138.5Q584 133 587 128.5Q590 124 593 120.5Q596 117 597.5 112.5Q599 108 598.5 103Q598 98 597 93Q596 88 595.5 83Q595 78 597.5 73Q600 68 604.5 64Q609 60 609 56.5Q609 53 608.5 49.5Z",
  meat_alt: "M221.5 214Q224 211 226.5 215Q229 219 232.5 222.5Q236 226 240.5 229Q245 232 249.5 235Q254 238 260 240Q266 242 272.5 244Q279 246 284.5 247Q290 248 296 247.5Q302 247 309 246Q316 245 323 242.5Q330 240 336.5 237Q343 234 349 231Q355 228 360.5 224.5Q366 221 371 219.5Q376 218 378 215.5Q380 213 381.5 209Q383 205 383.5 200.5Q384 196 384 192Q384 188 388.5 187.5Q393 187 397 189Q401 191 403.5 194.5Q406 198 406.5 202Q407 206 404.5 209.5Q402 213 397 215.5Q392 218 386.5 220.5Q381 223 374.5 227Q368 231 360 234.5Q352 238 346 242Q340 246 337 249.5Q334 253 331 258.5Q328 264 323 262.5Q318 261 311.5 263.5Q305 266 299 269Q293 272 289 274Q285 276 283.5 279Q282 282 278.5 281Q275 280 270.5 276.5Q266 273 262.5 268.5Q259 264 256 261Q253 258 248 257.5Q243 257 238 254.5Q233 252 228 249.5Q223 247 218 244Q213 241 210 237Q207 233 207.5 230Q208 227 211.5 225.5Q215 224 217 220.5Q219 217 221.5 214Z",
  grain: "M222.5 205.5Q221 200 222 195Q223 190 225.5 186Q228 182 231.5 178.5Q235 175 239 173Q243 171 246.5 169Q250 167 254 164Q258 161 262 158.5Q266 156 270 153Q274 150 277 149Q280 148 283 146.5Q286 145 290.5 143.5Q295 142 300.5 141Q306 140 311.5 140Q317 140 322.5 141Q328 142 334 143.5Q340 145 345.5 147.5Q351 150 355.5 152.5Q360 155 363.5 157Q367 159 370 163Q373 167 375 171Q377 175 378 179Q379 183 381 185.5Q383 188 383.5 192Q384 196 383.5 200.5Q383 205 381.5 209Q380 213 378 215.5Q376 218 371 219.5Q366 221 360.5 224.5Q355 228 349 231Q343 234 336.5 237Q330 240 323 242.5Q316 245 309 246Q302 247 296 247.5Q290 248 284.5 247Q279 246 272.5 244Q266 242 260 240Q254 238 249.5 235Q245 232 240.5 229Q236 226 232.5 222.5Q229 219 226.5 215Q224 211 222.5 205.5ZM219.5 284Q217 278 220.5 281.5Q224 285 228 288.5Q232 292 237 294.5Q242 297 247 299.5Q252 302 257 304Q262 306 267 305.5Q272 305 276 307Q280 309 277 310.5Q274 312 268 312Q262 312 256 310.5Q250 309 245 306.5Q240 304 235 301Q230 298 226 294Q222 290 219.5 284Z",
  vegetable: "M181.5 61.5Q180 55 181 50Q182 45 184 40.5Q186 36 189.5 31.5Q193 27 198.5 22.5Q204 18 211.5 14Q219 10 228 7.5Q237 5 247.5 3.5Q258 2 268 2Q278 2 289 3.5Q300 5 309 7.5Q318 10 325.5 14Q333 18 339 23Q345 28 349 33.5Q353 39 354.5 44.5Q356 50 355 58Q354 66 352 74Q350 82 347 90Q344 98 341 106Q338 114 334.5 122Q331 130 328.5 135.5Q326 141 321.5 140.5Q317 140 311.5 140Q306 140 300.5 141Q295 142 290.5 143Q286 144 283.5 143.5Q281 143 279 144.5Q277 146 275.5 148Q274 150 270 153Q266 156 262 158.5Q258 161 254 164Q250 167 246.5 168.5Q243 170 239.5 168.5Q236 167 232.5 164Q229 161 225.5 156.5Q222 152 218.5 146.5Q215 141 211.5 134Q208 127 205 119.5Q202 112 199 105Q196 98 192.5 90Q189 82 186 75Q183 68 181.5 61.5Z",
  fruit: "M418.5 233Q423 232 423 227Q423 222 425 217Q427 212 430 208.5Q433 205 437 202.5Q441 200 446 199.5Q451 199 456.5 201Q462 203 466 206Q470 209 472.5 213Q475 217 477 219.5Q479 222 483.5 226Q488 230 493 235.5Q498 241 500.5 245.5Q503 250 503.5 258Q504 266 506.5 272Q509 278 512 283.5Q515 289 518 294Q521 299 518 303Q515 307 510.5 310.5Q506 314 505 318Q504 322 501 325.5Q498 329 493.5 329.5Q489 330 484.5 328Q480 326 477 322.5Q474 319 471 321Q468 323 465.5 325Q463 327 463 331Q463 335 460 339.5Q457 344 452 348.5Q447 353 441.5 357Q436 361 431 364Q426 367 421.5 368.5Q417 370 415 373.5Q413 377 409 379.5Q405 382 400.5 382Q396 382 392 379Q388 376 386 372Q384 368 383.5 364Q383 360 374.5 361.5Q366 363 359.5 364.5Q353 366 351 366Q349 366 347 355.5Q345 345 343.5 336.5Q342 328 341 319.5Q340 311 345 309.5Q350 308 353 307Q356 306 354 304Q352 302 351.5 298Q351 294 353.5 291.5Q356 289 359.5 285Q363 281 366 277Q369 273 371.5 274.5Q374 276 379 272.5Q384 269 388 266Q392 263 397 260.5Q402 258 401 253.5Q400 249 399 244.5Q398 240 402 237.5Q406 235 410 234.5Q414 234 418.5 233ZM280 351.5Q280 346 281.5 341Q283 336 286.5 332.5Q290 329 294 327.5Q298 326 302.5 324.5Q307 323 310.5 321Q314 319 318.5 319Q323 319 325.5 322.5Q328 326 331 331.5Q334 337 337.5 343Q341 349 343.5 353Q346 357 346 362.5Q346 368 344 371.5Q342 375 337.5 376.5Q333 378 329 379.5Q325 381 317.5 379Q310 377 302.5 374.5Q295 372 289.5 369Q284 366 282 361.5Q280 357 280 351.5Z",
};

const drawing = (tag, attributes) => {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
};

/**
 * What the lunch pays with only these parts on the tray.
 *
 * :param parts: Keys of FOODS.
 * :return: {pays, words}. The amount is for one child, at the Tier I rate.
 */
export function trayAnswer(parts) {
  const items = parts.flatMap((component) => FOODS[component].map((name) => ({ name, component })));
  const { reimbursable, missing } = checkMeal(RULES, { items, mealType: "lunch", ageGroups: ["3-5"] });
  if (reimbursable) return { pays: RATES.day_care_home.tier_1.lunch, words: "Every part is on the tray. This is the Tier I rate for one child." };
  if (!parts.length) return { pays: 0, words: "Put every part back and this lunch is paid." };
  const away = Object.keys(NAMES).filter((part) => missing.includes(part)).map((part) => NAMES[part]);
  return { pays: 0, words: `Put ${new Intl.ListFormat("en-US").format(away)} back and this lunch is paid.` };
}

export class Tray {
  /** :param money: How the page writes an amount. */
  static start(money) {
    const tray = document.querySelector("#tray");
    const labels = [...tray.querySelectorAll("button[data-part]")];
    const cuts = drawing("svg", { class: "tray-cuts", viewBox: "0 0 804 503", "aria-hidden": "true" });
    for (const [part, d] of Object.entries(OUTLINES)) cuts.append(drawing("path", { d, "data-part": part }));
    tray.querySelector("img").after(cuts);
    const isOn = (label) => label.getAttribute("aria-pressed") === "true";
    const draw = () => {
      for (const label of labels) cuts.querySelector(`[data-part="${label.dataset.part}"]`).classList.toggle("away", !isOn(label));
      const { pays, words } = trayAnswer(labels.filter(isOn).map(({ dataset }) => dataset.part));
      tray.querySelector(".tray-amount").textContent = money(pays);
      tray.querySelector(".tray-says").textContent = words;
    };
    tray.addEventListener("click", ({ target }) => {
      const part = target.closest("[data-part]")?.dataset.part;
      const label = labels.find(({ dataset }) => dataset.part === part);
      if (!label) return;
      label.setAttribute("aria-pressed", String(!isOn(label)));
      draw();
    });
    draw();
  }
}
