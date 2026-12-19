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
  return { error: `Unknown command "${verb}". Try add, move, copy, hide, show, lock, unlock, delete, init, label, note or focus.` };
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
