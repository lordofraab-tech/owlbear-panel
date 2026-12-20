import { test } from "node:test";
import assert from "node:assert/strict";
import {
  gridOrigin,
  boundsToSquare,
  moveDelta,
  parseCommand,
  resolveTarget,
  formatToken,
  displayName,
  nextTurn,
  altitudeFromNote,
  pfDistance,
  errorText,
  riderSquare,
  onMount,
  parseArea,
  burstSquares,
  coneSquares,
  lineSquares,
  tokensIn,
  outline,
} from "../src/logic.js";

const DPI = 150;
// A box in scene pixels: top-left corner (x, y), size w x h squares.
const box = (x, y, w, h) => ({
  min: { x, y },
  max: { x: x + w * DPI, y: y + h * DPI },
  width: w * DPI,
  height: h * DPI,
});

test("map origin snaps to the grid", () => {
  assert.deepEqual(gridOrigin(null, DPI), { x: 0, y: 0 });
  assert.deepEqual(gridOrigin(box(302, -148, 32, 30), DPI), { x: 300, y: -150 });
});

test("squares are counted from the map's top-left as 1,1", () => {
  const origin = { x: 300, y: -150 };
  // 1x1 token in the map's top-left square
  assert.deepEqual(
    pick(boundsToSquare(box(300, -150, 1, 1), origin, DPI)),
    { col: 1, row: 1, w: 1, h: 1 },
  );
  // 3x3 token whose top-left square is col 10, row 4
  const x = 300 + 9 * DPI, y = -150 + 3 * DPI;
  assert.deepEqual(pick(boundsToSquare(box(x, y, 3, 3), origin, DPI)), { col: 10, row: 4, w: 3, h: 3 });
  // Tiny (half-square) token centred in col 5, row 2
  const t = box(300 + 4.25 * DPI, -150 + 1.25 * DPI, 0.5, 0.5);
  assert.deepEqual(pick(boundsToSquare(t, origin, DPI)), { col: 5, row: 2, w: 0.5, h: 0.5 });
  // Slightly off-grid token still reads as the nearest square
  assert.deepEqual(pick(boundsToSquare(box(300 + 2 * DPI + 20, -150 - 15, 1, 1), origin, DPI)), { col: 3, row: 1, w: 1, h: 1 });
});

test("moving then reading back gives the requested square", () => {
  const origin = { x: 0, y: 0 };
  for (const [w, col, row] of [[1, 12, 7], [2, 3, 3], [3, 1, 1], [0.5, 8, 20]]) {
    const start = box(1234, 567, w, w);
    const d = moveDelta(start, origin, DPI, col, row);
    const moved = box(start.min.x + d.x, start.min.y + d.y, w, w);
    const sq = boundsToSquare(moved, origin, DPI);
    assert.equal(sq.col, col, `col for ${w}x${w}`);
    assert.equal(sq.row, row, `row for ${w}x${w}`);
  }
  // A 1x1 token lands exactly on the grid lines
  const d = moveDelta(box(10, 10, 1, 1), origin, DPI, 2, 3);
  assert.deepEqual({ x: 10 + d.x, y: 10 + d.y }, { x: 150, y: 300 });
});

test("parseCommand", () => {
  assert.equal(parseCommand("   "), null);
  assert.equal(parseCommand("# a note"), null);
  assert.deepEqual(parseCommand("move Goblin Archer 12,7"), { verb: "move", target: "Goblin Archer", col: 12, row: 7 });
  assert.deepEqual(parseCommand("MOVE @ab12 3 , 4"), { verb: "move", target: "@ab12", col: 3, row: 4 });
  assert.deepEqual(parseCommand("copy Giant Spider 1,1"), { verb: "copy", target: "Giant Spider", col: 1, row: 1 });
  assert.deepEqual(parseCommand("hide Mimic"), { verb: "hide", target: "Mimic" });
  assert.deepEqual(parseCommand("init Goblin 15"), { verb: "init", target: "Goblin", value: "15" });
  assert.deepEqual(parseCommand("init Goblin OFF"), { verb: "init", target: "Goblin", value: "off" });
  assert.deepEqual(parseCommand("add 12,7"), { verb: "add", search: "", col: 12, row: 7 });
  assert.deepEqual(parseCommand("add Giant Spider 3,4"), { verb: "add", search: "Giant Spider", col: 3, row: 4 });
  assert.ok(parseCommand("add Goblin").error);
  assert.ok(parseCommand("move Goblin").error);
  assert.ok(parseCommand("move 12,7").error);
  assert.ok(parseCommand("init Goblin").error);
  assert.ok(parseCommand("teleport Goblin").error);
  assert.deepEqual(parseCommand("delete Beast A"), { verb: "delete", target: "Beast A" });
  assert.deepEqual(parseCommand("remove @ab12"), { verb: "delete", target: "@ab12" });
  assert.ok(parseCommand("delete").error);
  assert.deepEqual(parseCommand("note Ogre = flying 30 ft up"), { verb: "note", target: "Ogre", value: "flying 30 ft up" });
  assert.deepEqual(parseCommand("note Ogre off"), { verb: "note", target: "Ogre", value: "" });
  assert.deepEqual(parseCommand("label Ogre = Brute"), { verb: "label", target: "Ogre", value: "Brute" });
  assert.match(parseCommand("note Ogre").error, /note Goblin = /);
});

