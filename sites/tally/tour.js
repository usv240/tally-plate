// A short walk through the whole idea, in two ways. The guided tour goes one step at a time, at the
// visitor's own pace. The demo plays itself, and any touch of the page pauses it. In both, while a
// card waits for an answer, or the agents are at work, the next step waits too. Neither one ever
// answers a card: that yes belongs to the visitor.
import { money } from "./format.js";
import { PRESETS } from "./shared/menu.mjs";
import { SponsorLink } from "./sponsor-link.js";
import { askAssistant } from "./ui/ui.js";

const SHORT_LUNCH = ["milk", "chicken", "brown rice", "green beans"];
const show = (selector) => document.querySelector(selector).scrollIntoView();

export class Tour {
  static at = 0;
  static working = false;
  static running = false;
  static playing = false;
  static paused = false;

  /** :param page: {hero(foods), menu, attacks}: how the tour moves the page. */
  static start(page) {
    const [short, paid, argue, claim, sponsor, menu, attacks, ledger] = Tour.TOUR = [
      {
        title: "A lunch, one food short",
        text: "Four of the five parts are on the plate. The program pays for a lunch once the fifth is there.",
        next: "Add the fruit",
        run: () => page.hero(SHORT_LUNCH),
      },
      {
        title: "Orange slices complete it",
        text: "The strike goes through and the lunch is paid. Plain code decided that, as it decides every answer here.",
        next: "Let two agents argue",
        run: () => page.hero([...SHORT_LUNCH, "orange slices"]),
      },
      {
        title: "Two agents, two sites, one plate",
        text: () => {
          const { food, known } = SponsorLink.disputed();
          return `${food} passes the federal rules, and ${known ? "this sponsor’s agreement adds" : "a sponsor’s agreement can add"} a rule. A card asks you before the sponsor’s site is contacted. Press Allow.`;
        },
        done: "The conclusion is in the chat. Where two rules differ, the stricter one decides.",
        next: "File last month’s claim",
        run: () => askAssistant(`Argue both sides: lunch of ${SponsorLink.disputed().foods}.`),
      },
      {
        title: "File the month",
        text: "Allow the card, then open the sponsor’s window. Type NC-0417 and any name, and the reference comes back to the chat.",
        next: "Try another sponsor",
        run: () => askAssistant("File last month's claim with my sponsor."),
      },
      {
        title: "Another sponsor, another rule",
        text: "Homes file through many different sponsors. Connect Green Gate, or paste the address of another sponsor’s desk, and the agents ask that one from then on.",
        next: "Look ahead to 2028",
        // Green Gate's panel is on the right, so the box moves to the left. On a phone it is the second one down.
        left: true,
        run: () => show(matchMedia("(max-width: 900px)").matches ? "#programs > :nth-child(2)" : "#your-sponsor"),
      },
      {
        title: "The same menu, under coming rules",
        text: () => `USDA has proposed new rules. From October 2028 this week would pay ${money(-page.menu.compared[2].change)} less, and one more food at breakfast would earn it back.`,
        next: "Try to break it",
        // The bars this step is about are on the right, so the box moves to the left.
        left: true,
        run: () => {
          page.menu.show(PRESETS[0]);
          page.menu.judgeBy("proposed_2028");
          // On a phone the bars are a screen below the heading, so go straight to them.
          show(matchMedia("(max-width: 900px)").matches ? "#judge-heading" : "#menu");
        },
      },
      {
        title: "Ten attacks on this page",
        text: "Each one runs against the real code. Every attack it stops adds a stroke.",
        next: "See what left this page",
        run: () => {
          show("#break");
          return page.attacks.runAll();
        },
      },
      {
        title: "What the other sites got",
        text: "Foods, counts and a total. The children’s names are still here. Once the claim is filed, the sponsor’s page lists it.",
        next: "Finish",
        run: () => show("#ledger"),
      },
    ];
    const turn = {
      title: "The signature is yours",
      text: "The month’s claim is ready. The assistant can send it to the sponsor, and you sign it in the sponsor’s own window.",
      next: "File last month’s claim",
      stay: true,
      run: () => show("#file"),
    };
    Tour.DEMO = [short, paid, menu, attacks, argue, ledger, turn, { ...claim, stay: true, next: "Finish" }];
    Tour.STEPS = Tour.TOUR;
    document.querySelector("#start-tour").addEventListener("click", (event) => Tour.begin(Tour.TOUR, event.currentTarget));
    document.querySelector("#run-demo").addEventListener("click", (event) => Tour.begin(Tour.DEMO, event.currentTarget));
    document.querySelector("#tour-pause").addEventListener("click", () => Tour.pause(!Tour.paused));
    // A visitor who scrolls or presses something is reading or trying it, so the demo waits for them.
    for (const kind of ["wheel", "touchmove", "pointerdown"]) {
      document.addEventListener(kind, ({ target }) => {
        if (Tour.playing && !Tour.card() && !target.closest?.("#tour, #run-demo")) Tour.pause(true);
      }, { passive: true });
    }
    // The judges' page links here, to a demo that starts by itself.
    if (location.hash === "#demo") Tour.begin(Tour.DEMO, document.querySelector("#run-demo"));
    document.querySelector("#tour-next").addEventListener("click", () => Tour.show(Tour.at + 1));
    document.querySelector("#tour-end").addEventListener("click", Tour.end);
  }

