// Pure helpers with no Owlbear calls, so Node can test them (see test/).
//
// Coordinates: squares are counted from the map's top-left square, which is
// column 1, row 1. A token's (col, row) is the top-left square of its
// footprint, so a 3x3 token at col 10 row 4 covers cols 10-12 and rows 4-6.

/** Metadata key used by Owlbear's built-in Initiative Tracker extension. */
export const INIT_KEY = "rodeo.owlbear.initiative-tracker/metadata";

/** Where the panel keeps a token's GM-only note (players' screens never show it). */
export const NOTE_KEY = "com.github.lordofraab-tech.owlbear-panel/note";

/** Layers that hold tokens the panel lists and can act on. */
export const TOKEN_LAYERS = ["CHARACTER", "MOUNT", "PROP"];

export function displayName(item) {
  const text = item.text && item.text.plainText;
  return ((text || item.name || "").trim()) || "(unnamed)";
}

export function shortId(id) {
  return id.slice(0, 6);
}

/** How many whole squares a token's footprint covers (Tiny tokens count as 1). */
export function footprint(sizeInSquares) {
  return Math.max(1, Math.round(sizeInSquares));
}

/**
 * The top-left square of the map, in scene pixels, snapped to Owlbear's grid
 * so our numbering lines up with the grid lines Owlbear draws.
 * mapBounds is null when the scene has no map; then the scene origin is used.
 */
export function gridOrigin(mapBounds, dpi) {
  if (!mapBounds) return { x: 0, y: 0 };
  return {
    x: Math.round(mapBounds.min.x / dpi) * dpi,
    y: Math.round(mapBounds.min.y / dpi) * dpi,
  };
}

/** Bounds (scene pixels) -> { col, row, w, h, fw, fh } in squares. */
export function boundsToSquare(bounds, origin, dpi) {
  const w = bounds.width / dpi;
  const h = bounds.height / dpi;
  const fw = footprint(w);
  const fh = footprint(h);
  const cx = (bounds.min.x + bounds.max.x) / 2;
  const cy = (bounds.min.y + bounds.max.y) / 2;
  return {
    col: Math.round((cx - origin.x) / dpi - fw / 2) + 1,
    row: Math.round((cy - origin.y) / dpi - fh / 2) + 1,
    w: Math.round(w * 10) / 10,
    h: Math.round(h * 10) / 10,
    fw,
    fh,
  };
}

/**
 * How far (scene pixels) to shift a token so its footprint's top-left square
 * becomes (col, row). Small tokens end up centred in their square.
 */
export function moveDelta(bounds, origin, dpi, col, row) {
  const fw = footprint(bounds.width / dpi);
  const fh = footprint(bounds.height / dpi);
  const cx = (bounds.min.x + bounds.max.x) / 2;
  const cy = (bounds.min.y + bounds.max.y) / 2;
  const targetX = origin.x + (col - 1 + fw / 2) * dpi;
  const targetY = origin.y + (row - 1 + fh / 2) * dpi;
  return { x: targetX - cx, y: targetY - cy };
}

const COORDS = /\s+(-?\d+)\s*,\s*(-?\d+)\s*$/;

/**
 * Parse one command line. Returns { verb, target, col?, row?, value? }
 * or { error }. Blank lines and lines starting with # return null.
 *
 *   add [search words] <col>,<row>   (opens your Owlbear asset picker)
 *   move <token> <col>,<row>
 *   copy <token> <col>,<row>
 *   hide <token> | show <token> | lock <token> | unlock <token>
 *   delete <token>   (or remove)
 *   init <token> <number|off>
 *   label <token> = <text> | label <token> off
 *   note <token> = <text> | note <token> off
 *   focus <token>
 *   mount <rider> on <mount> [<col>,<row>]   (the rider moves with the mount)
 *   dismount <rider> [<col>,<row>]
 *   next   (pass the Initiative Tracker's turn on, like its "next" button)
 *   dist <token> to <token>   (Pathfinder distance, with altitude from notes)
 *
 * <token> is a name (case doesn't matter) or @ plus the start of its id.
 */
