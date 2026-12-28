// Two real lunches, for a visitor with no plate at hand. Each can go to the assistant as a photo, the
// way the visitor's own would, or put its foods under "Check a plate".
//
// A person looked at each photo and wrote down its foods. The page's own code judges that list like any
// other. The script that stands in for a model is told the list too, and says so in its answer, because
// it cannot see. With a key, the model the visitor picked gets only the photo and reads it itself.
import { DemoModel } from "./shared/demo_model.mjs";
import { listed } from "./format.js";

const food = (name, component) => ({ name, component });

export class SamplePhotos {
  static ALL = {
    // Water in the cups, and no milk. The credits for both photos are in the page's footer.
    finland: {
      file: "photos/school-lunch-finland.jpg",
      mealType: "lunch",
      items: [food("fish", "meat_alt"), food("bread", "grain"), food("potatoes", "vegetable"), food("carrots", "vegetable"), food("cucumber", "vegetable")],
    },
    usda: {
      file: "photos/school-lunch-usda.jpg",
      mealType: "lunch",
      items: [
        food("milk", "milk"),
        food("turkey", "meat_alt"),
        food("cheese", "meat_alt"),
        food("roll", "grain"),
        food("vegetables", "vegetable"),
        food("strawberries", "fruit"),
        food("melon", "fruit"),
        food("pineapple", "fruit"),
        food("grapes", "fruit"),
      ],
    },
  };

  /** Models that read every photo in our own test (model-results.json). The page fills this in. */
  static readers = [];

  /**
   * A row for the receipt when a visitor's own model was sent a photo and could not read it. Many
   * models take no pictures, and their provider may say only that it is busy.
   *
   * :param events: The newest question's trace events.
   * :param sent: Whether that question came with a photo.
   * :return: The row in a list, or an empty list when there is nothing to say.
   */
  static advice(events, sent) {
    const called = events.filter((event) => event.kind === "model_call" && event.phase === "end" && !event.mock);
    const over = events.some((event) => event.kind === "run" && event.phase === "end");
    const read = events.some((event) => event.kind === "tool" && /check_meal$/.test(event.tool));
    const other = SamplePhotos.readers.filter((model) => !called.some((event) => event.model === model));
    if (!sent || !over || read || !called.length || !other.length) return [];
    return [{ name: "To read this photo", links: [{ href: "#photo-note", text: `Choose ${listed(other)} as your model` }] }];
  }

  /** What is on a photo, as a visitor would type it. */
  static words({ mealType, items }) {
    return `${mealType[0].toUpperCase()}${mealType.slice(1)} is ${listed(items.map(({ name }) => name))}.`;
  }

  /**
   * Give a photo to the assistant, as if the visitor had picked it, and ask whether the meal is paid.
   *
   * :param id: A key of ALL.
   * :return: True once it is sent, or false when the assistant is not on the page yet.
   */
  static async ask(id) {
    const sample = SamplePhotos.ALL[id];
    const picker = document.querySelector("#ns-photo");
    const row = document.querySelector("#ns-attachments");
    if (!picker || !row) return false;
    document.querySelector("#agent-app").scrollIntoView({ block: "start" });
    let photo;
    try {
      photo = await (await fetch(sample.file)).blob();
    } catch {
      return false;
    }
    const picked = new DataTransfer();
    picked.items.add(new File([photo], sample.file.split("/").at(-1), { type: "image/jpeg" }));
    // The runtime makes the photo smaller first. It is ready when its preview is drawn.
    const ready = new Promise((resolve) => {
      new MutationObserver((changes, seen) => {
        const preview = row.querySelector("img");
        if (!preview) return;
        seen.disconnect();
        resolve(preview.src);
      }).observe(row, { childList: true });
    });
    picker.files = picked.files;
    picker.dispatchEvent(new Event("change"));
    DemoModel.photos.set(await ready, SamplePhotos.words(sample));
    // The page's shared code needs a page, and the list above is also read where there is none.
    const { askAssistant } = await import("./ui/ui.js");
    return askAssistant("Will this lunch be paid?");
  }
}
