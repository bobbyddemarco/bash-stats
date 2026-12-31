// The shared results database (Firebase). firestore.rules decides who can do
// what; nothing here is secret, including the config below.
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  browserLocalPersistence, indexedDBLocalPersistence, initializeAuth, signInAnonymously,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  collection, doc, initializeFirestore, onSnapshot, orderBy, persistentLocalCache,
  persistentMultipleTabManager, query, serverTimestamp, setDoc, updateDoc, where,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const app = initializeApp({
  apiKey: "AIzaSyDi1fOPPHlH_zDijedxxjtxpTo2SDnb8ng",
  authDomain: "bash-stats.firebaseapp.com",
  projectId: "bash-stats",
  storageBucket: "bash-stats.firebasestorage.app",
  messagingSenderId: "269375113683",
  appId: "1:269375113683:web:42691ea8466c0415170726",
});
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
// Keeps a copy on the phone, so entries made without signal are sent later.
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
const results = collection(db, "results");
const games = collection(db, "games");

const entriesFrom = (snapshot) => snapshot.docs.map((d) => ({
  ...d.data(), id: d.id, waiting: d.metadata.hasPendingWrites,
}));

// Joins this phone under a name. Leave out the code if it already joined and
// is only switching names. Needs signal.
export async function join(name, code) {
  const work = async () => {
    await auth.authStateReady();
    if (!auth.currentUser) await signInAnonymously(auth);
    const member = doc(db, "members", auth.currentUser.uid);
    await (code === undefined ? updateDoc(member, { name }) : setDoc(member, { name, code }));
  };
  let timer;
  const tooSlow = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("No answer")), 15000);
  });
  try {
    await Promise.race([work(), tooSlow]);
  } finally {
    clearTimeout(timer);
  }
}

// Calls onChange({entries, games}) now and after every change by anyone.
// Returns a function that stops it.
export function watchAll(onChange, onError) {
  const state = { entries: null, games: null };
  const update = (part) => {
    Object.assign(state, part);
    if (state.entries && state.games) onChange(state);
  };
  return start(onError, () => [
    onSnapshot(query(results, orderBy("at")), { includeMetadataChanges: true }, (s) => update({
      entries: entriesFrom(s).filter((e) => e.status !== "removed"),
    }), onError),
    onSnapshot(games, (s) => update({ games: [...new Set(s.docs.map((d) => d.data().name))] }), onError),
  ]);
}

// Same, but only the games this person played in.
export function watchMine(name, onChange, onError) {
  return start(onError, () => [
    onSnapshot(query(results, where("players", "array-contains", name)), (s) => onChange(
      entriesFrom(s).sort((a, b) => (a.at < b.at ? -1 : 1))), onError),
  ]);
}

function start(onError, listen) {
  let stopped = false;
  let stops = [];
  auth.authStateReady().then(() => {
    if (stopped) return;
    if (auth.currentUser) stops = listen();
    else onError(new Error("Not joined"));
  });
  return () => {
    stopped = true;
    stops.forEach((stop) => stop());
  };
}

// These save on the phone at once and finish in the background. The returned
// promise only fails if the database refuses the change.
export const addResult = (entry) => setDoc(doc(results), {
  ...entry,
  players: [...entry.winners, ...entry.losers],
  status: "unconfirmed",
  uid: auth.currentUser.uid,
  savedAt: serverTimestamp(),
});
export const removeResult = (id) => updateDoc(doc(results, id), { status: "removed" });
// answer: {status: "confirmed" or "disputed", answeredBy, answerNote}
export const answerResult = (id, answer) => updateDoc(doc(results, id), answer);
export const addGame = (name) => setDoc(doc(games), { name });
