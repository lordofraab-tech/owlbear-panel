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
