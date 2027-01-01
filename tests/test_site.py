import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import generate_bash_stats_site as site

PEOPLE = {n: (n, n + ".html", n != "Julie") for n in ("Bobby", "Tommy", "Kevin B", "Julie")}
GAMES = {"Cornhole": ("Cornhole", "cornhole.html", True)}


def row(**changes):
    r = {"Year": "2026", "Time": "14:05", "Game": "Cornhole", "Winning Team": "Bobby",
         "Losing Team": "Tommy", "Score": "21-15", "Notes": ""}
    r.update(changes)
    return r


class FindProblems(unittest.TestCase):
    def problems(self, **changes):
        return site.find_problems([row(**changes)], PEOPLE, GAMES)

    def test_good_rows(self):
        self.assertEqual(self.problems(), [])
        self.assertEqual(self.problems(Score=""), [])
        self.assertEqual(self.problems(Score="136-85- 75"), [])

    def test_bad_rows(self):
        for changes, expected in [
            ({"Score": "7-Nov"}, "score"),
            ({"Year": "26"}, "year"),
            ({"Time": "25:00"}, "time"),
            ({"Game": "Cornhoel"}, "Did you mean 'Cornhole'"),
            ({"Winning Team": "Kevin"}, "Did you mean 'Kevin B'"),
            ({"Losing Team": ""}, "at least one winner"),
            ({"Losing Team": "Tommy, Bobby"}, "more than once"),
        ]:
            with self.subTest(changes):
                found = self.problems(**changes)
                self.assertEqual(len(found), 1, found)
                self.assertIn(expected, found[0])


    def test_live_result_added_twice(self):
        found = site.find_problems([row(**{"Live ID": "abc"})] * 2, PEOPLE, GAMES)
        self.assertEqual(found, ["games.csv row 3: this live result is already in the file"])
        self.assertEqual(site.find_problems([row(**{"Live ID": ""})] * 2, PEOPLE, GAMES), [])


class ComputeStats(unittest.TestCase):
    def test_hidden_people(self):
        rows = [row(**{"Winning Team": "Bobby, Julie"})]
        totals = site.compute_stats(rows, PEOPLE)[1]
        self.assertEqual(dict(totals), {"Bobby": [1, 0], "Tommy": [0, 1]})


if __name__ == "__main__":
    unittest.main()
