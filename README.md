# Table Panel (Owlbear Rodeo extension)

A GM panel for Owlbear Rodeo. It lists every token in the open scene by grid square and runs simple typed commands, so tokens can be placed exactly without dragging.

It's built so Claude (through Claude in Chrome) can read the board as text and move things reliably. It works just as well by hand.

## What the panel shows

```
GRID: SQUARE, 5ft squares, 150 px per square, diagonals ALTERNATING
MAP: "Crypt Level 1", 32 x 30 squares (col 1 row 1 = top-left)
TOKENS: 2 (col/row = top-left square of the token)
@3f9a1c | Goblin Archer | col 12 row 7 | 1x1 | CHARACTER | init 15
@b20e44 | Mimic | col 4 row 18 | 1x1 | PROP | HIDDEN
```

- Squares are counted from the map's top-left square, which is col 1, row 1.
- A token's col/row is the top-left square it covers, so a 3x3 token at col 10 row 4 covers cols 10–12 and rows 4–6.
- Only the GM sees the list. Players see "This panel is for the GM", because the list includes hidden tokens.

## Commands

One per line. Press **Run** or Ctrl+Enter.

| Command | What it does |
|---|---|
| `add <col>,<row>` or `add <search> <col>,<row>` | Opens your Owlbear asset picker (filtered by the search words); the token you pick is placed with its top-left square there |
| `move <token> <col>,<row>` | Moves the token so its top-left square is there |
| `copy <token> <col>,<row>` | Adds a copy of a token already in the scene |
| `hide <token>` / `show <token>` | Hides or shows the token from players |
| `lock <token>` / `unlock <token>` | Locks or unlocks it |
| `delete <token>` (or `remove`) | Deletes the token from the scene, with anything attached to it. Useful for clearing fallen monsters. There is no undo in the panel; Owlbear's own Ctrl+Z still works |
| `init <token> <roll>` / `init <token> off` | Sets or clears its number in Owlbear's Initiative Tracker |
| `label <token> = <text>` / `label <token> off` | Sets the label players see under the token (e.g. `label Flesh Golem = Golem B`), so you can name monsters without giving them away. The panel lists it as `Golem B [Flesh Golem]`, and either name works in commands |
| `note <token> = <text>` / `note <token> off` | A GM-only note shown in the panel's list (e.g. `note Ogre = flying 30 ft up`). Unlike a label, players' screens and the Initiative Tracker don't show it. It's stored in the scene unencrypted, so don't put real secrets in it |
| `focus <token>` | Zooms your own view to the token (players' views don't change) |
| `mount <rider> on <mount>` (optionally `<col>,<row>`) | Puts the rider on the mount and attaches it, so moving the mount (by command or by dragging) carries the rider along. The rider keeps its square if it's already on the mount; otherwise it goes to the square given, or the mount's top-left square. Only position is shared: hiding, locking, copying or deleting the mount leaves the rider alone |
| `dismount <rider>` (optionally `<col>,<row>`) | Detaches the rider, leaving it where it is or moving it to the square given. Dragging a rider off its mount does the same by itself: while the panel is open, any rider no longer fully on the mount's squares is unlinked |
| `aoe burst <ft> at <token or col,row>` | Shades the squares a Pathfinder burst, spread or emanation covers and lists the tokens inside. Around a token it spreads out from the token's edges; at `col,row` it starts from the grid corner at the top-left of that square, so `aoe burst 5 at 12,7` covers the 4 squares around that corner |
| `aoe cone <ft> from <x> toward <y>` / `aoe line <ft> from <x> toward <y>` | A Pathfinder cone (a quarter circle from the caster's corner facing the target) or line (every square on the way to the target, out to the length). `<x>` and `<y>` are tokens or squares |
| `draw circle <ft> at <x>` / `draw rect <col,row> to <col,row>` | A plain highlight: a smooth circle around a token or square, or a block of squares |
| ... `red`, `blue`, ... / ... `gm` | End any `aoe` or `draw` with a colour (red, orange, yellow, green, blue, purple, white, black) and/or `gm` to keep it hidden from players. Templates are orange and highlights yellow by default. Drawings sit under the tokens, locked, until cleared |
| `clear <number>` / `clear all` | Removes drawings the panel made (their numbers are in the list). Drawings made by hand are never touched |
| `next` | Passes the turn in Owlbear's Initiative Tracker, exactly as its "next" button does (highest roll first, ties in the tracker's order, wrapping to the top) |
| `dist <token> to <token>` | Distance in feet between the two tokens' nearest squares, counted the Pathfinder way (every second diagonal costs 10 ft). Height comes from a note like `flying 20 ft up`, and a token is as tall as it is wide, so a Large creature on the ground fills 0-10 ft |

