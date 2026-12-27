// Behaviour the three sites share: the theme switch, the (i) notes, the row of steps, plain
// or technical wording, and one entrance per section. No rules and no data live here.

export const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};

/** Switch between light, the default, and dark, and keep the choice in this browser. */
function theme() {
  const button = document.querySelector(".theme-switch");
  if (!button) return;
  const root = document.documentElement;
  const draw = () => {
    const dark = root.dataset.theme === "dark";
    button.textContent = dark ? "Light mode" : "Dark mode";
    // The browser's own bar takes the color of the page's ground.
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(root).getPropertyValue("--bg").trim());
  };
  button.addEventListener("click", () => {
    if (root.dataset.theme === "dark") delete root.dataset.theme;
    else root.dataset.theme = "dark";
    try {
      localStorage.setItem("tally-ui:theme", root.dataset.theme || "light");
    } catch {}
    draw();
  });
  draw();
}

/** The (i) notes: <span class="tip" data-about="Tier I" data-tip="..."></span>. */
class Tips {
  static open = null;
  static timer = 0;
  static cool = 0;
  static count = 0;

  static start() {
    for (const tip of document.querySelectorAll(".tip[data-tip]")) Tips.build(tip);
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && Tips.open) Tips.hide();
    });
    document.addEventListener("pointerdown", (event) => {
      if (Tips.open && !Tips.open.contains(event.target)) Tips.hide();
    });
  }

  static build(tip) {
    const button = el("button", "i");
    button.type = "button";
    button.setAttribute("aria-label", `More about ${tip.dataset.about}`);
    const note = el("span", tip.dataset.tip, "tip-text");
    note.id = `tip-${(Tips.count += 1)}`;
    note.setAttribute("role", "tooltip");
    button.setAttribute("aria-describedby", note.id);
    tip.append(button, note);
    tip.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "mouse") return;
      clearTimeout(Tips.timer);
      // The first note waits a moment. While notes are being read, the next opens at once.
      Tips.timer = setTimeout(() => Tips.show(tip), document.documentElement.dataset.tips ? 0 : 180);
    });
    tip.addEventListener("pointerleave", (event) => {
      if (event.pointerType !== "mouse") return;
      clearTimeout(Tips.timer);
      if (Tips.open === tip) Tips.hide();
    });
    button.addEventListener("focus", () => {
      if (button.matches(":focus-visible")) Tips.show(tip);
    });
    button.addEventListener("blur", () => {
      if (Tips.open === tip) Tips.hide();
    });
    button.addEventListener("click", () => Tips.show(tip));
  }

  static show(tip) {
    if (Tips.open === tip) return;
    if (Tips.open) Tips.hide();
    clearTimeout(Tips.cool);
    const note = tip.querySelector(".tip-text");
    const at = tip.getBoundingClientRect();
    const width = note.offsetWidth;
    // Keep the note inside the window, and below its button when there is no room above.
    const left = Math.min(Math.max(at.left + at.width / 2 - width / 2, 12), innerWidth - width - 12);
    note.style.setProperty("--tip-shift", `${Math.round(left - at.left - at.width / 2)}px`);
    tip.classList.toggle("below", at.top < note.offsetHeight + 90);
    tip.classList.add("open");
    Tips.open = tip;
  }

  static hide() {
    Tips.open?.classList.remove("open");
    Tips.open = null;
    document.documentElement.dataset.tips = "warm";
    clearTimeout(Tips.cool);
    Tips.cool = setTimeout(() => delete document.documentElement.dataset.tips, 400);
  }
}

/** An (i) note made by a script, for text that is not in the page's own HTML. */
export function buildTip(about, text) {
  const tip = el("span", undefined, "tip");
  tip.dataset.about = about;
  tip.dataset.tip = text;
  Tips.build(tip);
  return tip;
}

/** A row of panels with one open. Each is a real button. */
function steps() {
  for (const row of document.querySelectorAll(".steps")) {
    const all = [...row.querySelectorAll(".step")];
    for (const step of all) {
      step.addEventListener("click", () => {
        for (const other of all) other.setAttribute("aria-expanded", String(other === step));
      });
    }
  }
}

/** Tabs that show one panel each: buttons with aria-controls inside role="tablist". */
function tabs() {
  for (const list of document.querySelectorAll('[role="tablist"]')) {
    const all = [...list.querySelectorAll('[role="tab"]')];
    const pick = (tab, focus) => {
      for (const other of all) {
        const on = other === tab;
        other.setAttribute("aria-selected", String(on));
        other.tabIndex = on ? 0 : -1;
        const panel = document.getElementById(other.getAttribute("aria-controls"));
        if (panel) panel.hidden = !on;
      }
      if (focus) tab.focus();
    };
    all.forEach((tab, at) => {
      tab.addEventListener("click", () => pick(tab));
      tab.addEventListener("keydown", (event) => {
        const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
        if (by) pick(all[(at + by + all.length) % all.length], true);
      });
    });
    pick(all.find((t) => t.getAttribute("aria-selected") === "true") || all[0]);
  }
}