test("resolveTarget", () => {
  const tokens = [
    { id: "aaaa1111", name: "Goblin" },
    { id: "bbbb2222", name: "Goblin" },
    { id: "cccc3333", name: "Goblin Archer" },
    { id: "dddd4444", name: "Mimic" },
  ];
  assert.equal(resolveTarget("mimic", tokens).token.id, "dddd4444");
  assert.equal(resolveTarget("Mim", tokens).token.id, "dddd4444");
  assert.equal(resolveTarget("goblin archer", tokens).token.id, "cccc3333");
  assert.equal(resolveTarget("@bbbb", tokens).token.id, "bbbb2222");
  assert.match(resolveTarget("Goblin", tokens).error, /matches 2 tokens/);
  assert.match(resolveTarget("Dragon", tokens).error, /No token/);
});

test("displayName prefers the label text", () => {
  assert.equal(displayName({ name: "token_1 (27)", text: { plainText: "Asp" } }), "Asp");
  assert.equal(displayName({ name: "Asp", text: { plainText: "" } }), "Asp");
  assert.equal(displayName({ name: "", text: { plainText: "" } }), "(unnamed)");
});

function pick({ col, row, w, h }) {
  return { col, row, w, h };
}

test("label: parse, find by either name, list both", () => {
  assert.deepEqual(parseCommand("label Flesh Golem = Golem B"), { verb: "label", target: "Flesh Golem", value: "Golem B" });
  assert.deepEqual(parseCommand("label @2d8a = Golem B"), { verb: "label", target: "@2d8a", value: "Golem B" });
  assert.deepEqual(parseCommand("label Golem B off"), { verb: "label", target: "Golem B", value: "" });
  assert.ok(parseCommand("label Golem B").error);
  assert.ok(parseCommand("label = Golem B").error);
  assert.ok(parseCommand("label Golem B =").error);

  const tokens = [
    { id: "aaaa1111", name: "Golem B", realName: "Flesh Golem" },
    { id: "bbbb2222", name: "Golem C", realName: "Flesh Golem" },
    { id: "cccc3333", name: "Golem A", realName: "Alchemical Golem" },
  ];
  assert.equal(resolveTarget("golem b", tokens).token.id, "aaaa1111");
  assert.equal(resolveTarget("Alchemical", tokens).token.id, "cccc3333");
  assert.match(resolveTarget("Flesh Golem", tokens).error, /matches 2 tokens/);

  const line = formatToken({ id: "aaaa1111", name: "Golem B", realName: "Flesh Golem", col: 12, row: 15, w: 2, h: 2, layer: "CHARACTER", visible: true, locked: false });
  assert.match(line, /Golem B \[Flesh Golem\]/);
  const plain = formatToken({ id: "dddd4444", name: "Brannoc", realName: "Brannoc", col: 1, row: 1, w: 1, h: 1, layer: "CHARACTER", visible: true, locked: false });
  assert.doesNotMatch(plain, /\[/);
  assert.doesNotMatch(plain, /note:/);
  const noted = formatToken({ id: "eeee5555", name: "Brute", col: 3, row: 3, w: 2, h: 2, layer: "CHARACTER", visible: false, locked: false, note: "flying 30 ft up" });
  assert.match(noted, /HIDDEN \| note: flying 30 ft up$/);
});

test("next and dist parse", () => {
  assert.deepEqual(parseCommand("next"), { verb: "next" });
  assert.ok(parseCommand("next Goblin").error);
  assert.deepEqual(parseCommand("dist Beast A to Sela"), { verb: "dist", target: "Beast A", other: "Sela" });
  assert.deepEqual(parseCommand("distance @ab12 to Brannoc"), { verb: "dist", target: "@ab12", other: "Brannoc" });
  assert.ok(parseCommand("dist Beast A").error);
});

test("next turn follows the tracker: highest first, ties in scene order, wraps", () => {
  const e = (id, count, active = false) => ({ id, count, active });
  // Nobody active yet: the highest roll starts.
  assert.equal(nextTurn([e("a", "12"), e("b", "20"), e("c", "5")]), "b");
  // Ties keep scene order: x comes before y.
  assert.equal(nextTurn([e("w", "27", true), e("x", "26"), e("y", "26")]), "x");
  assert.equal(nextTurn([e("w", "27"), e("x", "26", true), e("y", "26")]), "y");
  // Last one wraps to the top.
  assert.equal(nextTurn([e("w", "27"), e("x", "6", true)]), "w");
  assert.equal(nextTurn([]), null);
});

test("altitude comes from notes", () => {
  assert.equal(altitudeFromNote("flying 20 ft up, 12 spikes left"), 20);
  assert.equal(altitudeFromNote("hovering 30 feet up"), 30);
  assert.equal(altitudeFromNote("prone, confused"), 0);
  assert.equal(altitudeFromNote(""), 0);
});

test("Pathfinder distance between tokens, with altitude", () => {
  const t = (col, row, size = 1, alt = 0) => ({ col, row, fw: size, fh: size, alt });
  assert.equal(pfDistance(t(5, 5), t(6, 5)), 5); // adjacent
  assert.equal(pfDistance(t(5, 5), t(6, 6)), 5); // adjacent diagonally
  assert.equal(pfDistance(t(5, 5), t(5, 5)), 0);
  assert.equal(pfDistance(t(1, 1), t(3, 3)), 15); // two diagonals: 5 + 10
  assert.equal(pfDistance(t(1, 1), t(1, 9)), 40);
  // A Large flier 20 ft up, 8 squares east and 3 north of a Medium PC.
  assert.equal(pfDistance(t(14, 11), t(22, 7, 2, 20)), 55);
  // Directly overhead: the flier's lowest square is 4 squares above the PC's.
  assert.equal(pfDistance(t(5, 5), t(5, 5, 1, 20)), 20);
});

test("errors read well even when Owlbear throws a non-Error", () => {
  assert.equal(errorText(new Error("boom")), "boom");
  assert.equal(errorText("busy"), "busy");
  assert.equal(errorText({ code: 429 }), '{"code":429}');
  assert.equal(errorText(undefined), "undefined");
});

test("mount and dismount parse", () => {
  assert.deepEqual(parseCommand("mount Sela on Warhorse"), { verb: "mount", target: "Sela", other: "Warhorse" });
  assert.deepEqual(parseCommand("mount Sela on Big Warhorse 23,15"), { verb: "mount", target: "Sela", other: "Big Warhorse", col: 23, row: 15 });
  assert.ok(parseCommand("mount Sela").error);
  assert.deepEqual(parseCommand("dismount Sela"), { verb: "dismount", target: "Sela" });
  assert.deepEqual(parseCommand("dismount Sela 20,15"), { verb: "dismount", target: "Sela", col: 20, row: 15 });
  assert.ok(parseCommand("dismount").error);
});

test("the rider's square sits under the mount", () => {
  const horse = { col: 22, row: 14, fw: 2, fh: 2 };
  const rider = (col, row) => ({ col, row, fw: 1, fh: 1 });
  // Already on the mount: stays put.
  assert.deepEqual(riderSquare(rider(23, 15), horse, null), { col: 23, row: 15 });
  // Off the mount: goes to its top-left square.
  assert.deepEqual(riderSquare(rider(10, 3), horse, null), { col: 22, row: 14 });
  // A square asked for must be on the mount.
  assert.deepEqual(riderSquare(rider(10, 3), horse, { col: 23, row: 14 }), { col: 23, row: 14 });
  assert.match(riderSquare(rider(10, 3), horse, { col: 24, row: 14 }).error, /isn't on the mount/);
  // The list says who rides what.
  const line = formatToken({ id: "ffff6666", name: "Sela", col: 23, row: 15, w: 1, h: 1, layer: "CHARACTER", visible: true, locked: false, ridingName: "Warhorse" });
  assert.match(line, /riding Warhorse/);
});

test("aoe, draw and clear parse", () => {
  assert.deepEqual(parseCommand("aoe burst 20 at Beast A"), {
    verb: "aoe", shape: "burst", color: null, gm: false, feet: 20, at: { token: "Beast A" },
  });
  assert.deepEqual(parseCommand("aoe spread 10 ft at 12,7 red gm"), {
    verb: "aoe", shape: "burst", color: "red", gm: true, feet: 10, at: { col: 12, row: 7 },
  });
  const cone = parseCommand("aoe cone 30 from Sela toward 20,10");
  assert.equal(cone.shape, "cone");
  assert.deepEqual(cone.from, { token: "Sela" });
  assert.deepEqual(cone.toward, { col: 20, row: 10 });
  assert.equal(parseCommand("aoe line 120 from Sela to Beast C").shape, "line");
  assert.deepEqual(parseCommand("draw rect 10,4 to 14,6 blue").b, { col: 14, row: 6 });
  assert.equal(parseCommand("draw circle 15 at Warhorse").feet, 15);
  assert.ok(parseCommand("aoe burst at Beast A").error);
  assert.ok(parseCommand("draw blob 5 at 1,1").error);
  assert.deepEqual(parseCommand("clear all"), { verb: "clear", value: "all" });
  assert.ok(parseCommand("clear").error);
});

test("bursts follow the Pathfinder count", () => {
  const corner = { corner: true, col: 10, row: 10 };
  // 5 ft from a corner: the 4 squares touching it.
  assert.deepEqual(new Set(burstSquares(corner, 5)), new Set(["9,9", "10,9", "9,10", "10,10"]));
  // 10 ft: a 4x4 block without its corners.
  const ten = new Set(burstSquares(corner, 10));
  assert.equal(ten.size, 12);
  assert.ok(!ten.has("8,8") && ten.has("8,9"));
  // 20 ft: rows of 2, 6, 6, 8, 8, 6, 6, 2.
  const rows = {};
  for (const k of burstSquares(corner, 20)) rows[k.split(",")[1]] = (rows[k.split(",")[1]] || 0) + 1;
  assert.deepEqual(Object.keys(rows).sort((a, b) => a - b).map((r) => rows[r]), [2, 6, 6, 8, 8, 6, 6, 2]);
  // Around a Large creature: its own 4 squares plus a 5-ft ring = 4x4.
  assert.equal(burstSquares({ col: 5, row: 5, fw: 2, fh: 2 }, 5).length, 16);
});

test("cones and lines", () => {
  const me = { col: 10, row: 10, fw: 1, fh: 1 };
  const east = { col: 20, row: 10, fw: 1, fh: 1 };
  const se = { col: 20, row: 20, fw: 1, fh: 1 };
  // A 15-ft cone straight east: everything is in front of the caster, 3 squares deep.
  const cone = coneSquares(me, east, 15);
  assert.ok(cone.every((k) => Number(k.split(",")[0]) > 10));
  assert.ok(cone.includes("11,10") && cone.includes("13,10") && !cone.includes("14,10"));
  // A diagonal cone is a quarter of a burst from the caster's corner.
  assert.equal(coneSquares(me, se, 10).length, 3);
  // Lines: 30 ft is 6 squares straight, 4 diagonally (5+10+5+10).
  assert.deepEqual(lineSquares(me, east, 30), ["11,10", "12,10", "13,10", "14,10", "15,10", "16,10"]);
  assert.deepEqual(lineSquares(me, se, 30), ["11,11", "12,12", "13,13", "14,14"]);
});

test("tokens caught and outlines", () => {
  const area = new Set(["5,5", "6,5"]);
  const toks = [
    { name: "In", col: 6, row: 5, fw: 1, fh: 1 },
    { name: "Big", col: 4, row: 4, fw: 2, fh: 2 }, // covers 5,5
    { name: "Out", col: 9, row: 9, fw: 1, fh: 1 },
  ];
  assert.deepEqual(tokensIn(area, toks).map((t) => t.name), ["In", "Big"]);
  // Two squares side by side make one 6-corner loop.
  const loops = outline(area);
  assert.equal(loops.length, 1);
  assert.equal(loops[0].length, 6);
  // A ring of 8 squares has an outer and an inner loop.
  const ring = new Set(["1,1", "2,1", "3,1", "1,2", "3,2", "1,3", "2,3", "3,3"]);
  assert.equal(outline(ring).length, 2);
});

test("a rider is on its mount only if every square is", () => {
  const horse = { col: 22, row: 14, fw: 2, fh: 2 };
  const one = (col, row) => ({ col, row, fw: 1, fh: 1 });
  assert.ok(onMount(one(22, 14), horse));
  assert.ok(onMount(one(23, 15), horse));
  assert.ok(!onMount(one(24, 15), horse)); // one step east, off the mount
  assert.ok(!onMount(one(21, 14), horse));
  assert.ok(onMount({ col: 22, row: 14, fw: 2, fh: 2 }, horse)); // Large on Large
  assert.ok(!onMount({ col: 23, row: 14, fw: 2, fh: 2 }, horse));
});
