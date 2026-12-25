/**
 * Firestore security rules, checked against the running emulators
 * (`npm run emulators` in another terminal, then `npm run test:rules`).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from "firebase/auth";
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  setDoc,
  updateDoc,
  where,
  type Firestore,
} from "firebase/firestore";
import { initializeApp as adminInit } from "firebase-admin/app";
import { getFirestore as adminFirestore } from "firebase-admin/firestore";

process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
const projectId = "demo-lexify";
const admin = adminFirestore(adminInit({ projectId }, "rules-admin"));

let app: FirebaseApp;
let fs: Firestore;
let guestApp: FirebaseApp;
let guest: Firestore;
let uid: string;
let otherUid: string;

async function client(name: string) {
  const a = initializeApp({ apiKey: "demo-key", projectId }, name);
  const auth = getAuth(a);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  const f = getFirestore(a);
  connectFirestoreEmulator(f, "127.0.0.1", 8080);
  const cred = await createUserWithEmailAndPassword(auth, `${name}-${Date.now()}@test.dev`, "secret123");
  return { a, f, uid: cred.user.uid };
}

/** A visitor who has not signed in. */
function anonymous(name: string) {
  const a = initializeApp({ apiKey: "demo-key", projectId }, name);
  const f = getFirestore(a);
  connectFirestoreEmulator(f, "127.0.0.1", 8080);
  return { a, f };
}

const denied = (p: Promise<unknown>) => expect(p).rejects.toMatchObject({ code: "permission-denied" });

beforeAll(async () => {
  const me = await client("me");
  const other = await client("other");
  app = me.a;
  fs = me.f;
  uid = me.uid;
  otherUid = other.uid;
  await deleteApp(other.a);
  await admin.doc(`users/${uid}`).set({ email: "me@test.dev", displayName: "Me", locale: "en" });
  await admin.doc(`users/${uid}/private/state`).set({ role: "student" });
  await admin.doc(`users/${otherUid}`).set({ email: "other@test.dev", displayName: "Other", locale: "az" });
  await admin.doc("attempts/mine").set({ uid, status: "submitted", band: 6.5 });
  await admin.doc("attempts/theirs").set({ uid: otherUid, status: "submitted", band: 7 });
  await admin.doc("answerKeys/reading-1").set({ answers: ["A"] });
  await admin.doc("promoCodes/FREE").set({ percent: 100 });
  await admin.doc(`users/${otherUid}/private/state`).set({ role: "student" });
  await admin.doc(`progress/${uid}`).set({ overall: 6 });
  await admin.doc(`progress/${otherUid}`).set({ overall: 7 });
  await admin.doc("orders/mine").set({ uid, status: "paid" });
  await admin.doc("orders/theirs").set({ uid: otherUid, status: "paid" });
  await admin.doc("courses/rules-live").set({ title: "Live", published: true });
  await admin.doc("courses/rules-draft").set({ title: "Draft", published: false });
  await admin.doc("lessons/rules-live").set({ courseId: "rules-live", title: "Live", published: true });
  await admin.doc("lessons/rules-draft").set({ courseId: "rules-live", title: "Draft", published: false });
  await admin.doc("lessons/rules-unflagged").set({ courseId: "rules-live", title: "No flag" });
  await admin.doc("lessonBodies/rules-live").set({ markdown: "Paid text" });
  await admin.doc("diagnosticTasks/rules-reading").set({ skill: "reading" });
  await admin.doc("practiceTasks/rules-reading").set({ skill: "reading" });
  const visitor = anonymous("guest");
  guestApp = visitor.a;
  guest = visitor.f;
});

afterAll(async () => {
  await deleteApp(app);
  await deleteApp(guestApp);
});

describe("profile", () => {
  it("can read own profile but not someone else's", async () => {
    expect((await getDoc(doc(fs, `users/${uid}`))).exists()).toBe(true);
    await denied(getDoc(doc(fs, `users/${otherUid}`)));
  });
  it("can change name and language only", async () => {
    await updateDoc(doc(fs, `users/${uid}`), { displayName: "New name", locale: "ru" });
    await denied(updateDoc(doc(fs, `users/${uid}`), { email: "hacker@test.dev" }));
    await denied(updateDoc(doc(fs, `users/${uid}`), { locale: "fr" }));
  });
  it("cannot write role, access or diagnostic state", async () => {
    await denied(setDoc(doc(fs, `users/${uid}/private/state`), { role: "admin" }));
    await denied(updateDoc(doc(fs, `users/${uid}/private/state`), { access: { "ielts-academic": { until: new Date(2100, 0) } } }));
  });
});

describe("profile limits", () => {
  it("cannot create or delete a profile document", async () => {
    await denied(setDoc(doc(fs, `users/${uid}`), { displayName: "Me", locale: "en" }));
    await denied(deleteDoc(doc(fs, `users/${uid}`)));
  });
  it("cannot write someone else's profile", async () => {
    await denied(updateDoc(doc(fs, `users/${otherUid}`), { displayName: "Taken over" }));
  });
  it("accepts a name of up to 80 characters and nothing longer or non-text", async () => {
    await updateDoc(doc(fs, `users/${uid}`), { displayName: "a".repeat(80) });
    await denied(updateDoc(doc(fs, `users/${uid}`), { displayName: "a".repeat(81) }));
    await denied(updateDoc(doc(fs, `users/${uid}`), { displayName: 42 }));
    await denied(updateDoc(doc(fs, `users/${uid}`), { displayName: null }));
  });
  it("allows updatedAt alongside the profile fields, but not a role on the profile", async () => {
    await updateDoc(doc(fs, `users/${uid}`), { locale: "az", updatedAt: new Date() });
    await denied(updateDoc(doc(fs, `users/${uid}`), { displayName: "Me", role: "admin" }));
  });
  it("cannot read another user's private state", async () => {
    expect((await getDoc(doc(fs, `users/${uid}/private/state`))).data()?.role).toBe("student");
    await denied(getDoc(doc(fs, `users/${otherUid}/private/state`)));
  });
  it("gives a signed-out visitor no profile data", async () => {
    await denied(getDoc(doc(guest, `users/${uid}`)));
    await denied(getDoc(doc(guest, `users/${uid}/private/state`)));
  });
});

