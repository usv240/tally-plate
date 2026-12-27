// The one write Green Gate Food Program shares with other agent sites: filing a month's
// claim. bridge-actions.js registers it.
//
// A partner's write runs in a window on this site that the provider sees, not in the
// partner's page. This module shows the claim there, with a form for the provider number
// and the provider's name. Four strokes stand for the four checks, and the provider's
// signature is the stroke that goes through them. The calling assistant gets back only a
// reference and the amount, never what was typed.
import { RulebookCheck } from "../js/rulebook-check.js";
import { SponsorStore, monthName, tierName } from "../js/sponsor-store.js";
import { SPONSOR } from "../js/sponsor.js";

const money = (n) => `$${n.toFixed(2)}`;
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function siteStorage() {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Files a month's claim, in one call, with the rules in js/sponsor-store.js.
 *
 * The claim is kept in this site's localStorage, on this site's own origin, so the
 * sponsor's "Claims received" list in the same browser shows it. A real sponsor would send
 * it to its own server in submit.
 */
export class WriteWindow {
  /**
   * The sites allowed to file a claim, as exact origins with the port. Never "*".
   * This is the provider's site on this machine. Before hosting, put its https origin here.
   */
  static CALLERS = [
    "http://127.0.0.1:8083",
  ];

  /**
   * The provider's own details, which the agents never see.
   */
  static FIELDS = [
    {
      name: "providerNumber",
      label: "Your provider number",
      type: "text",
      autocomplete: "off",
      maxLength: 12,
      hint: `This demo home's number is ${SPONSOR.homes[0].number}.`,
    },
    {
      name: "signature",
      label: "Your name, to certify the counts",
      type: "text",
      autocomplete: "name",
      maxLength: 80,
    },
  ];

  static SITE_NAME = SPONSOR.name;

  /** The site that may ask, by the name its visitors know. */
  static CALLER_NAME = "Tally Plate";

  static CONFIRM_LABEL = "Sign and send";

  /** How long the signed claim stays in view before the window closes. */
  static SHOW_MS = 1600;

  /**
   * Describe the shared write.
   *
   * :return: The action definition.
   */
  static definition() {
    return {
      name: "file_claim",
      // Say that a window opens and that the visitor types their own details, so the agent
      // never asks for them, and what comes back.
      description: "File a home child care provider's claim for one month with this sponsor, in one call. Use the month, tier, four counts and total exactly as the provider's site worked them out: this sponsor works the amount out again from the counts and refuses a mismatch. A window opens on this site, where the provider checks the claim and types her own provider number and name, so never ask for them. The provider's page must also send the claim as private context, and the numbers you pass must match it exactly, or the claim is refused. It returns only once she has sent or cancelled there: with ok true, the claim is received and the window has closed. Returns the reference, the month and the amount, or ok false with this sponsor's reason, such as a month that is not open or the provider cancelling.",
      // A claim cannot be changed once it is sent.
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: WriteWindow.CALLERS,
      // The form below shows the change and asks the visitor to confirm or cancel, so the
      // bridge's generic dialog of the raw arguments is not needed.
      confirmsInWindow: true,
      // The claim the provider's page sent as private context, which no model wrote. It is
      // required, and the request's numbers must match it exactly.
      slyData: { reads: ["claim"] },
      // Only what the calling agent knows: the month, the tier, the counts and the total.
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["month", "tier", "breakfasts", "lunches", "suppers", "snacks", "expectedAmount"],
        properties: {
          month: {
            type: "string",
            minLength: 7,
            maxLength: 7,
            description: 'The claim month as YYYY-MM, such as "2026-11".',
          },
          tier: {
            type: "string",
            enum: ["tier_1", "tier_2"],
            description: 'The payment tier in the request: "tier 1" is tier_1 and "tier 2" is tier_2.',
          },
          breakfasts: { type: "integer", minimum: 0, maximum: 5000, description: "Breakfasts claimed, from the request." },
          lunches: { type: "integer", minimum: 0, maximum: 5000, description: "Lunches claimed, from the request." },
          suppers: { type: "integer", minimum: 0, maximum: 5000, description: "Suppers claimed, from the request. 0 when it names none." },
          snacks: { type: "integer", minimum: 0, maximum: 5000, description: "Snacks claimed, from the request." },
          expectedAmount: {
            type: "number",
            minimum: 0,
            maximum: 100000,
            description: "The total in dollars from the request, such as 720.06. Never work it out yourself.",
          },
        },
      },
      execute: WriteWindow.start,
    };
  }

  /**
   * Check the request with the site's rules, then ask the visitor in this window.
   *
   * :param args: The validated request.
   * :param context: The bridge's call details, with the calling site's origin.
   * :return: A refusal now, or a promise of the result or the visitor's cancel.
   */
  static start(args, context) {
    const store = new SponsorStore({ storage: siteStorage() });
    // A request the site would refuse gets no form, only the site's reason.
    const sealed = context?.slyData?.claim;
    const problem = store.refusal(args, sealed);
    if (problem) {
      // Keep what was turned away, so the provider can ask a person at this sponsor to look again.
      const kept = store.keepRefusal(args, problem, WriteWindow.hostOf(context?.callerOrigin));
      return {
        ok: false,
        reason: `${problem} To contest this, ask a person at ${store.sponsor.name} to look again: it is kept as ${kept.reference} on the sponsor's page, under Claims received.`,
        secondLook: { reference: kept.reference },
      };
    }
    const state = {
      store: store,
      request: args,
      caller: WriteWindow.hostOf(context?.callerOrigin),
      // True when the provider's page also said which rulebook it used. sealedProblem has checked it.
      sealedVersions: sealed.ruleVersion !== undefined && sealed.ratesVersion !== undefined,
      done: false,
    };
    return new Promise((resolve) => {
      WriteWindow.showForm(state, resolve).catch(() =>
        resolve({ ok: false, reason: "This sponsor's claim window could not be drawn, so nothing was sent. Try again." }));
    });
  }

  /**
   * Show the claim, the details form and the checks, and wait for the visitor.
   *
   * :param state: The store, the request, the caller and whether the form is done.
   * :param resolve: Resolves the action with its result.
   */
  static async showForm(state, resolve) {
    state.resolve = resolve;
    document.title = WriteWindow.SITE_NAME;
    // The bridge page also runs hidden, for reads. What only this window needs loads here.
    const [{ buildTally }] = await Promise.all([import("../ui/ui.js"), WriteWindow.addStyles()]);
    state.tally = buildTally(["Month", "Copies", "Sum", "Home"], "Signed");
    const heading = WriteWindow.heading(state);
    const row = WriteWindow.element("div", "", "window-row");
    row.append(WriteWindow.slip(state), WriteWindow.form(state));
    const box = WriteWindow.element("main", "", "claim-window");
    box.append(heading, row, WriteWindow.checks(state));
    document.body.append(WriteWindow.header(), box);
    // The month, the copies and the sum were checked before this window drew anything.
    setTimeout(() => [...state.tally.children].slice(0, 3).forEach(WriteWindow.fill), 80);
    // On a phone the claim comes first, so the form does not take the screen from it.
    const first = innerWidth < 600 ? heading.firstChild : state.form.elements[WriteWindow.FIELDS[0].name];
    first.focus({ preventScroll: true });
  }

  /** Fill one stroke of the tally, a moment after the one before it. */
  static fill(stroke, at = 0) {
    stroke.style.setProperty("--at", String(at));
    stroke.classList.add("on");
  }

  /**
   * Give the page the site's look and mark, and the theme chosen on this site.
   *
   * :return: A promise that resolves once the stylesheets are in, or could not be loaded.
   */
  static addStyles() {
    // The generated bridge page is meant to be hidden, so it names no width for a phone.
    const viewport = document.createElement("meta");
    viewport.name = "viewport";
    viewport.content = "width=device-width, initial-scale=1";
    document.head.append(viewport);
    const stored = siteStorage()?.getItem("tally-ui:theme");
    if (stored === "dark") document.documentElement.dataset.theme = "dark";
    // Resolved from this module, so the bridge page's own location does not matter.
    const link = (rel, path) => {
      const node = document.createElement("link");
      node.rel = rel;
      node.href = new URL(path, import.meta.url).href;
      document.head.append(node);
      return node;
    };
    link("icon", "../ui/favicon.svg").type = "image/svg+xml";
    return Promise.all(["../ui/ui.css", "../styles.css"].map((path) => new Promise((done) => {
      const sheet = link("stylesheet", path);
      sheet.onload = done;
      sheet.onerror = done;
    })));
  }

  /**
   * Make the site's bar, with its mark and name, so the visitor sees whose window this is.
   *
   * :return: The header element.
   */
  static header() {
    const header = WriteWindow.element("header", "", "window-bar");
    const brand = WriteWindow.element("span", "", "brand");
    const mark = WriteWindow.element("span", "", "hill-glyph");
    mark.setAttribute("aria-hidden", "true");
    mark.append(...Array.from({ length: 5 }, () => document.createElement("i")));
    brand.append(mark, WriteWindow.SITE_NAME);
    header.append(brand, WriteWindow.element("p", SPONSOR.fictional ? "Demo: this sponsor is fictional" : "Trial: a claim signed here stays in this browser"));
    return header;
  }

  /**
   * Say what is signed here and for how much, which site asked, and where the details go.
   *
   * :param state: The window's state, with the store, the request and the caller's host.
   * :return: The heading block, starting with the h1.
   */
  static heading(state) {
    const head = WriteWindow.element("div", "", "window-head");
    const title = WriteWindow.element("h1", `Sign your ${monthName(state.request.month)} claim`);
    title.tabIndex = -1;
    head.append(
      title,
      WriteWindow.element("p", money(state.store.claimAmount(state.request)), "window-amount"),
      WriteWindow.element("p", `${WriteWindow.CALLER_NAME}'s assistant asked for this from ${state.caller}. What you type here stays here: its chat gets only the reference and the amount.`, "asked"),
    );
    return head;
  }

  /**
   * Show the claim as a slip: each meal served, its rate and what it pays, and the tally of
   * checks the signature goes through.
   *
   * :param state: The window's state, with the store, the request and the tally.
   * :return: The slip.
   */
  static slip(state) {
    const { store, request } = state;
    const row = (name, ...cells) => {
      const line = document.createElement("tr");
      const head = WriteWindow.element("th", name);
      head.scope = "row";
      line.append(head, ...cells.map((text) => WriteWindow.element("td", text)));
      return line;
    };
    const table = document.createElement("table");
    table.append(WriteWindow.element("caption", `The claim, at ${tierName(request.tier)} rates`));
    const body = document.createElement("tbody");
    body.append(...store.linesOf(request).filter(({ count }) => count).map(({ meal, count, rate, amount }) =>
      row(capital(meal), `${count} at ${money(rate)}`, money(amount))));
    const foot = document.createElement("tfoot");
    foot.append(row("Total", "", money(store.claimAmount(request))));
    table.append(body, foot);
    const slip = WriteWindow.element("div", "", "panel window-slip");
    slip.append(table, state.tally);
    return slip;
  }

  /**
   * Say what each stroke of the tally stands for. The fourth waits for the provider number.
   *
   * :param state: The window's state, with the store and the request.
   * :return: The panel.
   */
  static checks(state) {
    const { rates } = state.store.versions();
    const panel = WriteWindow.element("div", "", "panel ink-panel window-checks");
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", "What was checked");
    const list = document.createElement("dl");
    for (const [name, words] of [
      ["Month", `${monthName(state.request.month)} is the month open for claims.`],
      ["Copies", "The counts came straight from the meal log on your page, and the request matches them. No AI model could change them on the way."],
      ["Sum", `We added it up again at the ${rates} rates and got the same total.`],
      ["Home", "Type your provider number to fill this one."],
    ]) {
      const group = document.createElement("div");
      const line = WriteWindow.element("dd", words);
      group.append(WriteWindow.element("dt", name), line);
      list.append(group);
      if (name === "Home") state.home = line;
    }
    state.home.setAttribute("role", "status");
    panel.append(list, WriteWindow.rulebookLine(state));
    return panel;
  }

  /**
   * Fill or empty the fourth stroke as the provider number is typed.
   *
   * :param state: The window's state, with the store, the request, the form and the tally.
   */
  static checkHome(state) {
    const errors = state.store.detailErrors(state.request, { providerNumber: state.form.elements.providerNumber.value, signature: "-" });
    const known = !errors.providerNumber && !errors.request;
    state.tally.children[3].classList.toggle("on", known);
    const words = known ? "Your home is on our list, with enough children enrolled for these meals." : "Type your provider number to fill this one.";
    if (state.home.textContent !== words) state.home.textContent = words;
  }

  /**
   * Say which rulebook versions this claim is under, checked with Meal Pattern Desk, the
   * public rulebook, over MCP. The line is for the provider to read. It never stops a claim.
   *
   * :param state: The window's state, with the store.
   * :return: The line, which fills in when the Desk answers or does not.
   */
  static rulebookLine(state) {
    const line = WriteWindow.element("p", "Checking the rulebook version with Meal Pattern Desk…", "source");
    line.id = "write-rulebook";
    line.setAttribute("role", "status");
    RulebookCheck.ask().then((desk) => {
      line.textContent = RulebookCheck.line(state.store.versions(), state.sealedVersions, desk);
    });
    return line;
  }

  /**
   * Make the details form, with the confirm button and Cancel.
   *
   * :param state: The window's state. The form and its error lines are stored on it.
   * :return: The form.
   */
  static form(state) {
    const form = WriteWindow.element("form", "", "panel");
    form.noValidate = true;
    state.form = form;
    state.messages = {};
    // A problem with the request itself, found when the visitor confirms, shows first.
    state.messages.request = WriteWindow.message("request");
    state.messages.request.setAttribute("role", "alert");
    const fieldset = document.createElement("fieldset");
    fieldset.append(WriteWindow.element("legend", "Your details"));
    for (const field of WriteWindow.FIELDS) {
      fieldset.append(WriteWindow.field(state, field));
    }
    const confirmButton = WriteWindow.element("button", WriteWindow.CONFIRM_LABEL);
    confirmButton.type = "submit";
    const cancelButton = WriteWindow.element("button", "Cancel", "secondary");
    cancelButton.type = "button";
    const actions = WriteWindow.element("div", "", "actions");
    actions.append(confirmButton, cancelButton);
    form.append(state.messages.request, fieldset, actions, WriteWindow.element("p", "A sent claim cannot be changed here.", "source"));
    form.addEventListener("input", WriteWindow.checkHome.bind(null, state));
    form.addEventListener("submit", WriteWindow.submit.bind(null, state));
    cancelButton.addEventListener("click", WriteWindow.cancel.bind(null, state));
    return form;
  }

  /**
   * Make one labelled input with its error line.
   *
   * :param state: The window's state. The field's error line is stored on it.
   * :param field: The field from FIELDS.
   * :return: The field's wrapper.
   */
  static field(state, field) {
    const id = `write-${field.name}`;
    const wrap = WriteWindow.element("div", "", "field");
    const label = WriteWindow.element("label", field.label);
    label.htmlFor = id;
    const input = document.createElement("input");
    input.id = id;
    input.name = field.name;
    input.type = field.type;
    input.autocomplete = field.autocomplete;
    input.maxLength = field.maxLength;
    input.required = true;
    state.messages[field.name] = WriteWindow.message(field.name);
    const described = [state.messages[field.name].id];
    wrap.append(label, input);
    if (field.hint) {
      const hint = WriteWindow.element("p", field.hint, "source");
      hint.id = `${id}-hint`;
      described.unshift(hint.id);
      wrap.append(hint);
    }
    input.setAttribute("aria-describedby", described.join(" "));
    wrap.append(state.messages[field.name]);
    return wrap;
  }

  /**
   * Check the details with the site's rules, and make the change when they pass.
   *
   * :param state: The window's state, with the form, the store and the resolver.
   * :param event: The submit event.
   */
  static submit(state, event) {
    event.preventDefault();
    if (state.done) {
      return;
    }
    const details = {};
    for (const field of WriteWindow.FIELDS) {
      details[field.name] = state.form.elements[field.name].value;
    }
    // A problem with the claim itself, such as a second claim for the month, is under "request".
    const errors = state.store.detailErrors(state.request, details);
    WriteWindow.showErrors(state, errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    // A real sponsor sends it to its own server here.
    const done = state.store.submit(state.request, details, state.caller, state.sealedVersions);
    state.done = true;
    const box = WriteWindow.confirmation(state, done);
    state.form.replaceWith(box);
    box.focus({ preventScroll: true });
    if (innerWidth < 600) state.tally.scrollIntoView({ block: "center" });
    [...state.tally.children].forEach((stroke) => WriteWindow.fill(stroke));
    // The window closes once the answer is out, so the signature is seen on the claim first.
    // Closing it sooner sends the answer then.
    const answer = () => state.resolve(WriteWindow.result(done));
    setTimeout(answer, WriteWindow.SHOW_MS);
    addEventListener("pagehide", answer, { once: true });
  }

  /**
   * Show each error under its field, mark the field invalid, and focus the first one.
   *
   * :param state: The window's state, with the form and its error lines.
   * :param errors: The store's errors by field name, empty when all is fine.
   */
  static showErrors(state, errors) {
    let first = null;
    for (const name of Object.keys(state.messages)) {
      const text = errors[name] || "";
      state.messages[name].textContent = text;
      state.messages[name].hidden = !text;
      const input = state.form.elements[name];
      if (input) {
        input.setAttribute("aria-invalid", text ? "true" : "false");
        if (text && !first) {
          first = input;
        }
      }
    }
    first?.focus();
  }

  /**
   * Show the result in this window.
   *
   * :param state: The window's state, with the caller's host.
   * :param done: The store's result, with its reference.
   * :return: The confirmation section.
   */
  static confirmation(state, done) {
    const box = WriteWindow.element("div", "", "panel confirmation");
    box.tabIndex = -1;
    box.append(
      WriteWindow.element("h2", "Claim received"),
      WriteWindow.element("p", done.summary),
      WriteWindow.element("p", done.reference, "reference"),
      WriteWindow.element("p", `This window closes by itself. ${WriteWindow.CALLER_NAME}'s chat has the reference too.`),
    );
    return box;
  }

  /**
   * End the action without a change, after the visitor clicks Cancel.
   *
   * :param state: The resolver, the form and whether it is done.
   */
  static cancel(state) {
    if (state.done) {
      return;
    }
    state.done = true;
    const notice = WriteWindow.element("div", "", "panel confirmation");
    notice.append(
      WriteWindow.element("h2", "Claim not sent"),
      WriteWindow.element("p", `You cancelled, so nothing was sent. ${WriteWindow.CALLER_NAME}'s chat carries on.`),
    );
    state.form.replaceWith(notice);
    state.resolve({
      ok: false,
      reason: "The visitor cancelled in this site's window. Nothing was done.",
    });
  }

  /**
   * Describe the result for the calling assistant. It leaves out what the visitor typed:
   * that stays in this site's window.
   *
   * :param done: The store's result.
   * :return: The reference and what was done.
   */
  static result(done) {
    return {
      ok: true,
      // The reference and what was received. Never what was typed.
      reference: done.reference,
      month: done.month,
      amount: done.amount,
      summary: done.summary,
      note: "Received. The provider signed it in this sponsor's window, which has closed. The provider number and the name stayed there.",
    };
  }

  /**
   * Give the host of the calling site, for the window's text.
   *
   * :param origin: The caller's origin from the bridge, if any.
   * :return: The host, or "another site" when the origin is missing or not a URL.
   */
  static hostOf(origin) {
    try {
      return new URL(origin).host;
    } catch {
      return "another site";
    }
  }

  /**
   * Make an element with text and an optional class.
   *
   * :param tag: The tag name.
   * :param text: The text.
   * :param className: The class, or "" for none.
   * :return: The element.
   */
  static element(tag, text, className = "") {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) {
      element.className = className;
    }
    return element;
  }

  /**
   * Make a hidden error line for one field.
   *
   * :param name: The field's name, for the line's id.
   * :return: The element.
   */
  static message(name) {
    const line = WriteWindow.element("p", "", "field-error");
    line.id = `write-${name}-error`;
    line.hidden = true;
    return line;
  }
}
