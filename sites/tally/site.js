// Mounts the assistant inside the existing page. Load it with:
//   <script type="module" src="site.js"></script>
// The page needs the mount markup from assistant-section.html.
// This page has no irreversible action of its own, so nothing here reads the page object:
// the claim is filed in the sponsor's own window, on the sponsor's site.
//
// A visitor with no key gets a script in place of a model (shared/demo_model.mjs), which runs in
// this page and is labelled as a script. With a key, the runtime calls the visitor's
// provider and the script is not used.
import { DemoModel } from "./shared/demo_model.mjs";
import { App } from "./script.js";
import { offerActions } from "./shared/webmcp.mjs";
import { SponsorLink } from "./sponsor-link.js";
import { Roster } from "./roster.js";
import { Sealed } from "./sealed.js";
import { SamplePhotos } from "./photos.js";
import { Receipt } from "./ui/receipt.js";
import { Usage } from "./usage.js";

/**
 * Boots the browser runtime in the page's assistant section.
 *
 * It points the runtime at this folder, so the manifest, network and actions load from
 * the same place as the page. Before each irreversible action, it shows its own
 * confirmation dialog, written for the visitor.
 */
export class AssistantMount {
  /**
   * The first chat message once the visitor has a key: what the assistant can do here.
   */
  static DEMO_GREETING = "Demo mode: these answers come from a script, not an AI model, until you add your own key under “Use your own AI model”. The script knows a short list of foods and the sample questions. Whether a meal is paid is still decided by this page's own code. Try: \"Lunch today is milk, chicken, brown rice and green beans. Will it be paid?\"";

  static GREETING = "Tell me what is on the plate and which meal it is. I will say whether it would be paid and what to add if not. I can also log the meal, add up the month's claim, ask your sponsor whether it would pay for a meal, and file last month's claim with your sponsor.";

  /**
   * The confirmation dialog's words. Name each button after what it does, so that "Cancel" never
   * has two meanings. The page's own agents log a meal when the visitor asks for it in the chat.
   * This dialog is for a request that comes from outside it: a chat form, or the browser's own
   * assistant.
   */
  static DIALOGS = {
    log_meal: {
      title: "Log this meal?",
      sentence: "It goes in today's log on this page, where you can remove it again.",
      confirm: "Log the meal",
      decline: "Do not log it",
    },
  };

  /** The sites this one may contact, by host, as the receipt beside the chat names them. */
  static sites() {
    const { name, page } = App.page.sponsor;
    return {
      [new URL(page).host]: name,
      [new URL("http://[::1]:8085/").host]: "Meal Pattern Desk",
      "api.nandaindex.org": "NANDA Index",
      "api.otari.ai": "Mozilla Otari",
    };
  }

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      // Answer the manifest's keyless default router in this page. Nothing is sent anywhere.
      DemoModel.sponsors = SponsorLink.KNOWN.map(({ name }) => name);
      DemoModel.install();
      // The list of who may pass sealed figures on is read from the published network, with or without the runtime.
      Sealed.start(new URL("tally_plate.network.json", siteBase).href);
      // Load the runtime here, so a missing or broken runtime is reported too.
      const { boot } = await import("./runtime/index.js");
      const { safeName } = await import("./runtime/runner.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      const withPhoto = () => Boolean([...document.querySelectorAll("#ns-msgs .ns-msg.user")].at(-1)?.querySelector(".ns-photo"));
      Receipt.start(booted.engine, AssistantMount.sites, (events) => SamplePhotos.advice(events, withPhoto()));
      Usage.start(booted.engine);
      Roster.start(booted.engine);
      Sealed.watch(booted.engine);
      SponsorLink.start(booted.engine, safeName);
      AssistantMount.letActionsAsk(booted.engine);
      // The browser's own assistant is one more way in. The page works the same without it.
      offerActions(booted.engine).catch((error) => console.error("WebMCP", error));
      const needsKey = AssistantMount.needsKey(booted.engine);
      const demo = booted.engine.mockLLM === true;
      status.textContent = needsKey
        ? "Assistant needs your AI provider key. Add it under “Use your own AI model” below."
        : demo
          ? "Demo mode: a script answers, not an AI model. For a real model, add your key under “Use your own AI model” below."
          : "Assistant connected to this page.";
      if (!needsKey) {
        AssistantMount.greet(demo ? AssistantMount.DEMO_GREETING : AssistantMount.GREETING);
      }
      return booted.engine;
    } catch (error) {
      // The page must keep working without the assistant.
      status.textContent = "The assistant could not load. You can still use the page directly.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * Tell whether the chat needs the visitor's key before it can answer. This is the same
   * test as the runtime's "API key required" badge in runtime/ui.js.
   *
   * :param engine: The runtime's engine.
   * :return: True when the site uses a real model, does not pay for it, and has no key.
   */
  static needsKey(engine) {
    return !engine.mockLLM
      && !engine.publisherFundedLLM
      && (!engine.byokKey || engine.byokKey === "demo");
  }

  /**
   * Replace the runtime's general first chat message with GREETING. "New chat" keeps the
   * first message, so the greeting stays for the whole visit.
   */
  static greet(greeting = AssistantMount.GREETING) {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = greeting;
    }
  }

