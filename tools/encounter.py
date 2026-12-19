#!/usr/bin/env python3
"""Encounter tracker for running Pathfinder 1e fights quickly.

Monster stats live in a small JSON file written before the fight (see
encounter.example.json). Then, mid-fight:

  encounter.py FILE init                         roll initiative for every monster
  encounter.py FILE attack "Golem A" full --vs 36 [--vs-touch 27]
                                                 roll an attack routine; hit / miss /
                                                 near miss (by 4 or less) against an AC
  encounter.py FILE hit "Golem A" 31 34 --type bludgeoning
                                                 apply damage (DR handled), track HP
  encounter.py FILE status                       every monster's HP and condition
  encounter.py FILE roll 1d100                   any dice expression

HP changes are saved back to FILE. Output is for the GM: it shows the numbers.
Tell players only the totals and how hurt things look.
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


def condition(hp, max_hp):
    """How hurt it looks, for telling players."""
    if hp <= 0:
        return "destroyed"
    frac = hp / max_hp
    if frac > 0.9:
        return "barely scratched"
    if frac > 0.5:
        return "hurt"
    if frac > 0.25:
        return "badly hurt"
    return "barely standing"


def attack(monster, routine, vs=None, vs_touch=None, rng=RNG, start=1):
    """Rolls a routine's attacks from number `start` on, stopping after a near
    miss: the player may get a reaction (Crane Riposte, say) and rolls it
    before the rest. Returns printable lines."""
    lines = []
    attacks = monster["attacks"][routine]
    for n, atk in enumerate(attacks[start - 1:], start):
        d20 = rng.randint(1, 20)
        total = d20 + atk["bonus"]
        target = vs_touch if atk.get("touch") and vs_touch is not None else vs
        threat_min = atk.get("crit", [20, 2])[0]
        mult = atk.get("crit", [20, 2])[1]
        line = f"#{n} {atk['name']}: d20 {d20} + {atk['bonus']} = {total}"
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
                ctotal = c + atk["bonus"]
                confirmed = c != 1 and (c == 20 or target is None or ctotal >= target)
                line += f" | THREAT: confirm d20 {c} = {ctotal}"
                if confirmed:
                    extra = sum(roll(atk["damage"], rng)[0] for _ in range(mult - 1))
                    line += f" CONFIRMED, x{mult} total {dmg + extra}"
                else:
                    line += " not confirmed"
            if atk.get("riders"):
                line += " | " + fill(rng.choice(atk["riders"]), rng)
            elif atk.get("rider"):
                line += " | " + fill(atk["rider"], rng)
        lines.append(line)
        if "NEAR MISS" in line and n < len(attacks):
            lines.append(f"PAUSE: let the player roll their reaction first; then continue with --from {n + 1}")
            break
    return lines


def apply_hits(monster, amounts, dmg_type=None):
    """Applies each hit in order, with DR. Returns printable lines."""
    lines = []
    dr = monster.get("dr")
    for i, amount in enumerate(amounts, 1):
        if monster["hp"] <= 0:
            lines.append(f"hit {i}: {amount} -- already destroyed, wasted")
            continue
        taken = amount
        note = ""
        if dr and not (dmg_type and dmg_type in dr.get("bypass", [])):
            taken = max(0, amount - dr["amount"])
            note = f" (DR {dr['amount']}/{' or '.join(dr.get('bypass', [])) or '-'})"
        monster["hp"] -= taken
        lines.append(
            f"hit {i}: {amount} -> {taken} taken{note}; HP {max(monster['hp'], 0)}/{monster['max_hp']}"
            f" ({condition(monster['hp'], monster['max_hp'])})"
        )
    return lines


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("file")
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("init")
    sub.add_parser("status")
    a = sub.add_parser("attack")
    a.add_argument("monster")
    a.add_argument("routine")
    a.add_argument("--vs", type=int, help="target AC")
    a.add_argument("--vs-touch", type=int, help="target touch AC, for touch attacks")
    a.add_argument("--from", dest="start", type=int, default=1, help="continue the routine from this attack")
    h = sub.add_parser("hit")
    h.add_argument("monster")
    h.add_argument("amounts", type=int, nargs="+")
    h.add_argument("--type", help="damage type or material, e.g. bludgeoning, adamantine")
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
            print(f"{name} [{m.get('real', '')}]: HP {max(m['hp'], 0)}/{m['max_hp']}"
                  f" ({condition(m['hp'], m['max_hp'])}), AC {m.get('ac')}")
    elif args.cmd == "attack":
        name = find(args.monster)
        m = monsters[name]
        if args.routine not in m["attacks"]:
            sys.exit(f"{name} has no routine {args.routine!r}; has: {', '.join(m['attacks'])}")
        print(f"{name}, {args.routine}:")
        for line in attack(m, args.routine, args.vs, args.vs_touch, start=args.start):
            print("  " + line)
    elif args.cmd == "hit":
        name = find(args.monster)
        print(f"{name}:")
        for line in apply_hits(monsters[name], args.amounts, args.type):
            print("  " + line)
        with open(args.file, "w") as f:
            json.dump(enc, f, indent=2)
    return 0


if __name__ == "__main__":
    sys.exit(main())
