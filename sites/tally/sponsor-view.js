// "Connect your sponsor": a panel for each sponsor, in the sponsor's own two colors and with the
// strokes of its mark, and a form for any other one. What connecting does is in sponsor-link.js.
import { App } from "./script.js";
import { SponsorLink } from "./sponsor-link.js";
import { askAssistant, el } from "./ui/ui.js";

/** For a sponsor whose site names no colors, or none that can be read. */
const PLAIN = { ink: "#062b8a", ground: "#e6dbc7", mark: [60, 60, 60, 60, 60] };
const find = (selector) => document.querySelector(selector);

export class SponsorView {
  /** The panels on the page, by the sponsor's address. */
  static panels = new Map();
  /** The last sponsor the visitor typed in, kept in view until the page closes. */
  static typed = null;

  static start() {
    find("#sponsor-form").addEventListener("submit", SponsorView.onType);
    App.page.subscribe(SponsorView.draw);
    SponsorView.draw();
  }

  /** Go back to the sponsors this page knows. */
  static forget() {
    SponsorView.typed = null;
  }

  static draw() {
    const now = App.page.sponsor;
    if (!SponsorLink.KNOWN.some((one) => one.page === now.page)) SponsorView.typed = now;
    const shown = [...SponsorLink.KNOWN, SponsorView.typed].filter(Boolean);
    for (const [page, { box }] of SponsorView.panels) {
      if (shown.some((one) => one.page === page)) continue;
      box.remove();
      SponsorView.panels.delete(page);
    }
    for (const sponsor of shown) {
      if (!SponsorView.panels.has(sponsor.page)) {
        SponsorView.panels.set(sponsor.page, SponsorView.build(sponsor));
        find("#programs").append(SponsorView.panels.get(sponsor.page).box);
      }
      const { box, connect, connected, note } = SponsorView.panels.get(sponsor.page);
      const on = sponsor.page === now.page;
      box.classList.toggle("on", on);
      connect.hidden = on;
      connected.hidden = !on;
      if (on) note.textContent = "";
    }
  }

  /** One sponsor's panel. Everything in it that came from another site is set as text. */
  static build(sponsor) {
    const { name, page, title, place, rule, look } = sponsor;
    const { ink, ground, mark } = look ?? PLAIN;
    const box = el("li", undefined, "program");
    box.style.setProperty("--its-ink", ink);
    box.style.setProperty("--its-ground", ground);

    const called = title || name;
    const head = el("div");
    head.append(el("h3", called), el("p", place ?? (title ? name : "")));
    const about = el("p", rule ? `Goes past the federal rule: ${rule}` : "Answers by its own rules. Ask it about a meal to hear them.", "program-rule");

    const connect = el("button", `Connect ${called.replace(/ food program$/i, "")}`);
    connect.type = "button";
    connect.addEventListener("click", () => SponsorView.connect(sponsor));
    const connected = el("div", undefined, "program-on");
    const state = el("p");
    state.append(el("strong", "Connected."), " Questions about a meal and each month's claim go here.");
    connected.append(state, SponsorView.questions(sponsor));
    const note = el("p", undefined, "program-note");
    note.setAttribute("role", "alert");

    const words = el("div", undefined, "program-words");
    words.append(head, about, connect, connected, note);
    const skyline = el("div", undefined, "skyline");
    skyline.setAttribute("aria-hidden", "true");
    mark.forEach((tall, at) => {
      const stroke = el("i");
      stroke.style.setProperty("--tall", tall);
      stroke.style.setProperty("--at", at);
      skyline.append(stroke);
    });
    const inside = el("div", undefined, "program-in");
    inside.append(words, skyline);
    box.append(inside);
    return { box, connect, connected, note, page };
  }

  /** Two lunches to ask about. The one this sponsor turns down comes first. */
  static questions({ refuses = "nuggets" }) {
    const row = el("div", undefined, "row");
    const { [refuses]: first, ...others } = SponsorLink.LUNCHES;
    [first, ...Object.values(others)].forEach(({ called, foods }, at) => {
      const button = el("button", `Ask about ${called}`, at ? "quiet" : undefined);
      button.type = "button";
      button.addEventListener("click", () => askAssistant(`Would my sponsor pay for a lunch of ${foods}?`));
      row.append(button);
    });
    return row;
  }

  /** Connect a sponsor, say so, and leave the visitor at the next thing to do. :return: {ok, reason}. */
  static connect(sponsor) {
    const done = SponsorLink.connect(sponsor);
    const { connected, note } = SponsorView.panels.get(sponsor.page) ?? {};
    if (!done.ok) {
      if (note) note.textContent = done.reason;
      return done;
    }
    find("#sponsor-said").textContent = `${sponsor.title || sponsor.name} is connected.`;
    connected?.querySelector("button").focus({ preventScroll: true });
    return done;
  }

  static async onType(event) {
    event.preventDefault();
    const input = find("#sponsor-address");
    const button = find("#sponsor-form button");
    const answer = find("#sponsor-answer");
    if (SponsorView.looking) return;
    SponsorView.looking = true;
    answer.textContent = "";
    input.removeAttribute("aria-invalid");
    const words = button.textContent;
    button.textContent = "Looking";
    const found = await SponsorLink.find(input.value);
    button.textContent = words;
    SponsorView.looking = false;
    const done = found.ok ? SponsorView.connect(found.sponsor) : found;
    if (!done.ok) {
      answer.textContent = done.reason;
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    input.value = "";
    const { box, connected } = SponsorView.panels.get(found.sponsor.page);
    box.scrollIntoView({ block: "nearest" });
    connected.querySelector("button").focus({ preventScroll: true });
  }
}
