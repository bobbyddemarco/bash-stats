// Checks the live page's rules, and that its rankings match the main site.
// Build first, then: SITE_DIR=docs node --test tests/live.test.mjs
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { cleanName, likelyDuplicate, needsAnswer, notOfficial, percent, rankings, resultProblem, toCsv } from "../live/liveStats.js";

const dir = process.env.SITE_DIR ?? "docs";

test("live rankings match the rankings page", () => {
  const site = JSON.parse(readFileSync(`${dir}/liveData.json`, "utf8"));
  const page = readFileSync(`${dir}/index.html`, "utf8");
  const shown = [...page.matchAll(/<td>([^<]*)<\/td><td><a [^>]*>([^<]*)<\/a><\/td><td>([^<]*)<\/td><td>(\d+)%/g)]
    .map(([, place, name, record, pct]) => [place === "&ndash;", name, record, Number(pct)]);
  const { ranked, unranked } = rankings(
    site.results.map(([, winners, losers]) => ({ winners, losers })), site.minGames);
  const row = (isUnranked) => (t) => [isUnranked, t.name, `${t.wins}-${t.losses}`, percent(t.wins, t.losses)];
  assert.ok(shown.length > 0);
  assert.deepEqual([...ranked.map(row(false)), ...unranked.map(row(true))], shown);
});

test("every script link carries the same version, so old and new files never mix", () => {
  const found = new Set();
  for (const file of readdirSync(dir).filter((f) => /\.(html|js)$/.test(f))) {
    const text = readFileSync(`${dir}/${file}`, "utf8");
    for (const [link, version] of text.matchAll(/(?:"\.\/|bash-stats\/)\w+\.(?:js|css)(\?v=\w+)?"/g)) {
      assert.ok(version, `${file}: ${link}`);
      found.add(version);
    }
  }
  assert.equal(found.size, 1);
});

test("bad results are refused", () => {
  const good = { game: "Cornhole", winners: ["A"], losers: ["B"], score: "21-15" };
  assert.equal(resultProblem(good, "A"), "");
  assert.equal(resultProblem({ ...good, score: "" }, "B"), "");
  for (const bad of [{ game: "" }, { winners: [] }, { losers: [] }, { losers: ["A"] }, { score: "7-Nov" }]) {
    assert.notEqual(resultProblem({ ...good, ...bad }, "A"), "");
  }
});

test("only players can enter a game", () => {
  const game = { game: "Cornhole", winners: ["A"], losers: ["B"], score: "" };
  assert.match(resultProblem(game, "C"), /games you played in/);
  assert.equal(resultProblem(game), ""); // the admin
});

test("other players are asked to confirm, and disputed games don't count", () => {
  const entry = { by: "A", winners: ["A", "B"], losers: ["C"], status: "unconfirmed" };
  assert.deepEqual(["A", "B", "C", "D"].map((n) => needsAnswer(entry, n)), [false, true, true, false]);
  assert.equal(needsAnswer({ ...entry, status: "confirmed" }, "B"), false);
  assert.equal(rankings([entry], 1).ranked.length, 3);
  assert.equal(rankings([{ ...entry, status: "disputed" }], 1).ranked.length, 0);
  assert.equal(rankings([{ ...entry, status: "removed" }], 1).ranked.length, 0);
});

test("downloads only results that count, oldest first, safely quoted", () => {
  const entry = (id, at, status, more = {}) => ({
    id, at, status, year: 2027, time: "14:05", game: "Kan Jam", winners: ["A", "B"], losers: ["C"],
    score: "21-7", notes: "", ...more,
  });
  const lines = toCsv([
    entry("late", "2", "unconfirmed", { notes: 'He said "no", twice' }), entry("early", "1", "confirmed"),
    entry("x", "3", "disputed"), entry("y", "4", "removed"),
  ]).split("\r\n");
  assert.deepEqual(lines, [
    "Year,Time,Game,Winning Team,Losing Team,Score,Notes,Live ID",
    '2027,14:05,Kan Jam,"A, B",C,21-7,,early',
    '2027,14:05,Kan Jam,"A, B",C,21-7,"He said ""no"", twice",late',
    "",
  ]);
  assert.deepEqual(notOfficial([{ id: "a" }, { id: "b" }], ["a"]), [{ id: "b" }]);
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
