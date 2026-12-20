// The panel page Owlbear shows when you click the extension's toolbar button.
// It lists every token by grid square and runs the commands typed in the box.

import OBR, { isImage, buildImage, buildPath, buildShape, Command } from "@owlbear-rodeo/sdk";
import {
  INIT_KEY,
  NOTE_KEY,
  TOKEN_LAYERS,
  displayName,
  shortId,
  gridOrigin,
  boundsToSquare,
  moveDelta,
  parseCommand,
  resolveTarget,
  formatToken,
  nextTurn,
  altitudeFromNote,
  pfDistance,
  errorText,
  riderSquare,
  DRAW_KEY,
  COLORS,
  burstSquares,
  coneSquares,
  lineSquares,
  tokensIn,
  outline,
  onMount,
} from "./logic.js";

const $ = (id) => document.getElementById(id);
const stateEl = $("state");
const logEl = $("log");
const formEl = $("commands");
const inputEl = $("input");
const gmOnlyEl = $("gm-only");
const mainEl = $("main");

/** The latest reading of the scene; commands work from this. */
let snapshot = null;

function log(message, ok = true) {
  const text = (ok ? "OK: " : "FAILED: ") + message;
  const line = document.createElement("div");
  line.className = ok ? "ok" : "err";
  line.textContent = text;
  logEl.prepend(line);
  while (logEl.childElementCount > 30) logEl.lastElementChild.remove();
  return text;
}

async function readScene() {
  if (!(await OBR.scene.isReady())) return { ready: false };

  const [items, dpi, scale, measurement, gridType] = await Promise.all([
    OBR.scene.items.getItems(),
    OBR.scene.grid.getDpi(),
    OBR.scene.grid.getScale(),
    OBR.scene.grid.getMeasurement(),
    OBR.scene.grid.getType(),
  ]);

  // The biggest image on the map layer counts as "the map".
  const maps = items.filter((i) => i.layer === "MAP" && isImage(i));
  let map = null;
  let mapBounds = null;
  for (const m of maps) {
    const b = await OBR.scene.items.getItemBounds([m.id]);
    if (!mapBounds || b.width * b.height > mapBounds.width * mapBounds.height) {
      map = m;
      mapBounds = b;
    }
  }
  const origin = gridOrigin(mapBounds, dpi);

  const tokenItems = items.filter((i) => TOKEN_LAYERS.includes(i.layer) && isImage(i));
  const tokens = await Promise.all(
    tokenItems.map(async (item) => {
      const bounds = await OBR.scene.items.getItemBounds([item.id]);
      const init = item.metadata[INIT_KEY];
      return {
        id: item.id,
        name: displayName(item),
        realName: (item.name || "").trim(),
        layer: item.layer,
        visible: item.visible,
        locked: item.locked,
        init: init ? init.count : undefined,
        initActive: init ? Boolean(init.active) : false,
        note: typeof item.metadata[NOTE_KEY] === "string" ? item.metadata[NOTE_KEY] : "",
        attachedTo: item.attachedTo,
        bounds,
        ...boundsToSquare(bounds, origin, dpi),
      };
    }),
  );
  // A rider is a token attached to another token (see the mount command).
  for (const t of tokens) {
    const mount = t.attachedTo && tokens.find((k) => k.id === t.attachedTo);
    if (mount) t.ridingName = mount.name;
  }
  tokens.sort((a, b) => a.layer.localeCompare(b.layer) || a.row - b.row || a.col - b.col);

  const drawings = items
    .filter((i) => i.metadata[DRAW_KEY] && typeof i.metadata[DRAW_KEY].n === "number")
    .map((i) => ({ id: i.id, n: i.metadata[DRAW_KEY].n, text: i.metadata[DRAW_KEY].text, visible: i.visible }))
    .sort((a, b) => a.n - b.n);

  return {
    ready: true,
    dpi,
    drawings,
    scale: scale.raw,
    measurement,
    gridType,
    origin,
    map: map
      ? {
          name: displayName(map),
          cols: Math.round(mapBounds.width / dpi),
          rows: Math.round(mapBounds.height / dpi),
        }
      : null,
    tokens,
  };
}

