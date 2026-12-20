#!/usr/bin/env python3
"""Encounter tracker for running Pathfinder 1e fights quickly.

Monster stats live in a small JSON file written before the fight (see
encounter.example.json). Then, mid-fight:

  encounter.py FILE init                         roll initiative for every monster
  encounter.py FILE attack "Golem A" full --vs 36 [--vs-touch 27]
                                                 roll an attack routine; hit / miss /
                                                 near miss (by 4 or less) against an AC
  encounter.py FILE attack "Golem A" full --vs Brannoc
                                                 the same, against a PC listed under
                                                 "pcs" in FILE (their AC, touch AC, and
                                                 whether a near miss gives them a reaction)
      --from N / --to N   roll only part of the routine, e.g. to split it
                          between two targets: --to 1, then --from 2
      --no-pause          don't stop at a near miss (the target has no reaction)
      --mod N             add N to every attack roll, e.g. --mod -4 for shooting
                          into melee; a PC's "dr" in the file comes off each hit
  encounter.py FILE hit "Golem A" 31 34 --type bludgeoning
                                                 apply damage (DR handled), track HP
  encounter.py FILE heal "Golem A" 5             give HP back (regeneration, healing)
  encounter.py FILE status                       every monster's HP and condition
  encounter.py FILE roll 1d100                   any dice expression

HP changes and ammo (e.g. "ammo": {"spikes": 24}, used by attacks marked
"ammo": "spikes") are saved back to FILE. A monster with "regeneration" can go
below 0 HP and stays only down, not dead, until something that stops it.
Output is for the GM: it shows the numbers. Tell players only the totals and
how hurt things look.
"""

import argparse
import json
import random
import re
import sys

RNG = random.SystemRandom()
DICE = re.compile(r"^\s*(\d*)d(\d+)\s*([+-]\s*\d+)?\s*$|^\s*([+-]?\d+)\s*$")


def roll(expr, rng=RNG):
    """Rolls "2d8+8", "1d6", "8d6" or a flat number. Returns (total, dice list)."""
    m = DICE.match(expr)
    if not m:
        raise ValueError(f"can't read dice {expr!r}")
    if m.group(4) is not None:
        return int(m.group(4)), []
    count = int(m.group(1) or 1)
    sides = int(m.group(2))
    mod = int((m.group(3) or "0").replace(" ", ""))
    dice = [rng.randint(1, sides) for _ in range(count)]
    return sum(dice) + mod, dice


def fill(template, rng=RNG):
    """Expands {XdY+Z} (rolled) and {a|b|c} (one picked) inside a rider text."""
    def one(m):
        inner = m.group(1)
        if "|" in inner:
            return rng.choice(inner.split("|"))
        total, _ = roll(inner, rng)
        return str(total)
    return re.sub(r"\{([^{}]+)\}", one, template)


def condition(hp, max_hp, regenerates=False):
    """How hurt it looks, for telling players."""
    if hp <= 0:
        return "down, regenerating" if regenerates else "destroyed"
    frac = hp / max_hp
    if frac > 0.9:
        return "barely scratched"
    if frac > 0.5:
        return "hurt"
    if frac > 0.25:
        return "badly hurt"
    return "barely standing"


