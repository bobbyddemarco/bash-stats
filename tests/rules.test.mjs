// Checks who can do what in the live results database. Runs against a local
// copy of Firebase, never the real one. See .github/workflows/site.yml.
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";

let env;
const as = (uid) => env.authenticatedContext(uid).firestore();
const google = (email) => env.authenticatedContext("g", { email, email_verified: true }).firestore();
const result = (uid, by, changes = {}) => ({
  game: "Cornhole", label: "Cornhole", winners: ["Bobby", "Erik"], losers: ["Tommy"],
  players: ["Bobby", "Erik", "Tommy"], score: "21-15", notes: "", at: "2027-07-10T18:00:00.000Z",
  savedAt: serverTimestamp(), year: 2027, time: "14:00", by, uid, status: "unconfirmed", ...changes,
});
const seed = (path, data) => env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), path), data));

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-bash", firestore: { rules: readFileSync("firestore.rules", "utf8") },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await seed("config/private", { partyCode: "Sesame-22", adminEmail: "Admin@example.com" });
  await seed("members/bobby", { name: "Bobby", code: "x" });
  await seed("members/tommy", { name: "Tommy", code: "x" });
  await seed("members/scott", { name: "Scott", code: "x" });
  await seed("results/r1", result("bobby", "Bobby"));
});

test("joining needs the party code", async () => {
  await assertFails(setDoc(doc(as("new"), "members/new"), { name: "Joe", code: "wrong" }));
  await assertFails(setDoc(doc(as("new"), "members/new"), { name: "Joe" }));
  await assertFails(setDoc(doc(as("new"), "members/other"), { name: "Joe", code: "Sesame-22" }));
  await assertSucceeds(setDoc(doc(as("new"), "members/new"), { name: "Joe", code: "sesame-22" }));
});

test("nobody can join before the settings exist", async () => {
  await env.withSecurityRulesDisabled((c) => deleteDoc(doc(c.firestore(), "config/private")));
  await assertFails(setDoc(doc(as("new"), "members/new"), { name: "Joe", code: "Sesame-22" }));
});

test("the code and results are hidden from outsiders", async () => {
  await assertFails(getDoc(doc(as("bobby"), "config/private")));
  await assertFails(getDoc(doc(as("bobby"), "members/tommy")));
  await assertFails(getDoc(doc(as("stranger"), "results/r1")));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "results/r1")));
  await assertSucceeds(getDoc(doc(as("scott"), "results/r1")));
});

test("only players can enter games, as themselves", async () => {
  const add = (uid, data) => setDoc(doc(as(uid), "results/new"), data);
  await assertFails(add("scott", result("scott", "Scott")));
  await assertFails(add("tommy", result("tommy", "Bobby")));
  await assertFails(add("stranger", result("stranger", "Bobby")));
  for (const bad of [
    { status: "confirmed" }, { score: "7-Nov" }, { losers: [], players: ["Bobby", "Erik"] },
    { players: ["Bobby"] }, { losers: ["Bobby"], players: ["Bobby", "Erik", "Bobby"] },
    { extra: 1 }, { year: "2027" }, { notes: "x".repeat(121) },
  ]) await assertFails(add("bobby", result("bobby", "Bobby", bad)));
  await assertSucceeds(add("bobby", result("bobby", "Bobby", { score: "" })));
});

test("another player answers once", async () => {
  const answer = (uid, by, status = "confirmed", more = {}) => updateDoc(
    doc(as(uid), "results/r1"), { status, answeredBy: by, answerNote: "", ...more });
  await assertFails(answer("bobby", "Bobby"));
  await assertFails(answer("scott", "Scott"));
  await assertFails(answer("tommy", "Erik"));
  await assertFails(answer("tommy", "Tommy", "confirmed", { winners: ["Tommy"] }));
  await assertSucceeds(answer("tommy", "Tommy", "disputed"));
  await assertFails(answer("tommy", "Tommy", "confirmed"));
});

test("results can be taken back but not erased", async () => {
  await assertFails(updateDoc(doc(as("tommy"), "results/r1"), { status: "removed" }));
  await assertFails(deleteDoc(doc(as("bobby"), "results/r1")));
  await assertSucceeds(updateDoc(doc(as("bobby"), "results/r1"), { status: "removed" }));
});

test("members can add games but not change them", async () => {
  await assertSucceeds(setDoc(doc(as("bobby"), "games/a"), { name: "Ladder Golf" }));
  await assertFails(setDoc(doc(as("tommy"), "games/a"), { name: "Other" }));
  await assertFails(setDoc(doc(as("stranger"), "games/b"), { name: "Other" }));
});

test("the admin can change anything; other Google accounts can't", async () => {
  await assertSucceeds(updateDoc(doc(google("admin@example.com"), "results/r1"), { score: "21-3" }));
  await assertSucceeds(setDoc(doc(google("admin@example.com"), "history/h1"), { action: "Edited" }));
  await assertFails(getDoc(doc(as("bobby"), "history/h1")));
  await assertFails(setDoc(doc(as("bobby"), "history/h2"), { action: "Edited" }));
  await assertFails(updateDoc(doc(google("someone@example.com"), "results/r1"), { score: "21-3" }));
  const unverified = env.authenticatedContext("u", { email: "admin@example.com", email_verified: false });
  await assertFails(updateDoc(doc(unverified.firestore(), "results/r1"), { score: "21-3" }));
});