function stateText(s) {
  if (!s || !s.ready) return "No scene is open.";
  const lines = [
    `GRID: ${s.gridType}, ${s.scale} squares, ${s.dpi} px per square, diagonals ${s.measurement}`,
    s.map
      ? `MAP: "${s.map.name}", ${s.map.cols} x ${s.map.rows} squares (col 1 row 1 = top-left)`
      : "MAP: none (squares counted from the scene origin)",
    `TOKENS: ${s.tokens.length} (col/row = top-left square of the token)`,
    ...s.tokens.map(formatToken),
  ];
  if (s.drawings.length) {
    lines.push(`DRAWINGS: ${s.drawings.length} (remove with "clear <number>" or "clear all")`);
    for (const d of s.drawings) lines.push(`#${d.n} | ${d.text}${d.visible ? "" : " | GM only"}`);
  }
  return lines.join("\n");
}

function render(s) {
  stateEl.textContent = stateText(s);
}

// Coalesce bursts of change events without a timer: Chrome throttles timers
// in background tabs (down to once a minute), which left the list stale.
let refreshing = false;
let refreshAgain = false;
async function scheduleRefresh() {
  if (refreshing) {
    refreshAgain = true;
    return;
  }
  refreshing = true;
  try {
    do {
      refreshAgain = false;
      await refresh();
    } while (refreshAgain);
  } finally {
    refreshing = false;
  }
}

/**
 * A rider dragged off its mount stays attached in Owlbear, so moving the
 * mount later would drag it back. Unlink any rider no longer on the
 * mount's squares. Returns true if it changed anything.
 */
async function unlinkStrayRiders(s) {
  if (!s || !s.ready) return false;
  const stray = s.tokens.filter((t) => {
    const mount = t.ridingName && s.tokens.find((k) => k.id === t.attachedTo);
    return mount && !onMount(t, mount);
  });
  if (stray.length === 0) return false;
  await OBR.scene.items.updateItems(stray.map((t) => t.id), (drafts) => {
    for (const item of drafts) {
      delete item.attachedTo;
      delete item.disableAttachmentBehavior;
    }
  });
  for (const t of stray) log(`${t.name} stepped off ${t.ridingName}, so they're no longer linked`);
  return true;
}

async function refresh() {
  stats.refreshes += 1;
  try {
    snapshot = await readScene();
    if (isGM && (await unlinkStrayRiders(snapshot))) snapshot = await readScene();
    render(snapshot);
  } catch (err) {
    stateEl.textContent = "Couldn't read the scene: " + errorText(err);
  }
}

const ADDABLE_LAYERS = ["CHARACTER", "MOUNT", "PROP", "ATTACHMENT", "NOTE"];

/** Opens Owlbear's own asset picker; the chosen image is added at (col, row). */
async function addFromLibrary(cmd) {
  const { dpi, origin } = snapshot;
  const picks = await OBR.assets.downloadImages(false, cmd.search || undefined, "CHARACTER");
  if (!picks || picks.length === 0) return "add: nothing picked, so nothing added";
  const pick = picks[0];
  if (!ADDABLE_LAYERS.includes(pick.type)) {
    throw new Error(`"${pick.name}" is a ${pick.type} asset; add only places tokens`);
  }
  let builder = buildImage(pick.image, pick.grid)
    .name(pick.name)
    .text(pick.text)
    .textItemType(pick.textItemType)
    .scale(pick.scale)
    .rotation(pick.rotation)
    .visible(pick.visible)
    .locked(pick.locked)
    .layer(pick.type)
    .position({ x: origin.x, y: origin.y });
  if (pick.description) builder = builder.description(pick.description);
  const item = builder.build();
  await OBR.scene.items.addItems([item]);

  // Now that it exists, measure it and shift it onto the requested square.
  const bounds = await OBR.scene.items.getItemBounds([item.id]);
  const d = moveDelta(bounds, origin, dpi, cmd.col, cmd.row);
  await OBR.scene.items.updateItems([item.id], (drafts) => {
    for (const it of drafts) {
      it.position.x += d.x;
      it.position.y += d.y;
    }
  });
  return `added ${displayName(item)} (@${shortId(item.id)}) at col ${cmd.col} row ${cmd.row}`;
}