def attack(monster, routine, vs=None, vs_touch=None, rng=RNG, start=1, stop=None,
           pause=True, reaction=None, mod=0, dr=0):
    """Rolls a routine's attacks numbered `start` to `stop` (default: the
    last). With `pause`, stops after a near miss so the player can roll a
    reaction (Crane Riposte, say) before the rest. `mod` is added to every
    roll; `dr` (the target's DR/-) comes off each hit's damage unless the
    attack is marked "energy". Attacks marked "ammo" use up the monster's
    "ammo" count. Returns printable lines."""
    lines = []
    attacks = monster["attacks"][routine]
    last = len(attacks) if stop is None else stop
    if not 1 <= start <= last <= len(attacks):
        raise ValueError(f"{routine} has attacks 1 to {len(attacks)}; asked for {start} to {last}")
    for n, atk in enumerate(attacks[start - 1:last], start):
        kind = atk.get("ammo")
        if kind:
            left = monster.get("ammo", {}).get(kind, 0)
            if left <= 0:
                lines.append(f"#{n} {atk['name']}: out of {kind}")
                break
            monster["ammo"][kind] = left - 1
        bonus = atk["bonus"] + mod
        d20 = rng.randint(1, 20)
        total = d20 + bonus
        target = vs_touch if atk.get("touch") and vs_touch is not None else vs
        threat_min = atk.get("crit", [20, 2])[0]
        mult = atk.get("crit", [20, 2])[1]
        shown = f"{atk['bonus']}" + (f" {mod:+d}" if mod else "")
        line = f"#{n} {atk['name']}: d20 {d20} + {shown} = {total}"
        hit = None
        if d20 == 1:
            hit, verdict = False, "MISS (natural 1)"
        elif d20 == 20:
            hit, verdict = True, "HIT (natural 20)"
        elif target is None:
            verdict = "(no AC given)"
        elif total >= target:
            hit, verdict = True, f"HIT vs {target}"
        else:
            short = target - total
            hit = False
            verdict = f"MISS vs {target} by {short}" + (" -- NEAR MISS (4 or less)" if short <= 4 else "")
        line += f" -> {verdict}"
        if hit is not False:
            dmg, dice = roll(atk["damage"], rng)
            line += f" | damage {atk['damage']} {dice} = {dmg}"
            if d20 >= threat_min:
                c = rng.randint(1, 20)
                ctotal = c + bonus
                confirmed = c != 1 and (c == 20 or target is None or ctotal >= target)
                line += f" | THREAT: confirm d20 {c} = {ctotal}"
                if confirmed:
                    # House rule: roll once and multiply, instead of rolling again.
                    dmg *= mult
                    line += f" CONFIRMED, x{mult} total {dmg}"
                else:
                    line += " not confirmed"
            if dr and not atk.get("energy"):
                line += f" | after DR {dr}: {max(0, dmg - dr)}"
            if atk.get("riders"):
                line += " | " + fill(rng.choice(atk["riders"]), rng)
            elif atk.get("rider"):
                line += " | " + fill(atk["rider"], rng)
        if kind:
            line += f" ({monster['ammo'][kind]} {kind} left)"
        lines.append(line)
        if pause and "NEAR MISS" in line and n < last:
            what = f" ({reaction})" if reaction else ""
            lines.append(f"PAUSE: let the player roll their reaction first{what}; then continue with --from {n + 1}")
            break
    return lines


def apply_hits(monster, amounts, dmg_type=None):
    """Applies each hit in order, with DR. Returns printable lines."""
    lines = []
    dr = monster.get("dr")
    regen = bool(monster.get("regeneration"))
    for i, amount in enumerate(amounts, 1):
        if monster["hp"] <= 0 and not regen:
            lines.append(f"hit {i}: {amount} -- already destroyed, wasted")
            continue
        taken = amount
        note = ""
        if dr and not (dmg_type and dmg_type in dr.get("bypass", [])):
            taken = max(0, amount - dr["amount"])
            note = f" (DR {dr['amount']}/{' or '.join(dr.get('bypass', [])) or '-'})"
        monster["hp"] -= taken
        lines.append(
            f"hit {i}: {amount} -> {taken} taken{note}; HP {shown_hp(monster)}/{monster['max_hp']}"
            f" ({condition(monster['hp'], monster['max_hp'], regen)})"
        )
    return lines


def shown_hp(monster):
    """HP as the GM should read it: below 0 only for a regenerating monster."""
    return monster["hp"] if monster.get("regeneration") else max(monster["hp"], 0)


def heal(monster, amount):
    """Gives back HP, up to the maximum. A regenerating monster counts up from
    wherever it is, even below 0. Returns a printable line."""
    regen = bool(monster.get("regeneration"))
    before = monster["hp"] if regen else max(monster["hp"], 0)
    monster["hp"] = min(monster["max_hp"], before + amount)
    return (f"healed {monster['hp'] - before}; HP {monster['hp']}/{monster['max_hp']}"
            f" ({condition(monster['hp'], monster['max_hp'], regen)})")