export function parseCommand(line) {
  const text = line.trim();
  if (!text || text.startsWith("#")) return null;
  const space = text.indexOf(" ");
  const verb = (space === -1 ? text : text.slice(0, space)).toLowerCase();
  let rest = space === -1 ? "" : text.slice(space + 1).trim();

  if (verb === "add") {
    // add <col>,<row>  or  add <search words> <col>,<row>
    const m = (" " + rest).match(COORDS);
    if (!m) return { error: 'add: put the square last, like "add 12,7" or "add Goblin 12,7"' };
    const search = (" " + rest).slice(0, m.index).trim();
    return { verb, search, col: Number(m[1]), row: Number(m[2]) };
  }
  if (verb === "move" || verb === "copy") {
    const m = (" " + rest).match(COORDS);
    if (!m) return { error: `${verb}: put the square last, like "${verb} Goblin 12,7"` };
    const target = (" " + rest).slice(0, m.index).trim();
    if (!target) return { error: `${verb}: which token?` };
    return { verb, target, col: Number(m[1]), row: Number(m[2]) };
  }
  if (verb === "mount") {
    // mount <rider> on <mount>   or   mount <rider> on <mount> <col>,<row>
    const m = (" " + rest).match(COORDS);
    const body = m ? (" " + rest).slice(0, m.index).trim() : rest;
    const on = body.match(/^(.+?)\s+on\s+(.+)$/i);
    if (!on) return { error: 'mount: write "mount Sela on Warhorse" (a square on the mount can go last)' };
    const cmd = { verb, target: on[1].trim(), other: on[2].trim() };
    if (m) Object.assign(cmd, { col: Number(m[1]), row: Number(m[2]) });
    return cmd;
  }
  if (verb === "dismount") {
    const m = (" " + rest).match(COORDS);
    const target = m ? (" " + rest).slice(0, m.index).trim() : rest;
    if (!target) return { error: "dismount: which rider?" };
    return m ? { verb, target, col: Number(m[1]), row: Number(m[2]) } : { verb, target };
  }
  if (verb === "next") {
    if (rest) return { error: 'next takes nothing after it: it passes the turn like the tracker\'s button' };
    return { verb };
  }
  if (verb === "dist" || verb === "distance") {
    const m = rest.match(/^(.+?)\s+to\s+(.+)$/i);
    if (!m) return { error: 'dist: write "dist Goblin to Sela"' };
    return { verb: "dist", target: m[1].trim(), other: m[2].trim() };
  }
  if (verb === "remove") return parseCommand("delete " + rest);
  if (["hide", "show", "lock", "unlock", "focus", "delete"].includes(verb)) {
    if (!rest) return { error: `${verb}: which token?` };
    return { verb, target: rest };
  }
  if (verb === "label" || verb === "note") {
    // label <token> = <text>   or   label <token> off   (note works the same)
    const example = verb === "label" ? "Bandit A" : "flying 30 ft up";
    const eq = rest.indexOf("=");
    if (eq !== -1) {
      const target = rest.slice(0, eq).trim();
      const value = rest.slice(eq + 1).trim();
      if (!target) return { error: `${verb}: which token?` };
      if (!value) return { error: `${verb}: put the text after "=", or use "${verb} <token> off"` };
      return { verb, target, value };
    }
    const off = rest.match(/\s+off$/i);
    if (off && rest.slice(0, off.index).trim()) return { verb, target: rest.slice(0, off.index).trim(), value: "" };
    return { error: `${verb}: write "${verb} Goblin = ${example}" or "${verb} Goblin off"` };
  }
  if (verb === "init") {
    const m = rest.match(/\s+(-?\d+(?:\.\d+)?|off)$/i);
    if (!m) return { error: 'init: put the roll last, like "init Goblin 15" or "init Goblin off"' };
    const target = rest.slice(0, m.index).trim();
    if (!target) return { error: "init: which token?" };
    return { verb, target, value: m[1].toLowerCase() };
  }
  return { error: `Unknown command "${verb}". Try add, move, copy, hide, show, lock, unlock, delete, init, label, note, focus, mount, dismount, next or dist.` };
}

/**
 * Who goes next, the way the Initiative Tracker's own "next" button decides:
 * entries ({ id, count, active }) in scene order, sorted by count, highest
 * first, ties kept in scene order; the turn moves one place down and wraps.
 * Returns the id that should be active, or null if no one is in initiative.
 */
export function nextTurn(entries) {
  if (entries.length === 0) return null;
  const sorted = [...entries].sort((a, b) => parseFloat(b.count) - parseFloat(a.count));
  const now = sorted.findIndex((e) => e.active);
  return sorted[(now + 1) % sorted.length].id;
}

/**
 * The square a rider should sit on, as { col, row }: the one asked for (it
 * must be under the mount), else where the rider is if that's under the
 * mount, else the mount's top-left square. Returns { error } for a square
 * off the mount. rider/mount: { col, row, fw, fh }; at: { col, row } or null.
 */