/** A token's item and bounds as they are right now, not as of the last refresh. */
async function liveToken(id) {
  const [item] = await OBR.scene.items.getItems([id]);
  if (!item) throw new Error("that token is no longer in the scene");
  const bounds = await OBR.scene.items.getItemBounds([id]);
  return { item, bounds };
}

/** A place from a command: a token's footprint, or one square. */
function footprintOf(where) {
  if (where.token === undefined) return { col: where.col, row: where.row, fw: 1, fh: 1, name: `${where.col},${where.row}` };
  const found = resolveTarget(where.token, snapshot.tokens);
  if (found.error) throw new Error(found.error);
  const t = found.token;
  return { col: t.col, row: t.row, fw: t.fw, fh: t.fh, name: t.name, id: t.id };
}

/** Draws an area (aoe template or highlight) and says which tokens it catches. */
async function drawArea(cmd) {
  const { dpi, origin } = snapshot;
  const color = COLORS[cmd.color || (cmd.verb === "aoe" ? "orange" : "yellow")];
  const n = Math.max(0, ...snapshot.drawings.map((d) => d.n)) + 1;
  let squares = null;
  let text;
  let item;

  if (cmd.verb === "draw" && cmd.shape === "circle") {
    const at = footprintOf(cmd.at);
    const r = (cmd.feet / 5) * dpi;
    const cx = origin.x + (at.col - 1 + at.fw / 2) * dpi;
    const cy = origin.y + (at.row - 1 + at.fh / 2) * dpi;
    item = buildShape()
      .shapeType("CIRCLE")
      .width(2 * r)
      .height(2 * r)
      .position({ x: cx, y: cy })
      .fillColor(color)
      .fillOpacity(0.25)
      .strokeColor(color)
      .strokeOpacity(1)
      .strokeWidth(dpi / 20)
      .build();
    text = `circle ${cmd.feet} ft around ${at.name}`;
  } else {
    if (cmd.shape === "burst") {
      const at = cmd.at.token === undefined ? { corner: true, col: cmd.at.col, row: cmd.at.row } : footprintOf(cmd.at);
      squares = burstSquares(at, cmd.feet);
      text = `burst ${cmd.feet} ft ${at.corner ? `from the top-left corner of ${at.col},${at.row}` : `around ${at.name}`}`;
    } else if (cmd.shape === "cone" || cmd.shape === "line") {
      const from = footprintOf(cmd.from);
      const toward = footprintOf(cmd.toward);
      squares = (cmd.shape === "cone" ? coneSquares : lineSquares)(from, toward, cmd.feet);
      text = `${cmd.shape} ${cmd.feet} ft from ${from.name} toward ${toward.name}`;
    } else if (cmd.shape === "rect") {
      squares = [];
      const [c1, c2] = [cmd.a.col, cmd.b.col].sort((x, y) => x - y);
      const [r1, r2] = [cmd.a.row, cmd.b.row].sort((x, y) => x - y);
      for (let c = c1; c <= c2; c++) for (let r = r1; r <= r2; r++) squares.push(`${c},${r}`);
      text = `rectangle ${c1},${r1} to ${c2},${r2}`;
    }
    if (!squares || squares.length === 0) throw new Error("that area covers no squares");
    const commands = [];
    for (const loop of outline(new Set(squares))) {
      loop.forEach((p, i) => commands.push([i === 0 ? Command.MOVE : Command.LINE, p.x * dpi, p.y * dpi]));
      commands.push([Command.CLOSE]);
    }
    item = buildPath()
      .commands(commands)
      .position({ x: origin.x, y: origin.y })
      .fillRule("nonzero")
      .fillColor(color)
      .fillOpacity(0.3)
      .strokeColor(color)
      .strokeOpacity(1)
      .strokeWidth(dpi / 20)
      .build();
  }
  const label = `${cmd.verb} ${text}${cmd.color ? `, ${cmd.color}` : ""}`;
  item.layer = "DRAWING";
  item.locked = true;
  item.visible = !cmd.gm;
  item.name = `Panel drawing #${n}`;
  item.metadata[DRAW_KEY] = { n, text: label };
  await OBR.scene.items.addItems([item]);

  let caught = "";
  if (squares) {
    const hit = tokensIn(new Set(squares), snapshot.tokens).map((t) => t.name);
    caught = hit.length ? `; inside: ${hit.join(", ")}` : "; no tokens inside";
  }
  return `drew #${n}: ${label}${cmd.gm ? " (GM only)" : ""}${caught}`;
}

