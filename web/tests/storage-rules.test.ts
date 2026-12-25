/**
 * Storage security rules, checked against the running emulators
 * (`npm run test:emulators` starts Auth, Firestore and Storage).
 *
 * Speaking recordings are written and read only by the server with the Admin
 * SDK (server/attempts/engine.ts), so a browser must get no access at all,
 * not even to its own owner's files.
 */
process.env.FIREBASE_STORAGE_EMULATOR_HOST ??= "127.0.0.1:9199";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from "firebase/auth";
import {
  connectStorageEmulator,
  deleteObject,
  getBytes,
  getMetadata,
  getStorage,
  listAll,
  ref,
  updateMetadata,
  uploadString,
  type FirebaseStorage,
} from "firebase/storage";
import { initializeApp as adminInit } from "firebase-admin/app";
import { getStorage as adminStorage } from "firebase-admin/storage";

const projectId = "demo-lexify";
const bucketName = "demo-lexify.appspot.com";
const bucket = adminStorage(adminInit({ projectId, storageBucket: bucketName }, "storage-rules-admin")).bucket();

const apps: FirebaseApp[] = [];
let mine: FirebaseStorage;
let guest: FirebaseStorage;
let uid: string;
let path: string;

function storageFor(a: FirebaseApp) {
  const s = getStorage(a, `gs://${bucketName}`);
  connectStorageEmulator(s, "127.0.0.1", 9199);
  return s;
}

const denied = (p: Promise<unknown>) => expect(p).rejects.toMatchObject({ code: "storage/unauthorized" });

beforeAll(async () => {
  const a = initializeApp({ apiKey: "demo-key", projectId }, "storage-me");
  const auth = getAuth(a);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  uid = (await createUserWithEmailAndPassword(auth, `storage-${Date.now()}@test.dev`, "secret123")).user.uid;
  const g = initializeApp({ apiKey: "demo-key", projectId }, "storage-guest");
  apps.push(a, g);
  mine = storageFor(a);
  guest = storageFor(g);
  // The same path layout the server uses for a Speaking answer.
  path = `speaking/${uid}/attempt-1/1-0.webm`;
  await bucket.file(path).save(Buffer.from("audio"), { contentType: "audio/webm", resumable: false });
});

afterAll(async () => {
  await bucket.file(path).delete({ ignoreNotFound: true });
  await Promise.all(apps.map((a) => deleteApp(a)));
});

describe("speaking recordings", () => {
  it("cannot be read by their owner, another user or a visitor", async () => {
    for (const s of [mine, guest]) {
      await denied(getBytes(ref(s, path)));
      await denied(getMetadata(ref(s, path)));
    }
  });
  it("cannot be listed", async () => {
    await denied(listAll(ref(mine, `speaking/${uid}`)));
    await denied(listAll(ref(guest, "speaking")));
  });
  it("cannot be uploaded, replaced, relabelled or deleted from the browser", async () => {
    await denied(uploadString(ref(mine, `speaking/${uid}/attempt-1/1-1.webm`), "fake"));
    await denied(uploadString(ref(mine, path), "replaced"));
    await denied(updateMetadata(ref(mine, path), { contentType: "text/html" }));
    await denied(deleteObject(ref(mine, path)));
    const [kept] = await bucket.file(path).download();
    expect(kept.toString()).toBe("audio");
  });
});

describe("the rest of the bucket", () => {
  it("accepts no uploads anywhere, signed in or not", async () => {
    await denied(uploadString(ref(mine, `avatars/${uid}.png`), "x"));
    await denied(uploadString(ref(guest, "public/page.html"), "<script></script>"));
  });
});