export function riderSquare(rider, mount, at) {
  const under = (c, r) =>
    c >= mount.col && c <= mount.col + mount.fw - rider.fw && r >= mount.row && r <= mount.row + mount.fh - rider.fh;
  if (at) {
    if (!under(at.col, at.row)) {
      return { error: `col ${at.col} row ${at.row} isn't on the mount (it covers cols ${mount.col}-${mount.col + mount.fw - 1}, rows ${mount.row}-${mount.row + mount.fh - 1})` };
    }
    return { col: at.col, row: at.row };
  }
  if (under(rider.col, rider.row)) return { col: rider.col, row: rider.row };
  return { col: mount.col, row: mount.row };
}

/** Feet off the ground, read from a note like "flying 20 ft up" (0 if none). */
export function altitudeFromNote(note) {
  const m = (note || "").match(/(\d+)\s*(?:ft|feet|')\s*(?:up|high|in the air|aloft)/i);
  return m ? Number(m[1]) : 0;
}

/** Squares strictly between two spans [a1, a2] and [b1, b2], plus one (1 = adjacent). */
function gap(a1, a2, b1, b2) {
  if (b1 > a2) return b1 - a2;
  if (a1 > b2) return a1 - b2;
  return 0;
}

/** Pathfinder distance in feet for steps x and y, every second diagonal costing double. */
function pfFeet(x, y) {
  const long = Math.max(x, y);
  const short = Math.min(x, y);
  return 5 * (long + Math.floor(short / 2));
}

/**
 * Distance in feet between two tokens' nearest squares, the way Pathfinder
 * counts it (alternating diagonals), with altitude as a third axis.
 * Each token: { col, row, fw, fh, alt (feet off the ground) }. A token is
 * treated as fw squares tall, so a Large creature on the ground fills 0-10 ft.
 * Adjacent tokens are 5 ft apart; overlapping ones are 0.
 */
export function pfDistance(a, b) {
  const dx = gap(a.col, a.col + a.fw - 1, b.col, b.col + b.fw - 1);
  const dy = gap(a.row, a.row + a.fh - 1, b.row, b.row + b.fh - 1);
  const az = Math.round((a.alt || 0) / 5);
  const bz = Math.round((b.alt || 0) / 5);
  const dz = gap(az, az + a.fw - 1, bz, bz + b.fw - 1);
  const flat = pfFeet(dx, dy) / 5;
  return pfFeet(flat, dz);
}

/** A readable message for anything thrown, including non-Error values. */
export function errorText(err) {
  if (err && typeof err.message === "string" && err.message) return err.message;
  if (typeof err === "string" && err) return err;
  try {
    const json = JSON.stringify(err);
    if (json && json !== "{}") return json;
  } catch {
    // fall through
  }
  return String(err);
}

/**
 * Find the one token a target names. tokens: [{ id, name }].
 * Order: @id prefix, exact name, then a name that starts with the target.
 * Returns { token } or { error } (no match, or more than one).
 */
export function resolveTarget(target, tokens) {
  const t = target.trim().toLowerCase();
  let matches;
  if (t.startsWith("@")) {
    const prefix = t.slice(1);
    matches = tokens.filter((k) => k.id.toLowerCase().startsWith(prefix));
  } else {
    // A token answers to its label (what players see) or its GM-only name.
    const names = (k) => [k.name, k.realName].filter(Boolean).map((n) => n.toLowerCase());
    matches = tokens.filter((k) => names(k).includes(t));
    if (matches.length === 0) {
      matches = tokens.filter((k) => names(k).some((n) => n.startsWith(t)));
    }
  }
  if (matches.length === 1) return { token: matches[0] };
  if (matches.length === 0) return { error: `No token called "${target}".` };
  const ids = matches.map((k) => `@${shortId(k.id)} (${k.name})`).join(", ");
  return { error: `"${target}" matches ${matches.length} tokens: ${ids}. Use the @id.` };
}

/** One line of the token list. */
export function formatToken(tok) {
  const flags = [];
  if (!tok.visible) flags.push("HIDDEN");
  if (tok.locked) flags.push("locked");
  if (tok.ridingName) flags.push(`riding ${tok.ridingName}`);
  if (tok.init !== undefined) flags.push(`init ${tok.init}${tok.initActive ? " (their turn)" : ""}`);
  return [
    `@${shortId(tok.id)}`,
    tok.realName && tok.realName !== tok.name ? `${tok.name} [${tok.realName}]` : tok.name,
    `col ${tok.col} row ${tok.row}`,
    `${tok.w}x${tok.h}`,
    tok.layer,
    ...flags,
    ...(tok.note ? [`note: ${tok.note}`] : []),
  ].join(" | ");
}
