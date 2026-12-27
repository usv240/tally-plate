// Photos attached to a chat message. Not part of the reference runtime: this file and the
// few lines that use it in engine.js, runner.js and ui.js are this site's patch, kept as
// patches/runtime-image-attachment.patch.
//
// Where a photo goes: into the visitor's own message to this site's front agent, and so to
// the model provider the visitor chose, with the visitor's key. Nowhere else. It is not
// kept in the conversation history, so it is sent once. No other agent gets it, and a
// partner site gets only the words of the request an agent writes.
//
// A site turns this on in agent-manifest.json:
//   "attachments": { "images": true, "prompt": "Here is a photo of the plate." }
export class Attachments {
  static MAX_IMAGES = 1;
  /** The longest side of the photo that is sent, in pixels. */
  static MAX_EDGE = 1024;
  static QUALITY = 0.82;
  /** The longest data URL accepted, about 1.1 MB of image. */
  static MAX_CHARS = 1500000;
  static DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
  static DEFAULT_PROMPT = "Here is a photo.";

  /** True when the site's manifest turns photos on. */
  static enabled(manifest) {
    return manifest?.attachments?.images === true;
  }

  /** The words sent with a photo when the visitor types none. */
  static prompt(manifest) {
    const text = manifest?.attachments?.prompt;
    return typeof text === "string" && text.trim() ? text.trim().slice(0, 200) : Attachments.DEFAULT_PROMPT;
  }

  /**
   * Check the photos given with a turn.
   *
   * :param images: Data URLs, or nothing.
   * :return: The same data URLs as a new list. Empty when there are none.
   * :raises Error: When there are too many, or one is not a JPEG, PNG or WebP data URL of a sane size.
   */
  static check(images) {
    if (images === undefined || images === null) return [];
    if (!Array.isArray(images)) throw new Error("Attached photos must be a list.");
    if (images.length > Attachments.MAX_IMAGES) throw new Error(`Attach at most ${Attachments.MAX_IMAGES} photo per message.`);
    for (const image of images) {
      if (typeof image !== "string" || image.length > Attachments.MAX_CHARS || !Attachments.DATA_URL.test(image)) {
        throw new Error("That photo could not be attached. Use a JPEG, PNG or WebP photo.");
      }
    }
    return [...images];
  }

  /**
   * The content of the visitor's message for the model: the words alone, or the words and
   * each photo as an image part, in the form OpenAI-compatible providers accept.
   *
   * :param text: The visitor's words.
   * :param images: Checked data URLs.
   * :return: A string, or a list of content parts.
   */
  static content(text, images) {
    if (!images || images.length === 0) return text;
    return [{ type: "text", text }, ...images.map((url) => ({ type: "image_url", image_url: { url } }))];
  }

  /**
   * What the conversation history keeps for a message that had photos: the words and a
   * note, never the photo.
   */
  static historyText(text, images) {
    if (!images || images.length === 0) return text;
    return `${text}\n\n[The visitor attached a photo to this message. The photo itself is not kept.]`;
  }

  /**
   * Turn a photo the visitor picked into a small JPEG data URL, in the browser. Drawing it
   * again also drops what the camera wrote into the file, such as where it was taken.
   *
   * :param file: The File from a file input.
   * :return: A JPEG data URL, at most MAX_EDGE pixels on its longest side.
   * :raises Error: When the file is not an image the browser can read.
   */
  static async fromFile(file) {
    if (!file || !/^image\//.test(file.type || "")) throw new Error("Choose a photo.");
    let bitmap;
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      throw new Error("This browser could not read that photo. Try a JPEG or PNG.");
    }
    const scale = Math.min(1, Attachments.MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return Attachments.check([canvas.toDataURL("image/jpeg", Attachments.QUALITY)])[0];
  }
}
