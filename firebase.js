import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import {
  getAdditionalUserInfo, getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  doc, getFirestore, runTransaction, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore-lite.js";

const config = {
  apiKey: "AIzaSyB_x3nO2FV9zS8nd4VA5v67Pfmcd0iSFpY",
  authDomain: "ielts-flashcards-152c4.firebaseapp.com",
  projectId: "ielts-flashcards-152c4",
  appId: "1:1011490437520:web:dbace2dd736824dab35b15",
};

export function connect(onChange) {
  if (!config.apiKey) throw new Error("Firebase web configuration is incomplete");
  const app = initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  let profile;
  onAuthStateChanged(auth, async user => {
    if (!user) return onChange(null);
    // The auth observer can run before the popup returns Google's given_name.
    const info = await profile?.catch(() => null);
    if (auth.currentUser?.uid !== user.uid) return;
    const givenName = info?.uid === user.uid ? info.givenName : null;
    const ref = doc(db, "progress", user.uid);
    onChange({
      uid: user.uid,
      email: user.email,
      givenName,
      name: user.displayName?.trim().split(/\s+/)[0] || user.email?.split("@")[0] || "Account",
      exchange(decide) {
        return runTransaction(db, async transaction => {
          const snapshot = await transaction.get(ref);
          const data = snapshot.data();
          const result = decide(data ?? null, data?.updatedAt.toMillis() ?? 0);
          if (result.write) transaction.set(ref, { ...result.value, updatedAt: serverTimestamp() });
          return result;
        }, { maxAttempts: 1 });
      },
    });
  });
  return {
    signIn() {
      profile = signInWithPopup(auth, new GoogleAuthProvider()).then(result => ({
        uid: result.user.uid,
        givenName: getAdditionalUserInfo(result)?.profile?.given_name?.trim(),
      }));
      return profile;
    },
    signOut: () => signOut(auth),
  };
}
