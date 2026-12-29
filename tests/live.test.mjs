// Checks the live page's rules, and that its rankings match the main site.
// Build first, then: SITE_DIR=docs node --test tests/live.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cleanName, likelyDuplicate, percent, rankings, resultProblem } from "../live/liveStats.js";

const dir = process.env.SITE_DIR ?? "docs";

test("live rankings match the rankings page", () => {
  const site = JSON.parse(readFileSync(`${dir}/liveData.json`, "utf8"));
  const page = readFileSync(`${dir}/index.html`, "utf8");
  const shown = [...page.matchAll(/<td>([^<]*)<\/td><td><a [^>]*>([^<]*)<\/a><\/td><td>([^<]*)<\/td><td>(\d+)%/g)]
    .map(([, place, name, record, pct]) => [place === "&ndash;", name, record, Number(pct)]);
  const { ranked, unranked } = rankings(
    site.results.map(([game, winners, losers]) => ({ game, winners, losers })),
    new Set(site.people.filter((p) => !p.show).map((p) => p.name)),
    new Set(site.games.filter((g) => !g.counts).map((g) => g.name)), site.minGames);
  const row = (isUnranked) => (t) => [isUnranked, t.name, `${t.wins}-${t.losses}`, percent(t.wins, t.losses)];
  assert.ok(shown.length > 0);
  assert.deepEqual([...ranked.map(row(false)), ...unranked.map(row(true))], shown);
});

test("bad results are refused", () => {
  const good = { game: "Cornhole", winners: ["A"], losers: ["B"], score: "21-15" };
  assert.equal(resultProblem(good), "");
  assert.equal(resultProblem({ ...good, score: "" }), "");
  for (const bad of [{ game: "" }, { winners: [] }, { losers: [] }, { losers: ["A"] }, { score: "7-Nov" }]) {
    assert.notEqual(resultProblem({ ...good, ...bad }), "");
  }
});

test("the same result within 10 minutes is flagged", () => {
  const entry = { at: "2027-07-10T18:00:00Z", game: "Kan Jam", winners: ["A", "B"], losers: ["C", "D"] };
  const again = { game: "Kan Jam", winners: ["B", "A"], losers: ["D", "C"] };
  assert.equal(likelyDuplicate(again, [entry], Date.parse("2027-07-10T18:05:00Z")), entry);
  assert.equal(likelyDuplicate(again, [entry], Date.parse("2027-07-10T18:15:00Z")), undefined);
  assert.equal(likelyDuplicate({ ...again, losers: ["C"] }, [entry], Date.parse("2027-07-10T18:05:00Z")), undefined);
});

test("typed names are tidied", () => {
  assert.equal(cleanName("  Kevin   K, "), "Kevin K");
});
