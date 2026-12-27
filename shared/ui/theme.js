// Runs before the first paint: sets the saved theme, so a dark page never flashes light.
// Light is the default. The page is complete without this file.
(() => {
  const root = document.documentElement;
  root.classList.add("js");
  try {
    if (localStorage.getItem("tally-ui:theme") === "dark") root.dataset.theme = "dark";
  } catch {}
})();
