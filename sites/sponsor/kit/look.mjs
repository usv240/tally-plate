// A sponsor's look from three small choices: a dark ink, a light ground, and five strokes for a mark.
//
// The two colours become every tone the pages use, light and dark, by the same steps in lightness and
// colour that Wren Hill's own tones sit at (measured in OKLCH, where a step looks the same in any hue).
// The mark's strokes are the sponsor's own skyline: in the header, the favicon and the first screen.
//
// Plain functions with no document, so the form, the command line and the tests share them.

export const TEMPLATE_COLORS = { ink: "#062b8a", ground: "#e6dbc7" };
export const TEMPLATE_MARK = [36, 70, 100, 70, 36];
const HEX = /^#[0-9a-f]{6}$/i;

// Colour ------------------------------------------------------------------------------------

const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const encoded = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const channels = (hex) => [1, 3, 5].map((at) => linear(parseInt(hex.slice(at, at + 2), 16) / 255));

/** "#062b8a" -> {L, C, h}: lightness 0 to 1, strength of colour, hue in radians. */
function toOklch(hex) {
  const [r, g, b] = channels(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const c = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, C: Math.hypot(a, c), h: Math.atan2(c, a) };
}

/** Back to a hex colour. A colour no screen can show loses strength, not hue, until one can. */
function toHex({ L, C, h }) {
  const light = Math.min(Math.max(L, 0.08), 0.985);
  for (let strength = C; ; strength -= 0.004) {
    const kept = Math.max(strength, 0);
    const a = kept * Math.cos(h);
    const c = kept * Math.sin(h);
    const l = (light + 0.3963377774 * a + 0.2158037573 * c) ** 3;
    const m = (light - 0.1055613458 * a - 0.0638541728 * c) ** 3;
    const s = (light - 0.0894841775 * a - 1.291485548 * c) ** 3;
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
    if (kept === 0 || rgb.every((v) => v > -0.001 && v < 1.001)) {
      return `#${rgb.map((v) => Math.round(encoded(Math.min(Math.max(v, 0), 1)) * 255).toString(16).padStart(2, "0")).join("")}`;
    }
  }
}

const luminance = (hex) => channels(hex).reduce((sum, c, at) => sum + c * [0.2126, 0.7152, 0.0722][at], 0);

/** The WCAG contrast of two colours, from 1 to 21. Text needs 4.5. */
export function contrast(one, other) {
  const [low, high] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
}

/** Every tone of the pages, from the two colours. Light is the default, and dark turns the pair over. */
export function tones({ ink, ground }) {
  const i = toOklch(ink);
  const g = toOklch(ground);
  const from = ({ L, C, h }, step, strength) => toHex({ L: L + step, C: C * strength, h });
  // The lighter ink writes the notes, so it steps back toward the ink until it is easy to read.
  let step = 0.106;
  const surface = from(g, -0.033, 1.17);
  while (step > 0 && contrast(from(i, step, 0.85), surface) < 4.6) step -= 0.01;
  const second = from(i, step, 0.85);
  const night = from(i, -0.062, 0.79);
  return {
    light: {
      "--bg": ground,
      "--surface": surface,
      "--surface-2": from(g, -0.07, 1.38),
      "--ink": ink,
      "--muted": second,
      "--ink-2": second,
      "--ink-3": toHex({ L: g.L - 0.136, C: i.C * 0.43, h: i.h }),
      "--on-ink-3": ink,
      "--accent": ink,
      "--accent-ink": ground,
      "--field": from(g, 0.041, 0.79),
    },
    dark: {
      "--bg": night,
      "--surface": from(i, -0.007, 0.93),
      "--surface-2": from(i, 0.039, 1),
      "--ink": ground,
      "--muted": toHex({ L: g.L - 0.067, C: Math.min(i.C * 0.105, 0.017), h: i.h }),
      "--ink-2": from(g, -0.087, 1.6),
      "--ink-3": toHex({ L: g.L - 0.183, C: i.C * 0.57, h: i.h }),
      "--on-ink-3": night,
      "--accent": ground,
      "--accent-ink": ink,
      "--field": from(i, -0.107, 0.64),
    },
  };
}

/** The pairs that carry words on the pages. Each needs a contrast of 4.5. */
const WORDS = [
  ["--ink", "--bg"], ["--ink", "--surface"], ["--ink", "--surface-2"], ["--ink", "--field"],
  ["--muted", "--bg"], ["--muted", "--surface"], ["--accent-ink", "--accent"], ["--bg", "--ink-2"], ["--on-ink-3", "--ink-3"],
];

