// Paste into the Owlbear room page (not the panel) to drive the Table Panel
// as text. The panel must be open. Claude runs it through Claude in Chrome's
// javascript tool; anyone can run it from DevTools too.
//
//   await tablePanel("move Goblin 12,7\ninit Goblin 15")  -> results + token list
//   await tablePanel()                                    -> fresh token list
//   tablePanel("add Goblin 12,7", { wait: false })         -> for add: returns at
//       once, so the asset picker can be clicked; then call tablePanel().
window.tablePanel = async function tablePanel(text, { wait = true, timeoutMs = 20000 } = {}) {
  const ORIGIN = "https://lordofraab-tech.github.io";
  const frame = [...document.querySelectorAll("iframe")].find((f) =>
    f.src.startsWith(ORIGIN + "/owlbear-panel/"),
  );
  if (!frame) return "The Table Panel isn't open.";
  const id = Math.random().toString(36).slice(2);
  const reply = new Promise((resolve, reject) => {
    const onMessage = (event) => {
      const d = event.data;
      if (event.origin !== ORIGIN || !d || d.tablePanel !== "reply" || d.id !== id) return;
      removeEventListener("message", onMessage);
      resolve(d);
    };
    addEventListener("message", onMessage);
    setTimeout(() => {
      removeEventListener("message", onMessage);
      reject(new Error("no reply from the panel (is it v0.4.0 or later?)"));
    }, timeoutMs);
  });
  frame.contentWindow.postMessage(
    text ? { tablePanel: "run", id, text } : { tablePanel: "state", id },
    ORIGIN,
  );
  if (!wait) return "sent";
  const d = await reply;
  const seen = d.stats ? `, ${d.stats.changeEvents} change events seen` : "";
  return [`(panel ${d.version}${seen})`, ...d.results, "", d.state].join("\n");
};
