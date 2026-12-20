import copy
import json
import os
import random
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "tools"))
import encounter  # noqa: E402

with open(os.path.join(HERE, "..", "tools", "encounter.example.json")) as f:
    EXAMPLE = json.load(f)


class FixedRng:
    """Returns the queued numbers for randint, the first option for choice."""

    def __init__(self, *numbers):
        self.numbers = list(numbers)

    def randint(self, lo, hi):
        n = self.numbers.pop(0)
        assert lo <= n <= hi, (n, lo, hi)
        return n

    def choice(self, options):
        return options[0]


class Dice(unittest.TestCase):
    def test_roll(self):
        self.assertEqual(encounter.roll("2d8+8", FixedRng(3, 5)), (16, [3, 5]))
        self.assertEqual(encounter.roll("d20", FixedRng(7)), (7, [7]))
        self.assertEqual(encounter.roll("1d6-1", FixedRng(1)), (0, [1]))
        self.assertEqual(encounter.roll("5", FixedRng()), (5, []))
        with self.assertRaises(ValueError):
            encounter.roll("two dice")

    def test_fill(self):
        self.assertEqual(encounter.fill("+{1d6} {acid|cold}", FixedRng(4)), "+4 acid")

    def test_ranges(self):
        rng = random.Random(1)
        for _ in range(200):
            total, dice = encounter.roll("8d6", rng)
            self.assertTrue(8 <= total <= 48 and len(dice) == 8)


class Attacks(unittest.TestCase):
    def setUp(self):
        self.golem = copy.deepcopy(EXAMPLE["monsters"]["Golem A"])

    def test_near_miss_pauses_the_routine(self):
        # Slam 1: 14+19=33 vs 36, a miss by 3: stop so the player can riposte.
        lines = encounter.attack(self.golem, "full", vs=36, rng=FixedRng(14))
        self.assertIn("#1 slam", lines[0])
        self.assertIn("MISS vs 36 by 3 -- NEAR MISS", lines[0])
        self.assertIn("--from 2", lines[1])
        self.assertEqual(len(lines), 2)
        # Then slam 2: 19+19=38 hits for 7+7+8 = 22.
        lines = encounter.attack(self.golem, "full", vs=36, rng=FixedRng(19, 7, 7, 4), start=2)
        self.assertIn("#2 slam", lines[0])
        self.assertIn("HIT vs 36", lines[0])
        self.assertIn("= 22", lines[0])
        self.assertIn("+4 acid", lines[0])

    def test_near_miss_on_last_attack_needs_no_pause(self):
        lines = encounter.attack(self.golem, "slam", vs=36, rng=FixedRng(14))
        self.assertEqual(len(lines), 1)

    def test_no_pause_rolls_the_whole_routine(self):
        # A near miss on slam 1 doesn't stop it when the target has no reaction.
        lines = encounter.attack(self.golem, "full", vs=36, rng=FixedRng(14, 2), pause=False)
        self.assertEqual(len(lines), 2)
        self.assertIn("#2 slam", lines[1])

    def test_pause_names_the_reaction(self):
        lines = encounter.attack(self.golem, "full", vs=36, rng=FixedRng(14), reaction="Crane Riposte")
        self.assertIn("(Crane Riposte)", lines[1])

    def test_to_rolls_part_of_a_routine(self):
        # Attack 1 only, so attack 2 can go at someone else.
        lines = encounter.attack(self.golem, "full", vs=5, rng=FixedRng(10, 1, 1, 1), stop=1)
        self.assertEqual(len(lines), 1)
        self.assertIn("#1 slam", lines[0])
        with self.assertRaises(ValueError):
            encounter.attack(self.golem, "full", vs=5, start=2, stop=1)

    def test_wide_miss_is_not_near(self):
        lines = encounter.attack(self.golem, "slam", vs=36, rng=FixedRng(2))
        self.assertIn("by 15", lines[0])
        self.assertNotIn("NEAR", lines[0])

    def test_natural_rolls(self):
        self.assertIn("natural 1", encounter.attack(self.golem, "slam", vs=5, rng=FixedRng(1))[0])
        # Natural 20 hits a 40 AC; the confirm roll of 1 fails.
        line = encounter.attack(self.golem, "slam", vs=40, rng=FixedRng(20, 4, 4, 1, 1))[0]
        self.assertIn("HIT (natural 20)", line)
        self.assertIn("not confirmed", line)

    def test_touch_attack_uses_touch_ac(self):
        line = encounter.attack(self.golem, "bomb", vs=36, vs_touch=27, rng=FixedRng(12, *[3] * 8))[0]
        self.assertIn("HIT vs 27", line)
        self.assertIn("= 24", line)