def target_of(enc, vs, vs_touch, no_pause):
    """--vs is an AC or a PC's name from the file's "pcs". Returns
    (ac, touch_ac, pause, reaction, label, dr)."""
    if vs is None or re.fullmatch(r"-?\d+", vs):
        ac = None if vs is None else int(vs)
        return ac, vs_touch, not no_pause, None, f"AC {ac}" if ac is not None else "no AC", 0
    pcs = enc.get("pcs", {})
    for name, pc in pcs.items():
        if name.lower() == vs.lower():
            reaction = pc.get("reacts")
            touch = vs_touch if vs_touch is not None else pc.get("touch")
            return pc["ac"], touch, bool(reaction) and not no_pause, reaction or None, name, pc.get("dr", 0)
    sys.exit(f"--vs {vs!r} is not a number or a PC in the file; PCs: {', '.join(pcs) or 'none'}")


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("file")
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("init")
    sub.add_parser("status")
    a = sub.add_parser("attack")
    a.add_argument("monster")
    a.add_argument("routine")
    a.add_argument("--vs", help='target AC, or a PC\'s name from the file\'s "pcs"')
    a.add_argument("--vs-touch", type=int, help="target touch AC, for touch attacks")
    a.add_argument("--from", dest="start", type=int, default=1, help="continue the routine from this attack")
    a.add_argument("--to", dest="stop", type=int, help="stop after this attack")
    a.add_argument("--no-pause", action="store_true", help="don't stop at a near miss")
    a.add_argument("--mod", type=int, default=0, help="add to every attack roll, e.g. -4 shooting into melee")
    h = sub.add_parser("hit")
    h.add_argument("monster")
    h.add_argument("amounts", type=int, nargs="+")
    h.add_argument("--type", help="damage type or material, e.g. bludgeoning, adamantine")
    hl = sub.add_parser("heal")
    hl.add_argument("monster")
    hl.add_argument("amount", type=int)
    r = sub.add_parser("roll")
    r.add_argument("expr")
    args = p.parse_args(argv)

    if args.cmd == "roll":
        total, dice = roll(args.expr)
        print(f"{args.expr}: {dice} = {total}")
        return 0

    with open(args.file) as f:
        enc = json.load(f)
    monsters = enc["monsters"]

    def find(name):
        for key in monsters:
            if key.lower() == name.lower():
                return key
        sys.exit(f"no monster called {name!r}; have: {', '.join(monsters)}")

    if args.cmd == "init":
        for name, m in monsters.items():
            d = RNG.randint(1, 20)
            print(f"{name}: d20 {d} {m.get('init', 0):+d} = {d + m.get('init', 0)}")
    elif args.cmd == "status":
        for name, m in monsters.items():
            ammo = "".join(f", {n} {k}" for k, n in m.get("ammo", {}).items())
            print(f"{name} [{m.get('real', '')}]: HP {shown_hp(m)}/{m['max_hp']}"
                  f" ({condition(m['hp'], m['max_hp'], bool(m.get('regeneration')))}), AC {m.get('ac')}{ammo}")
    elif args.cmd == "attack":
        name = find(args.monster)
        m = monsters[name]
        if args.routine not in m["attacks"]:
            sys.exit(f"{name} has no routine {args.routine!r}; has: {', '.join(m['attacks'])}")
        ac, touch, pause, reaction, label, dr = target_of(enc, args.vs, args.vs_touch, args.no_pause)
        try:
            lines = attack(m, args.routine, ac, touch, start=args.start, stop=args.stop,
                           pause=pause, reaction=reaction, mod=args.mod, dr=dr)
        except ValueError as e:
            sys.exit(str(e))
        print(f"{name}, {args.routine}, vs {label}" + (f" (DR {dr})" if dr else "") + ":")
        for line in lines:
            print("  " + line)
        if m.get("ammo"):
            with open(args.file, "w") as f:
                json.dump(enc, f, indent=2)
    elif args.cmd == "hit":
        name = find(args.monster)
        print(f"{name}:")
        for line in apply_hits(monsters[name], args.amounts, args.type):
            print("  " + line)
        with open(args.file, "w") as f:
            json.dump(enc, f, indent=2)
    elif args.cmd == "heal":
        name = find(args.monster)
        print(f"{name}: {heal(monsters[name], args.amount)}")
        with open(args.file, "w") as f:
            json.dump(enc, f, indent=2)
    return 0


if __name__ == "__main__":
    sys.exit(main())