describe("own records only", () => {
  it("can read own progress but not someone else's", async () => {
    expect((await getDoc(doc(fs, `progress/${uid}`))).data()?.overall).toBe(6);
    await denied(getDoc(doc(fs, `progress/${otherUid}`)));
  });
  it("can read own orders but not someone else's, and cannot mark one paid", async () => {
    expect((await getDoc(doc(fs, "orders/mine"))).data()?.status).toBe("paid");
    await denied(getDoc(doc(fs, "orders/theirs")));
    await denied(updateDoc(doc(fs, "orders/mine"), { status: "refunded" }));
  });
  it("can list own attempts and orders only with a uid filter", async () => {
    const mine = await getDocs(query(collection(fs, "attempts"), where("uid", "==", uid)));
    expect(mine.docs.map((d) => d.id)).toEqual(["mine"]);
    await denied(getDocs(collection(fs, "attempts")));
    await denied(getDocs(query(collection(fs, "orders"), where("uid", "==", otherUid))));
  });
  it("gives a signed-out visitor no attempts, progress or orders", async () => {
    await denied(getDoc(doc(guest, "attempts/mine")));
    await denied(getDoc(doc(guest, `progress/${uid}`)));
    await denied(getDoc(doc(guest, "orders/mine")));
  });
});

describe("scores and attempts", () => {
  it("can read own attempts only", async () => {
    expect((await getDoc(doc(fs, "attempts/mine"))).data()?.band).toBe(6.5);
    await denied(getDoc(doc(fs, "attempts/theirs")));
  });
  it("cannot create or change attempts or bands", async () => {
    await denied(updateDoc(doc(fs, "attempts/mine"), { band: 9 }));
    await denied(setDoc(doc(fs, "attempts/fake"), { uid, status: "submitted", band: 9 }));
    await denied(setDoc(doc(fs, `progress/${uid}`), { overall: 9 }));
  });
});

describe("server-only collections", () => {
  it("hides answer keys and promo codes", async () => {
    await denied(getDoc(doc(fs, "answerKeys/reading-1")));
    await denied(getDoc(doc(fs, "promoCodes/FREE")));
  });
  it("keeps share links server-only", async () => {
    await denied(getDoc(doc(fs, "shares/AAAAAAAAAAAAAAAA")));
    await denied(setDoc(doc(fs, "shares/AAAAAAAAAAAAAAAA"), { uid, band: 9 }));
    await denied(updateDoc(doc(fs, "attempts/mine"), { shareId: "AAAAAAAAAAAAAAAA" }));
  });
  it("blocks orders written by the client", async () => {
    await denied(setDoc(doc(fs, "orders/x"), { uid, status: "paid" }));
  });
  it("keeps admin settings, announcements and the admin log server-only", async () => {
    await denied(setDoc(doc(fs, "config/ai"), { monthlyLimit: 100000 }));
    await denied(setDoc(doc(fs, "config/diagnostic"), { paywall: {} }));
    await denied(setDoc(doc(fs, "broadcasts/x"), { active: true }));
    await denied(getDoc(doc(fs, "adminLog/x")));
    await denied(setDoc(doc(fs, `aiUsage/${uid}_202601`), { count: 0 }));
  });
});

describe("course catalogue", () => {
  it("shows published courses and lessons to anyone, signed in or not", async () => {
    for (const f of [fs, guest]) {
      expect((await getDoc(doc(f, "courses/rules-live"))).data()?.title).toBe("Live");
      expect((await getDoc(doc(f, "lessons/rules-live"))).data()?.title).toBe("Live");
    }
  });
  it("hides drafts and lessons without a published flag", async () => {
    for (const f of [fs, guest]) {
      await denied(getDoc(doc(f, "courses/rules-draft")));
      await denied(getDoc(doc(f, "lessons/rules-draft")));
      await denied(getDoc(doc(f, "lessons/rules-unflagged")));
    }
  });
  it("allows a list query only when it asks for published documents", async () => {
    const live = await getDocs(query(collection(guest, "lessons"), where("published", "==", true)));
    expect(live.docs.map((d) => d.id)).toContain("rules-live");
    expect(live.docs.map((d) => d.id)).not.toContain("rules-draft");
    // Rules are not filters: a query that could return drafts is refused as a whole.
    await denied(getDocs(collection(guest, "lessons")));
    await denied(getDocs(collection(fs, "courses")));
  });
  it("lets nobody but the server edit the catalogue", async () => {
    await denied(setDoc(doc(fs, "courses/rules-new"), { title: "Mine", published: true }));
    await denied(updateDoc(doc(fs, "lessons/rules-live"), { title: "Changed" }));
    await denied(updateDoc(doc(fs, "lessons/rules-draft"), { published: true }));
    await denied(deleteDoc(doc(fs, "courses/rules-live")));
  });
  it("keeps lesson bodies and test tasks behind the server", async () => {
    for (const f of [fs, guest]) {
      await denied(getDoc(doc(f, "lessonBodies/rules-live")));
      await denied(getDoc(doc(f, "diagnosticTasks/rules-reading")));
      await denied(getDoc(doc(f, "practiceTasks/rules-reading")));
    }
  });
});