`<token>` is the token's name (case doesn't matter, and the start of a name works if only one token matches) or `@` plus the start of its id from the list. When two tokens share a name, use the id.

## Driving it from a script

For an assistant (or you, in DevTools) working in the GM's browser, the panel also takes commands as messages, so nothing has to be typed or read off the screen. Paste [tools/drive.js](tools/drive.js) into the Owlbear room page with the panel open, then:

```js
await tablePanel("move Goblin 12,7\ninit Goblin 15") // results, then the token list
await tablePanel()                                  // just a fresh token list
tablePanel("add Goblin 12,7", { wait: false })       // add waits on the asset picker
```

The panel only listens to the Owlbear page that hosts it (checked by origin and frame), so other extensions can't send it commands, and it only answers for a GM. It can do nothing the command box can't.

## Running a fight faster

**Stage monsters before play.** Add each fight's monsters ahead of time with `add`, `hide` them and park them at the map's edge. During play one message brings each in (`move Golem A 17,9` then `show Golem A`), with no asset picker. Use `copy` for more of the same monster. Give them neutral labels with `label`.

**Track the fight with [tools/encounter.py](tools/encounter.py).** Write the monsters' stats into a JSON file first (copy [tools/encounter.example.json](tools/encounter.example.json); keep real ones in `encounters/`, which git ignores). Then:

```bash
python3 tools/encounter.py encounters/lab.json init
python3 tools/encounter.py encounters/lab.json attack "Golem A" full --vs 36 --vs-touch 27
python3 tools/encounter.py encounters/lab.json attack "Golem A" full --vs Brannoc
python3 tools/encounter.py encounters/lab.json attack "Golem A" full --vs Sela --to 1
python3 tools/encounter.py encounters/lab.json attack Flier spikes --vs Sela --mod -4
python3 tools/encounter.py encounters/lab.json hit "Golem B" 36 34 --type bludgeoning
python3 tools/encounter.py encounters/lab.json heal "Golem B" 5
python3 tools/encounter.py encounters/lab.json status
```

`attack` rolls every attack in the routine, says hit or miss against the AC given, flags misses by 4 or less (for Crane Riposte and similar) and stops there so the player can roll their reaction before the rest (continue with `--from N`), rolls damage, crit confirmations and riders. Crits follow the house rule: damage is rolled once and multiplied.

`--vs` takes an AC or the name of a PC listed under `"pcs"` in the file, with their AC, touch AC and, in `"reacts"`, the reaction a near miss gives them. Against a PC with no `"reacts"` the routine never pauses; against a bare AC add `--no-pause` for the same. `--to N` stops after attack N, so a routine can be split between targets: decide who gets which attacks first, then roll `--to 1` against one and `--from 2` against the other. `--mod N` adds N to every roll in the routine, e.g. `--mod -4` for shooting into melee. A PC's `"dr"` in `"pcs"` (DR/—) is taken off each hit's damage, crits included, unless the attack is marked `"energy": true`. An attack marked `"ammo": "spikes"` uses up one of the monster's `"ammo": {"spikes": 24}`, saved back to the file, and the routine stops when it runs out. `heal` gives HP back, for regeneration or healing. A monster with `"regeneration"` can go below 0 HP and counts back up from there; it shows as "down, regenerating" rather than destroyed. `hit` applies damage with DR (skipped when `--type` names something that bypasses it), saves the new HP, and says how hurt the monster looks in words you can tell players. The output shows the numbers, so it's for the GM.

## Install in Owlbear

1. In Owlbear Rodeo, open your profile, then **Extensions → Add Custom Extension**.
2. Paste `https://lordofraab-tech.github.io/owlbear-panel/manifest.json`.
3. In a room, open the extensions menu and turn on **Table Panel**. Its grid icon appears in the top-left toolbar.

## Develop

```bash
npm install
npm test        # logic tests (Node's built-in test runner)
npm run build   # bundles src/ into docs/, which GitHub Pages serves
```

`docs/` is committed on purpose: GitHub Pages serves the built files from it. After changing `src/`, run the build and commit `docs/` too.
