// On every page: if someone else entered a game you played in, ask you to
// confirm it. Shows nothing to visitors who haven't joined.
import { store } from "./demoStore.js";
import { ask } from "./dialog.js";
import { needsAnswer } from "./liveStats.js";

const SHOW_AT_ONCE = 2;
let entries = [];

function button(text, className, onclick) {
  return Object.assign(document.createElement("button"), { type: "button", textContent: text, className, onclick });
}

function line(...parts) {
  const p = document.createElement("p");
  p.append(...parts);
  return p;
}

export function drawBanner() {
  const me = localStorage.getItem("bashLiveMe");
  const waiting = entries.filter((e) => needsAnswer(e, me));
  const bold = document.createElement("strong");
  bold.textContent = `${me}, ${waiting.length === 1 ? "is this right?" : `${waiting.length} games need your OK`} (demo)`;
  const items = waiting.slice(0, SHOW_AT_ONCE).flatMap((e) => {
    const buttons = document.createElement("div");
    buttons.className = "confirm-buttons";
    buttons.append(
      button("Yes, that's right", "", () => store.answerResult(e.id, { status: "confirmed", answeredBy: me })),
      button("No, it's wrong", "secondary outline", async () => {
        const note = await ask({
          title: "What's wrong with it?",
          text: "This game won't count until Bobby sorts it out.",
          input: "What really happened? (optional)", yes: "Report it", no: "Go back",
        });
        if (note !== null) store.answerResult(e.id, { status: "disputed", answeredBy: me, answerNote: note });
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

store.subscribe((s) => {
  entries = s.entries;
  drawBanner();
});
