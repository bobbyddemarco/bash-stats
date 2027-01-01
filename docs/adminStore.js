// Database access for the admin page. firestore.rules only lets the admin's
// Google account do these things.
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  collection, doc, getFirestore, limit, onSnapshot, orderBy, query, serverTimestamp, writeBatch,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { firebaseConfig } from "./firebaseConfig.js?v=13757041";

// Named, so signing in here doesn't replace this phone's own sign-in on the
// live page.
const app = initializeApp(firebaseConfig, "admin");
const auth = getAuth(app);
const db = getFirestore(app);

export const signIn = () => signInWithPopup(auth, new GoogleAuthProvider());
export const leave = () => signOut(auth);

// onChange gets {email, results, games, history} now and after every change, or
// null when signed out. onSignedIn(email) is called while the games are still
// loading, and onError(error, email) if the database stops answering or refuses.
export function watch({ onChange, onSignedIn, onError }) {
  let stops = [];
  const stopAll = () => {
    stops.forEach((stop) => stop());
    stops = [];
  };
  onAuthStateChanged(auth, (user) => {
    stopAll();
    if (!user) return onChange(null);
    onSignedIn(user.email);
    const state = { email: user.email };
    let failed = false;
    const fail = (error) => {
      // All three lists fail together, and signing out can cause a late one.
      if (failed || auth.currentUser !== user) return;
      failed = true;
      onError(error, user.email);
    };
    const listen = (name, source) => onSnapshot(source, (s) => {
      state[name] = s.docs.map((d) => ({ id: d.id, data: d.data() }));
      if (!failed && state.results && state.games && state.history) onChange(state);
    }, fail);
    stops = [
      listen("results", query(collection(db, "results"), orderBy("at", "desc"))),
      listen("games", collection(db, "games")),
      listen("history", query(collection(db, "history"), orderBy("at", "desc"), limit(20))),
    ];
  });
}

// Saves changes and records each in the history, all or nothing.
// changes: [{id (leave out for a new game), before (null for a new game), after}]
export async function save(action, changes) {
  const at = new Date().toISOString();
  // Each change is two writes, and a batch holds 500.
  for (let i = 0; i < changes.length; i += 200) {
    const batch = writeBatch(db);
    for (const { id, before, after } of changes.slice(i, i + 200)) {
      const result = id ? doc(db, "results", id) : doc(collection(db, "results"));
      batch.set(result, {
        ...after,
        players: [...after.winners, ...after.losers],
        uid: after.uid ?? auth.currentUser.uid,
        savedAt: after.savedAt ?? serverTimestamp(),
      });
      batch.set(doc(collection(db, "history")), { at, action, resultId: result.id, before, after });
    }
    await batch.commit();
  }
}