  /**
   * Ask the visitor to confirm actions before they run. One of this page's actions listed
   * in DIALOGS gets this page's dialog. Anything else, such as a partner site's action,
   * gets the runtime's own dialog.
   *
   * :param items: The actions waiting for confirmation, each with action, origin, effect
   *   and arguments.
   * :return: True when the visitor confirms.
   * :raises Error: The site's reason, when its own check refuses the action, or when a
   *   chat form bundles one of this page's DIALOGS actions with other actions.
   */
  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    // This page's dialog shows one action with its details and runs the site's own check.
    // A chat form that bundles such an action with others would skip both, so nothing
    // runs.
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(`Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" needs its own confirmation, so ask the assistant to do that on its own.`);
        }
      }
    }
    // A partner's action can have the same name as one of this page's. It gets the
    // runtime's dialog, which names the partner's origin, and this page's check never runs.
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) {
        // A dialog would offer a button that cannot work. The runtime runs nothing
        // and gives the agent this reason as an "Error from tool" message.
        throw new Error(content.refusal);
      }
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, content));
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  /**
   * Ask the visitor, with the runtime's consent card, whether to contact a partner site.
   * Focus the card while it waits, then put focus back in the chat.
   *
   * :param info: What the card shows, such as the partner's label and host and the request.
   * :return: The card's answer, unchanged: "allow", "always" or "decline". The runtime
   *   refuses the call when this returns anything else.
   */
  static async consent(info) {
    // defaultConsent() adds the card at once. The card has no role, and the stylesheet
    // hides the status line while it waits, so name the card and focus its title.
    // The two notes tell the receipt that the agents are waiting, what the visitor answered,
    // and how much of the time was the visitor's own.
    const { peerOrigin, peerLabel } = info;
    const trace = AssistantMount.engine?.trace;
    const asked = Date.now();
    trace?.note("visitor_asked", { peerOrigin, peerLabel });
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    trace?.note("visitor_answer", { peerOrigin, peerLabel, decision, waitedMs: Date.now() - asked });
    // Answering the card removes its buttons, so focus may fall to the page body.
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /**
   * Let a page action ask the visitor on the same card the runtime uses, before it contacts a
   * site. The runtime stops a message's clock while a card waits, and finds that clock in the
   * message's own composition, so remember the newest one.
   */
  static letActionsAsk(engine) {
    let composition = null;
    const make = engine._makeCtx?.bind(engine);
    if (make) {
      engine._makeCtx = (parts) => {
        composition = parts.composition ?? composition;
        return make(parts);
      };
    }
    App.askVisitor = (info) => engine.requestConsent(info, composition);
  }

  /**
   * Name the newest consent card after its title, for screen readers. Move focus to that
   * title when focus is in the chat or on the page body, not from the page's own form.
   */
  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    // A visitor typing in the page's own form keeps focus, and their keystrokes.
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    // tabIndex -1 lets the title take focus. Enter cannot activate a title, so a stray
    // Enter answers nothing.
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
    // The whole card must be in sight, wherever on the page the question came from.
    card.scrollIntoView({ block: "center" });
  }

  /**
   * Work out what the dialog says for one action: its words from DIALOGS, the readable
   * details and the exact call. This is plain data, so tests can check it.
   *
   * :param item: An action waiting for confirmation, with action, origin, effect and
   *   arguments.
   * :return: The title, sentence, button labels, details, exact call text and the
   *   site's refusal, if any.
   */
  static dialogContent(item) {
    let details = {};
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {};
    } catch (error) {
      // The dialog then opens the exact call, and the visitor decides.
      console.error("Could not add details to the confirmation dialog", error);
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      details: details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  /**
   * Give the readable details of a meal to log, from the page's own check, so no rule is copied
   * here. When that check refuses the plate, return {refusal: reason}, and review() opens no
   * dialog.
   *
   * :param action: The action name. Only log_meal has a dialog.
   * :param args: The action's arguments.
   * :return: Details by label, or {refusal: reason}.
   */
  static reviewDetails(action, args) {
    const checked = App.page.checkMeal(args);
    if (!checked.ok) return { refusal: checked.reason };
    const { reimbursable, smallestFix, payment, mealType } = checked;
    return {
      Meal: mealType[0].toUpperCase() + mealType.slice(1),
      Foods: args.items.map(({ name }) => name).join(", "),
      Pays: reimbursable ? `$${payment.amount.toFixed(2)} for ${payment.children} children` : `Not yet. ${smallestFix}`,
    };
  }

  /**
   * Open the confirmation dialog: a question, a plain sentence, the readable details,
   * the exact call under "Technical details", and two buttons.
   *
   * :param content: What the dialog says, from dialogContent().
   * :param resolve: Receives true when the visitor confirms, and false otherwise.
   */
  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    // Start on the heading, which Enter cannot activate, so a stray Enter confirms nothing.
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);
    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Technical details";
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);
    const entries = Object.entries(content.details);
    if (entries.length) {
      const list = document.createElement("dl");
      for (const [label, value] of entries) {
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = String(value);
        list.append(term, description);
      }
      dialog.append(list);
    } else {
      // Without readable details, open the exact call, so the visitor still sees it.
      exact.open = true;
    }
    const confirmButton = document.createElement("button");
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener("click", dialog.close.bind(dialog, "confirm"));
    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", dialog.close.bind(dialog, "decline"));
    // Escape also closes the dialog, without "confirm".
    dialog.addEventListener("close", AssistantMount.finishDialog.bind(null, dialog, resolve));
    dialog.append(exact, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
  }

  /**
   * Remove the closed dialog and report the visitor's choice.
   *
   * :param dialog: The dialog that just closed.
   * :param resolve: Receives true when the visitor pressed the confirm button.
   */
  static finishDialog(dialog, resolve) {
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  }

  /**
   * Put focus back in the chat input when a dialog or the consent card left it on the
   * page body. A chat form disables its controls when it is sent, so focus can fall to
   * the body, and the next Tab would start at the top of the page.
   */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

// Boot only in a browser. Node tests import this file to check the dialog's words.
if (typeof window !== "undefined") {
  await AssistantMount.start();
}