async function clearDrawings(value) {
  const all = snapshot.drawings;
  const doomed = value === "all" ? all : all.filter((d) => String(d.n) === value.replace(/^#/, ""));
  if (doomed.length === 0) throw new Error(value === "all" ? "there are no drawings to clear" : `no drawing #${value}`);
  await OBR.scene.items.deleteItems(doomed.map((d) => d.id));
  return `cleared ${doomed.map((d) => `#${d.n}`).join(", ")}`;
}

async function runCommand(cmd) {
  if (!snapshot || !snapshot.ready) throw new Error("no scene is open");
  if (cmd.verb === "add") return addFromLibrary(cmd);
  if (cmd.verb === "aoe" || cmd.verb === "draw") return drawArea(cmd);
  if (cmd.verb === "clear") return clearDrawings(cmd.value);
  if (cmd.verb === "next") return passTurn();
  const found = resolveTarget(cmd.target, snapshot.tokens);
  if (found.error) throw new Error(found.error);
  const tok = found.token;
  const label = `${tok.name} (@${shortId(tok.id)})`;
  const { dpi, origin } = snapshot;

  switch (cmd.verb) {
    case "move": {
      // Read the token where it is now: someone may have dragged it since the
      // last refresh. Then set the final position outright, not by adding a
      // shift to whatever the position is when the update lands.
      const { item: now, bounds } = await liveToken(tok.id);
      const d = moveDelta(bounds, origin, dpi, cmd.col, cmd.row);
      const x = now.position.x + d.x;
      const y = now.position.y + d.y;
      await OBR.scene.items.updateItems([tok.id], (drafts) => {
        for (const item of drafts) {
          item.position.x = x;
          item.position.y = y;
        }
      });
      return `moved ${label} to col ${cmd.col} row ${cmd.row}`;
    }
    case "copy": {
      const { item: source, bounds } = await liveToken(tok.id);
      const d = moveDelta(bounds, origin, dpi, cmd.col, cmd.row);
      const copy = structuredClone(source);
      copy.id = crypto.randomUUID();
      copy.position = { x: source.position.x + d.x, y: source.position.y + d.y };
      delete copy.attachedTo;
      delete copy.metadata[INIT_KEY];
      delete copy.metadata[NOTE_KEY]; // a note like "flying" is about the original

      await OBR.scene.items.addItems([copy]);
      return `copied ${label} to col ${cmd.col} row ${cmd.row} (new @${shortId(copy.id)})`;
    }
    case "hide":
    case "show": {
      const visible = cmd.verb === "show";
      await OBR.scene.items.updateItems([tok.id], (drafts) => {
        for (const item of drafts) item.visible = visible;
      });
      return `${visible ? "showed" : "hid"} ${label}`;
    }
    case "lock":
    case "unlock": {
      const locked = cmd.verb === "lock";
      await OBR.scene.items.updateItems([tok.id], (drafts) => {
        for (const item of drafts) item.locked = locked;
      });
      return `${locked ? "locked" : "unlocked"} ${label}`;
    }
    case "delete": {
      // Take anything attached to the token (its label, a status ring) with
      // it, except a rider: a dead mount leaves its rider on the board.
      const all = await OBR.scene.items.getItems();
      const attached = all.filter((i) => i.attachedTo === tok.id);
      const riders = attached.filter((i) => TOKEN_LAYERS.includes(i.layer) && isImage(i));
      if (riders.length) {
        await OBR.scene.items.updateItems(riders.map((i) => i.id), (drafts) => {
          for (const item of drafts) delete item.attachedTo;
        });
      }
      const rest = attached.filter((i) => !riders.includes(i)).map((i) => i.id);
      await OBR.scene.items.deleteItems([tok.id, ...rest]);
      const left = riders.length ? ` (${riders.map(displayName).join(", ")} left standing there)` : "";
      return `deleted ${label}${left}`;
    }
    case "mount": {
      const found2 = resolveTarget(cmd.other, snapshot.tokens);
      if (found2.error) throw new Error(found2.error);
      const mount = found2.token;
      if (mount.id === tok.id) throw new Error("a token can't ride itself");
      if (mount.attachedTo === tok.id) throw new Error(`${mount.name} is riding ${tok.name}; dismount it first`);
      const at = cmd.col !== undefined ? { col: cmd.col, row: cmd.row } : null;
      const sq = riderSquare(tok, mount, at);
      if (sq.error) throw new Error(sq.error);
      const { item: now, bounds } = await liveToken(tok.id);
      const [mountItem] = await OBR.scene.items.getItems([mount.id]);
      const d = moveDelta(bounds, origin, dpi, sq.col, sq.row);
      await OBR.scene.items.updateItems([tok.id], (drafts) => {
        for (const item of drafts) {
          item.position.x = now.position.x + d.x;
          item.position.y = now.position.y + d.y;
          item.attachedTo = mount.id;
          // Only position follows the mount: hiding, locking, deleting or
          // copying the mount leaves the rider alone.
          item.disableAttachmentBehavior = ["VISIBLE", "SCALE", "ROTATION", "DELETE", "LOCKED", "COPY"];
          // Draw the rider on top of the mount.
          if (mountItem && item.zIndex <= mountItem.zIndex) item.zIndex = mountItem.zIndex + 1;
        }
      });
      return `${label} is riding ${mount.name} at col ${sq.col} row ${sq.row}; moving ${mount.name} moves both`;
    }
    case "dismount": {
      if (!tok.attachedTo) throw new Error(`${tok.name} isn't riding anything`);
      const riding = tok.ridingName || "its mount";
      const { item: now, bounds } = await liveToken(tok.id);
      const d = cmd.col !== undefined ? moveDelta(bounds, origin, dpi, cmd.col, cmd.row) : { x: 0, y: 0 };
      await OBR.scene.items.updateItems([tok.id], (drafts) => {
        for (const item of drafts) {
          delete item.attachedTo;
          delete item.disableAttachmentBehavior;
          item.position.x = now.position.x + d.x;
          item.position.y = now.position.y + d.y;
        }
      });
      const where = cmd.col !== undefined ? ` to col ${cmd.col} row ${cmd.row}` : "";
      return `${label} got off ${riding}${where}`;
    }
    case "note": {
      // Kept in the token's metadata, which Owlbear never draws, so players
      // don't see it on screen. (It isn't encrypted: don't put secrets in it.)
      await OBR.scene.items.updateItems([tok.id], (drafts) => {
        for (const item of drafts) {
          if (cmd.value) item.metadata[NOTE_KEY] = cmd.value;
          else delete item.metadata[NOTE_KEY];
        }
      });
      return cmd.value ? `noted on ${label}: ${cmd.value}` : `cleared the note on ${label}`;
    }
    case "init": {
      await OBR.scene.items.updateItems([tok.id], (drafts) => {
        for (const item of drafts) {
          if (cmd.value === "off") {
            delete item.metadata[INIT_KEY];
          } else {
            const old = item.metadata[INIT_KEY];
            item.metadata[INIT_KEY] = { count: cmd.value, active: old ? Boolean(old.active) : false };
          }
        }
      });
      return cmd.value === "off"
        ? `took ${label} out of initiative`
        : `set ${label} initiative to ${cmd.value}`;
    }
    case "label": {
      // The label is the text players see under the token; the item's name
      // stays as the GM-only name, so the panel can show both.
      await OBR.scene.items.updateItems([tok.id], (drafts) => {
        for (const item of drafts) {
          item.text.type = "PLAIN";
          item.text.plainText = cmd.value;
          item.text.richText = [{ type: "paragraph", children: [{ text: cmd.value }] }];
        }
      });
      return cmd.value ? `labelled ${label} "${cmd.value}"` : `removed the label from ${label}`;
    }
    case "dist": {
      const other = resolveTarget(cmd.other, snapshot.tokens);
      if (other.error) throw new Error(other.error);
      const b = other.token;
      const up = (t) => altitudeFromNote(t.note);
      const feet = pfDistance({ ...tok, alt: up(tok) }, { ...b, alt: up(b) });
      const heights = [tok, b]
        .filter((t) => up(t) > 0)
        .map((t) => `${t.name} ${up(t)} ft up`);
      const extra = heights.length ? ` (${heights.join(", ")}, from notes)` : "";
      return `${tok.name} to ${b.name}: ${feet} ft${extra}`;
    }
    case "focus": {
      // Leave 6 squares of room on each side so the area around is visible.
      const pad = 6 * dpi;
      const { bounds: b } = await liveToken(tok.id);
      await OBR.viewport.animateToBounds({
        min: { x: b.min.x - pad, y: b.min.y - pad },
        max: { x: b.max.x + pad, y: b.max.y + pad },
        width: b.width + 2 * pad,
        height: b.height + 2 * pad,
        center: { x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2 },
      });
      return `zoomed your view to ${label} (players' views don't change)`;
    }
    default:
      throw new Error(`unknown command ${cmd.verb}`);
  }
}

/** Passes the Initiative Tracker's turn on, exactly as its "next" button does. */
async function passTurn() {
  const items = await OBR.scene.items.getItems();
  const entries = items
    .filter((i) => isImage(i))
    .map((i) => ({ item: i, meta: i.metadata[INIT_KEY] }))
    .filter(({ meta }) => meta && typeof meta.count === "string" && typeof meta.active === "boolean")
    .map(({ item, meta }) => ({ id: item.id, count: meta.count, active: meta.active, name: displayName(item) }));
  const nextId = nextTurn(entries);
  if (!nextId) throw new Error("no one is in initiative");
  await OBR.scene.items.updateItems(
    entries.map((e) => e.id),
    (drafts) => {
      for (const item of drafts) item.metadata[INIT_KEY].active = item.id === nextId;
    },
  );
  const who = entries.find((e) => e.id === nextId);
  return `turn passed to ${who.name} (${who.count})`;
}

/** Commands that are safe to send twice: a second try lands on the same result. */
const RETRYABLE = ["move", "hide", "show", "lock", "unlock", "init", "label", "note", "mount", "dismount"];

/**
 * Runs a command, trying once more after a short pause if Owlbear refuses it.
 * (Once, the last "show" in a long batch failed with no message at all.)
 */
async function runWithRetry(cmd) {
  try {
    return await runCommand(cmd);
  } catch (err) {
    const nameProblem = err instanceof Error && /^No token|matches \d+ tokens/.test(err.message);
    if (!RETRYABLE.includes(cmd.verb) || nameProblem) throw err;
    await new Promise((r) => setTimeout(r, 400));
    snapshot = await readScene();
    return await runCommand(cmd);
  }
}

/** Runs each line in order; returns the log lines it wrote. */
async function runAll(text) {
  const results = [];
  // Start from the board as it is now, not the last refresh.
  snapshot = await readScene();
  for (const line of text.split("\n")) {
    const cmd = parseCommand(line);
    if (cmd === null) continue;
    if (cmd.error) {
      results.push(log(`${line.trim()}: ${cmd.error}`, false));
      continue;
    }
    try {
      results.push(log(await runWithRetry(cmd)));
      // Re-read so the next line sees the change (positions, new copies).
      snapshot = await readScene();
    } catch (err) {
      results.push(log(`${line.trim()}: ${errorText(err)}`, false));
    }
  }
  render(snapshot);
  return results;
}

// A text channel for an assistant driving the GM's browser: a script in the
// Owlbear page posts { tablePanel: "run", id, text } (or "state") to this
// frame and gets back { tablePanel: "reply", id, results, state }, with no
// typing or screenshots. Only the Owlbear page that hosts this panel is
// listened to: other extensions run in frames of their own origin and are
// ignored. It can do nothing the command box can't, and only for a GM.
const OWLBEAR_ORIGINS = ["https://www.owlbear.rodeo", "https://owlbear.rodeo"];
window.addEventListener("message", async (event) => {
  const data = event.data;
  if (!data || typeof data !== "object" || typeof data.tablePanel !== "string") return;
  if (event.source !== window.parent || !OWLBEAR_ORIGINS.includes(event.origin)) return;
  if (mainEl.hidden) return; // not the GM
  const reply = (extra) =>
    window.parent.postMessage(
      { tablePanel: "reply", id: data.id, version: $("version").textContent, stats, ...extra },
      event.origin,
    );
  try {
    if (data.tablePanel === "run" && typeof data.text === "string") {
      const results = await runAll(data.text);
      reply({ results, state: stateText(snapshot) });
    } else if (data.tablePanel === "state") {
      snapshot = await readScene();
      render(snapshot);
      reply({ results: [], state: stateText(snapshot) });
    }
  } catch (err) {
    reply({ results: ["FAILED: " + errorText(err)], state: stateText(snapshot) });
  }
});

formEl.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = inputEl.value;
  inputEl.value = "";
  await runAll(text);
});

// Ctrl+Enter runs the box too.
inputEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    formEl.requestSubmit();
  }
});

// Subscribe once and never unsubscribe: the SDK's unsubscribe tells Owlbear
// to stop sending item changes to this whole extension, not just to one
// listener, so re-subscribing on every role check left the list without
// change events. The handlers check the role instead.
let isGM = false;
const stats = { changeEvents: 0, refreshes: 0 };
function onSceneChange() {
  stats.changeEvents += 1;
  if (isGM) scheduleRefresh();
}

async function applyRole() {
  isGM = (await OBR.player.getRole()) === "GM";
  gmOnlyEl.hidden = isGM;
  mainEl.hidden = !isGM;
  if (!isGM) {
    // Players never get the list: it would show hidden tokens.
    snapshot = null;
    stateEl.textContent = "";
    return;
  }
  await refresh();
}

OBR.onReady(() => {
  OBR.scene.items.onChange(onSceneChange);
  OBR.scene.grid.onChange(onSceneChange);
  OBR.scene.onReadyChange(onSceneChange);
  applyRole();
  let lastRole = null;
  OBR.player.onChange((player) => {
    if (player.role !== lastRole) {
      lastRole = player.role;
      applyRole();
    }
  });
});