  static begin(steps, from) {
    Tour.STEPS = steps;
    Tour.from = from;
    Tour.playing = steps === Tour.DEMO;
    Tour.pause(false);
    Tour.show(0);
  }

  static pause(paused) {
    Tour.paused = paused;
    const button = document.querySelector("#tour-pause");
    button.textContent = paused ? "Play" : "Pause";
    Tour.hold();
  }

  static card() {
    return document.querySelector("#ns-msgs .ns-consent-actions");
  }

  /** Time to read the step, once nothing is waiting or at work. */
  static schedule(held) {
    clearTimeout(Tour.timer);
    const step = Tour.STEPS[Tour.at];
    document.querySelector("#tour-pause").hidden = !Tour.playing || Boolean(step.stay);
    if (!Tour.playing || Tour.paused || held || step.stay) return;
    const words = document.querySelector("#tour-text").textContent;
    Tour.timer = setTimeout(() => Tour.show(Tour.at + 1), 2500 + words.length * 45);
  }

  /** Follow the assistant: whether it is answering, and whether a card waits in its chat. */
  static watch() {
    const trace = window.__nsweb?.trace;
    if (Tour.watching || !trace) return;
    Tour.watching = true;
    trace.addEventListener("event", ({ detail }) => {
      if (detail.kind !== "run") return;
      Tour.working = detail.phase === "start";
      const { done } = Tour.STEPS[Tour.at];
      if (!Tour.working && done) document.querySelector("#tour-text").textContent = done;
      Tour.hold();
    });
    new MutationObserver(Tour.hold).observe(document.querySelector("#agent-app"), { childList: true, subtree: true });
  }

  static hold() {
    if (document.querySelector("#tour").hidden) return;
    const next = document.querySelector("#tour-next");
    const card = Tour.card();
    const step = Tour.STEPS[Tour.at];
    const held = Boolean(card) || Tour.working || Tour.running;
    next.disabled = held;
    const words = card ? "Answer the card first" : Tour.working ? "The agents are at work" : Tour.running ? "Running" : Tour.playing && !step.stay ? "Next" : step.next;
    if (next.textContent !== words) next.textContent = words;
    // The page's focus may be up on the button that started this, so bring the card into sight here.
    if (card && card !== Tour.seen) card.scrollIntoView({ block: "center" });
    Tour.seen = card;
    // The chat changes many times a second while it answers. Only a change of state moves the clock.
    const state = [Tour.at, held, Tour.paused, Tour.playing].join();
    if (state === Tour.state) return;
    Tour.state = state;
    Tour.schedule(held);
  }

  static show(at) {
    const step = Tour.STEPS[at];
    if (!step) {
      Tour.end();
      return;
    }
    Tour.at = at;
    Tour.watch();
    const box = document.querySelector("#tour");
    box.classList.toggle("left", Boolean(step.left));
    box.hidden = false;
    const ran = step.run();
    // Something that takes a while, such as the ten attacks, holds the next step until it is over.
    Tour.running = ran instanceof Promise;
    if (Tour.running) {
      ran.finally(() => {
        if (Tour.at !== at) return;
        Tour.running = false;
        Tour.hold();
      });
    }
    document.querySelector("#tour-count").textContent = `${at + 1} of ${Tour.STEPS.length}`;
    document.querySelector("#tour-title").textContent = step.title;
    document.querySelector("#tour-text").textContent = typeof step.text === "function" ? step.text() : step.text;
    Tour.hold();
  }

  static end() {
    clearTimeout(Tour.timer);
    Tour.playing = false;
    Tour.running = false;
    Tour.state = null;
    document.querySelector("#tour").hidden = true;
    Tour.from.focus({ preventScroll: true });
  }
}