/** Why these two colours cannot be used, or null when every word on the pages would be easy to read. */
export function colorProblem({ ink, ground } = {}) {
  if (!HEX.test(ink) || !HEX.test(ground)) return "Give both colors as six-digit hex, such as #0d4b34.";
  if (luminance(ink) >= luminance(ground)) return "The dark color is lighter than the light one. Trade them. Dark mode turns them over by itself.";
  const themes = Object.values(tones({ ink, ground }));
  if (themes.some((theme) => WORDS.some(([words, on]) => contrast(theme[words], theme[on]) < 4.5))) {
    return "These two colors are hard to read together. Make the dark one darker, or the light one lighter.";
  }
  return null;
}

// The mark ----------------------------------------------------------------------------------

/** Five strokes from the first letters of a name: early letters stand low and late ones tall. */
export function markOf(name) {
  const letters = [...String(name).toLowerCase().replace(/[^a-z]/g, "").padEnd(5, "sponsor")].slice(0, 5).map((letter) => letter.charCodeAt(0));
  const low = Math.min(...letters);
  const high = Math.max(...letters);
  return high === low ? [...TEMPLATE_MARK] : letters.map((code) => Math.round(36 + ((code - low) / (high - low)) * 64));
}

/** The mark's strokes on a 32 by 32 square, standing on the line at 26. Each is 3.4 wide and leans to the right. */
const strokesOf = (mark) => mark.map((percent, at) => {
  const height = Math.round(percent / 5);
  return { x: 4 + at * 5, height, lean: height * 0.13 };
});

/** The mark as the site's icon: five leaning strokes on the ink. */
export function icon({ ink, ground }, mark) {
  const n = (value) => value.toFixed(2);
  const strokes = strokesOf(mark).map(({ x, height, lean }) => `M${n(x)} 26L${n(x + lean)} ${26 - height}L${n(x + lean + 3.4)} ${26 - height}L${n(x + 3.4)} 26z`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="${ink}"/><g fill="${ground}"><path d="${strokes.join("")}"/></g></svg>\n`;
}

/**
 * The same icon as a favicon.ico of 32 by 32 pixels, for the pages that name no icon, such as the claim
 * window, and for browsers that take no SVG icon.
 */
export function iconFile({ ink, ground }, mark) {
  const strokes = strokesOf(mark);
  const inStroke = (x, y) => strokes.some((stroke) => {
    const up = 26 - y;
    const left = stroke.x + stroke.lean * (up / stroke.height);
    return up > 0 && up < stroke.height && x > left && x < left + 3.4;
  });
  const [dark, light] = [ink, ground].map((hex) => [5, 3, 1].map((at) => parseInt(hex.slice(at, at + 2), 16)));
  const bytes = new Uint8Array(22 + 40 + 32 * 32 * 4 + 32 * 4);
  const data = new DataView(bytes.buffer);
  // One picture of 32 by 32 with 32 bits a pixel, then its bitmap header, which counts the rows twice.
  [[2, 1], [4, 1], [6, 32 | (32 << 8)], [10, 1], [12, 32], [22, 40], [26, 32], [30, 64], [34, 1], [36, 32]].forEach(([at, value]) => data.setUint16(at, value, true));
  data.setUint32(14, bytes.length - 22, true);
  data.setUint32(18, 22, true);
  for (let y = 0; y < 32; y += 1) {
    for (let x = 0; x < 32; x += 1) {
      // Sixteen points in each pixel give the leaning edges their half tones.
      let inside = 0;
      for (let point = 0; point < 16; point += 1) inside += inStroke(x + (point % 4) / 4 + 0.125, y + Math.floor(point / 4) / 4 + 0.125);
      const at = 62 + ((31 - y) * 32 + x) * 4;
      dark.forEach((channel, i) => (bytes[at + i] = Math.round(channel + ((light[i] - channel) * inside) / 16)));
      bytes[at + 3] = 255;
    }
  }
  return bytes;
}

/** The rules a site adds after the shared look, or "" when its look is the template's own. */
export function sheet(colors, mark) {
  const block = (selector, values) => `${selector} { ${Object.entries(values).map(([name, value]) => `${name}: ${value};`).join(" ")} }`;
  const lines = [];
  if (colors.ink.toLowerCase() !== TEMPLATE_COLORS.ink || colors.ground.toLowerCase() !== TEMPLATE_COLORS.ground) {
    const { light, dark } = tones(colors);
    lines.push(block(":root", light), block(':root[data-theme="dark"]', dark));
  }
  if (mark.some((percent, at) => percent !== TEMPLATE_MARK[at])) {
    mark.forEach((percent, at) => lines.push(`.hill-glyph i:nth-child(${at + 1}), .hill-strokes a:nth-child(${at + 1}) { height: ${percent}%; }`));
    lines.push(`.hill-strokes { --last: ${mark.at(-1) / 100}; }`);
  }
  return lines.length ? `\n/* This sponsor's own colours and mark, made by the sponsor kit. */\n${lines.join("\n")}\n` : "";
}
