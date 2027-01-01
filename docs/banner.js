// On every page: if someone else entered a game you played in, ask you to
// confirm it. Shows nothing to visitors who haven't joined.
import { ask } from "./dialog.js?v=13757041";
import { needsAnswer, notOfficial } from "./liveStats.js?v=13757041";

const SHOW_AT_ONCE = 2;
let store;
let stopWatching = () => {};

function button(text, className, onclick) {
  return Object.assign(document.createElement("button"), { type: "button", textContent: text, className, onclick });
}

function line(...parts) {
  const p = document.createElement("p");
  p.append(...parts);
  return p;
}

function drawBanner(me, entries) {
  const waiting = entries.filter((e) => needsAnswer(e, me));
  const bold = document.createElement("strong");
  bold.textContent = `${me}, ${waiting.length === 1 ? "is this right?" : `${waiting.length} games need your OK`}`;
  const items = waiting.slice(0, SHOW_AT_ONCE).flatMap((e) => {
    const buttons = document.createElement("div");
    buttons.className = "confirm-buttons";
    buttons.append(
      button("Yes, that's right", "", () => answer(e, { status: "confirmed", answeredBy: me, answerNote: "" })),
      button("No, it's wrong", "secondary outline", async () => {
        const note = await ask({
          title: "What's wrong with it?",
          text: "This game won't count until Bobby sorts it out.",
          input: "What really happened? (optional)", yes: "Report it", no: "Go back",
        });
        if (note !== null) answer(e, { status: "disputed", answeredBy: me, answerNote: note });
      }));
    return [
      line(`${e.label} at ${e.time}: ${e.winners.join(", ")} beat ${e.losers.join(", ")}`
        + `${e.score ? ` (${e.score})` : ""}. Entered by ${e.by}.`),
      buttons,
    ];
  });
  const more = waiting.length - SHOW_AT_ONCE;
  document.getElementById("toConfirm").replaceChildren(
    ...(waiting.length ? [line(bold), ...items] : []),
    ...(more > 0 ? [line(`Plus ${more} more after these.`)] : []));
}

function answer(entry, details) {
  store.answerResult(entry.id, details).catch(() => {
    // Usually means another player answered first; the list updates itself.
  });
}

// Call again whenever the person using this phone changes.
export async function watchBanner() {
  stopWatching();
  const me = localStorage.getItem("bashMe");
  drawBanner(me, []);
  if (!me) return; // Don't load the database for ordinary visitors.
  const [loaded, site] = await Promise.all([
    import("./store.js?v=13757041"),
    fetch(new URL("liveData.json", import.meta.url), { cache: "no-cache" }).then((r) => r.json()),
  ]);
  store = loaded;
  if (me !== localStorage.getItem("bashMe")) return;
  stopWatching();
  stopWatching = store.watchMine(me, (entries) => drawBanner(me, notOfficial(entries, site.official)), () => {});
}

// The live page starts it itself, and the admin page is for the admin, not
// for whichever player this phone joined as.
if (!document.getElementById("joinForm") && !document.getElementById("editForm")) watchBanner();