class Damage(unittest.TestCase):
    def test_dr_applies_unless_bypassed(self):
        flesh = copy.deepcopy(EXAMPLE["monsters"]["Golem B"])
        # The real fight: whip hits of 36, 34, 32 against DR 5/adamantine.
        lines = encounter.apply_hits(flesh, [36, 34, 32, 34], "bludgeoning")
        self.assertIn("31 taken", lines[0])
        self.assertIn("HP 19/79", lines[1])
        self.assertIn("destroyed", lines[2])
        self.assertIn("wasted", lines[3])

        alch = copy.deepcopy(EXAMPLE["monsters"]["Golem A"])
        lines = encounter.apply_hits(alch, [30], "bludgeoning")
        self.assertIn("30 taken", lines[0])  # bludgeoning gets through
        lines = encounter.apply_hits(alch, [30], "slashing")
        self.assertIn("20 taken", lines[0])

    def test_condition_words(self):
        self.assertEqual(encounter.condition(79, 79), "barely scratched")
        self.assertEqual(encounter.condition(27, 79), "badly hurt")
        self.assertEqual(encounter.condition(1, 79), "barely standing")
        self.assertEqual(encounter.condition(0, 79), "destroyed")


class Targets(unittest.TestCase):
    def test_pc_by_name(self):
        ac, touch, pause, reaction, label, dr = encounter.target_of(EXAMPLE, "brannoc", None, False)
        self.assertEqual((ac, touch, pause, reaction, label, dr), (32, 27, True, "Crane Riposte", "Brannoc", 0))

    def test_pc_without_reaction_never_pauses(self):
        _, _, pause, reaction, _, dr = encounter.target_of(EXAMPLE, "Sela", None, False)
        self.assertFalse(pause)
        self.assertIsNone(reaction)
        self.assertEqual(dr, 2)

    def test_plain_ac_pauses_unless_told_not_to(self):
        self.assertTrue(encounter.target_of(EXAMPLE, "25", None, False)[2])
        self.assertFalse(encounter.target_of(EXAMPLE, "25", None, True)[2])

    def test_unknown_pc(self):
        with self.assertRaises(SystemExit):
            encounter.target_of(EXAMPLE, "Nobody", None, False)


class Healing(unittest.TestCase):
    def test_heal_caps_at_max(self):
        golem = {"hp": 90, "max_hp": 96}
        self.assertIn("healed 6; HP 96/96", encounter.heal(golem, 10))

    def test_heal_from_below_zero_starts_at_zero(self):
        golem = {"hp": -4, "max_hp": 96}
        self.assertIn("HP 5/96", encounter.heal(golem, 5))


class Modifiers(unittest.TestCase):
    def test_mod_changes_every_roll(self):
        flier = copy.deepcopy(EXAMPLE["monsters"]["Flier"])
        # 15 + 8 - 4 = 19: misses AC 21, where 15 + 8 = 23 would have hit.
        lines = encounter.attack(flier, "spikes", 21, rng=FixedRng(15), mod=-4, stop=1)
        self.assertIn("d20 15 + 8 -4 = 19", lines[0])
        self.assertIn("MISS vs 21 by 2", lines[0])

    def test_pc_dr_comes_off_each_hit(self):
        flier = copy.deepcopy(EXAMPLE["monsters"]["Flier"])
        # Attack 1: d20 15 hits AC 18, damage die 6 -> 11, 9 after DR 2.
        # Attack 2: d20 1 misses outright.
        lines = encounter.attack(flier, "spikes", 18, rng=FixedRng(15, 6, 1), dr=2, stop=2)
        self.assertIn("= 11 | after DR 2: 9", lines[0])
        self.assertIn("MISS (natural 1)", lines[1])

    def test_dr_comes_off_the_multiplied_crit(self):
        oni = copy.deepcopy(EXAMPLE["monsters"]["Oni"])
        # d20 19 threatens, damage dice 4+4+4 -> 22, confirm d20 10 -> 24 hits.
        lines = encounter.attack(oni, "sword", 20, rng=FixedRng(19, 4, 4, 4, 10), dr=2)
        self.assertIn("CONFIRMED, x2 total 44 | after DR 2: 42", lines[0])


class Ammo(unittest.TestCase):
    def test_ammo_counts_down_and_runs_out(self):
        flier = copy.deepcopy(EXAMPLE["monsters"]["Flier"])
        flier["ammo"]["spikes"] = 2
        lines = encounter.attack(flier, "spikes", 30, rng=FixedRng(2, 2), pause=False)
        self.assertIn("(1 spikes left)", lines[0])
        self.assertIn("(0 spikes left)", lines[1])
        self.assertEqual(lines[2], "#3 spike: out of spikes")
        self.assertEqual(flier["ammo"]["spikes"], 0)


class Regeneration(unittest.TestCase):
    def test_goes_below_zero_and_counts_back_up(self):
        oni = copy.deepcopy(EXAMPLE["monsters"]["Oni"])
        oni["hp"] = 2
        lines = encounter.apply_hits(oni, [32])
        self.assertIn("HP -30/92 (down, regenerating)", lines[0])
        self.assertIn("HP -25/92", encounter.heal(oni, 5))
        # Damage still lands while it is down.
        self.assertIn("HP -35/92", encounter.apply_hits(oni, [10])[0])

    def test_without_regeneration_it_stays_destroyed(self):
        golem = copy.deepcopy(EXAMPLE["monsters"]["Golem B"])
        golem["hp"] = 3
        self.assertIn("HP 0/79 (destroyed)", encounter.apply_hits(golem, [10])[0])


if __name__ == "__main__":
    unittest.main()