/** Each section's parts rise once as it comes into view. */
function entrances() {
  const parts = document.querySelectorAll(".rise");
  if (!("IntersectionObserver" in window)) {
    for (const part of parts) part.classList.add("in");
    return;
  }
  const seen = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("in");
      seen.unobserve(entry.target);
    }
  }, { rootMargin: "0px 0px -8% 0px" });
  for (const part of parts) seen.observe(part);
}

/** Copy buttons: <button data-copy="#id">. */
function copies() {
  for (const button of document.querySelectorAll("[data-copy]")) {
    const words = button.textContent;
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(document.querySelector(button.dataset.copy).textContent);
        button.textContent = "Copied";
      } catch {
        button.textContent = "Select the text to copy it";
      }
      setTimeout(() => (button.textContent = words), 1600);
    });
  }
}

/** Put a question in the assistant's chat and send it, as if the visitor typed it. */
export function askAssistant(question) {
  (document.querySelector("#agent-app") ?? document.querySelector("#assistant"))?.scrollIntoView({ block: "start" });
  const input = document.querySelector("#ns-input");
  const send = document.querySelector("#ns-send");
  if (!input || !send) return false;
  input.value = question;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  send.click();
  return true;
}

/**
 * A small tally: one stroke for each name, and one through them all that can carry words.
 * fillOnSight() fills it, or a caller sets "on" for each stroke itself.
 */
export function buildTally(names, words) {
  const tally = el("div", undefined, `tally small${words === undefined ? "" : " said"}`);
  tally.setAttribute("aria-hidden", "true");
  for (const name of names) {
    const stroke = el("span", undefined, "stroke");
    stroke.append(el("span", name, "stroke-name"));
    tally.append(stroke);
  }
  const strike = el("span", undefined, "strike");
  if (words !== undefined) strike.append(el("span", words, "strike-name"));
  tally.append(strike);
  return tally;
}

/** Fill every stroke, one after another, once, when the tally comes into view. */
export function fillOnSight(tally) {
  const fill = () => [...tally.children].forEach((stroke, at) => {
    stroke.style.setProperty("--at", String(at));
    stroke.classList.add("on");
  });
  if (!("IntersectionObserver" in window)) {
    fill();
    return;
  }
  const seen = new IntersectionObserver(([{ isIntersecting }]) => {
    if (!isIntersecting) return;
    seen.disconnect();
    fill();
  }, { threshold: 0.35 });
  seen.observe(tally);
}

const COUNTS = ["no", "one", "two", "three"];
const counted = (n, one) => `${COUNTS[n] ?? n} ${one}${n === 1 ? "" : "s"}`;

/**
 * What one child's day can hold, as strokes: a tall one for a meal, a short one for a snack.
 *
 * :param combinations: The ways the rules allow, each {meals, snacks}.
 * :return: One figure for each way, with "or" between them.
 */
export function buildDay(combinations) {
  const ways = combinations.map(({ meals, snacks }) => {
    const way = el("figure", undefined, "day-way");
    const strokes = el("div", undefined, "day-strokes");
    strokes.setAttribute("aria-hidden", "true");
    strokes.append(...Array.from({ length: meals }, () => el("i")), ...Array.from({ length: snacks }, () => el("i", undefined, "snack")));
    const words = `${counted(meals, "meal")} and ${counted(snacks, "snack")}`;
    way.append(strokes, el("figcaption", words.charAt(0).toUpperCase() + words.slice(1)));
    return way;
  });
  return ways.flatMap((way, at) => (at ? [el("span", "or"), way] : [way]));
}

/**
 * Name a source: the words before its web address, then the address as a link. Words after the
 * address are left out.
 */
export function cite(place, text) {
  const found = /\s*(https:\S*[^\s.])/.exec(text);
  if (!found) {
    place.textContent = text;
    return;
  }
  const link = el("a", "Open the source");
  Object.assign(link, { href: found[1], target: "_blank", rel: "noopener" });
  place.replaceChildren(`${text.slice(0, found.index)} `, link, ".");
}

/** Give a file made in this page to the visitor. */
export function download(name, text, type) {
  const link = el("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

theme();
Tips.start();
steps();
tabs();
copies();
entrances();
document.addEventListener("click", (event) => {
  const ask = event.target.closest?.("[data-ask]");
  if (ask) askAssistant(ask.dataset.ask);
  // A link to a closed part of the page opens it on the way there.
  const link = event.target.closest?.('a[href^="#"]');
  const part = link?.hash && document.getElementById(link.hash.slice(1));
  if (part instanceof HTMLDetailsElement) part.open = true;
});
