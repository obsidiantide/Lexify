import "server-only";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { isShareId, newShareId, shareCardFrom, type ShareCard } from "@/lib/share";
import { db } from "@/server/firebase-admin";
import { HttpError } from "@/server/http";
import { getPracticeTask } from "@/server/practice/repo";

/**
 * Public share links for scored attempts. A share is a separate document,
 * shares/{id}, holding only the card snapshot; the attempt keeps a pointer
 * (shareId) so that sharing twice returns the same link and stopping sharing
 * can find the document. Firestore rules keep both server-only.
 */

type StoredShare = ShareCard & { uid: string; attemptId: string; createdAt: Timestamp };
type AttemptDoc = { uid?: string; section: string; kind: string; status: string; band?: number; submittedAt?: Timestamp; taskId?: string; shareId?: string };

const shares = () => db().collection("shares");
const attempts = () => db().collection("attempts");

/** Practice titles come from the task; diagnostic cards show no title. */
async function practiceTitle(a: AttemptDoc): Promise<string | undefined> {
  if (a.kind !== "practice" || !a.taskId) return undefined;
  return (await getPracticeTask(a.taskId))?.title;
}

/** Creates the share link for the owner's attempt, or returns the existing one. */
export async function shareAttempt(uid: string, attemptId: string): Promise<{ id: string; created: boolean }> {
  const ref = attempts().doc(attemptId);
  const first = await ref.get();
  const a = first.data() as AttemptDoc | undefined;
  if (!a || a.uid !== uid) throw new HttpError(404, "attempt_not_found");
  const title = await practiceTitle(a);

  // A transaction, so two quick clicks cannot create two links for one attempt.
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const cur = snap.data() as AttemptDoc | undefined;
    if (!cur || cur.uid !== uid) throw new HttpError(404, "attempt_not_found");
    if (cur.shareId) return { id: cur.shareId, created: false };
    const built = shareCardFrom({ ...cur, submittedAtMs: cur.submittedAt?.toMillis() }, title);
    if ("error" in built) throw new HttpError(409, built.error);
    const id = newShareId();
    tx.create(shares().doc(id), { ...built.card, uid, attemptId, createdAt: FieldValue.serverTimestamp() });
    tx.update(ref, { shareId: id });
    return { id, created: true };
  });
}

/** Deletes the owner's share link. Old links then show "not found". Idempotent. */
export async function unshareAttempt(uid: string, attemptId: string): Promise<void> {
  const ref = attempts().doc(attemptId);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const a = snap.data() as AttemptDoc | undefined;
    if (!a || a.uid !== uid) throw new HttpError(404, "attempt_not_found");
    if (!a.shareId) return;
    tx.delete(shares().doc(a.shareId));
    tx.update(ref, { shareId: FieldValue.delete() });
  });
}

/** The public card for a link, or null. Never returns the owner's uid or the attempt id. */
export async function getShareCard(id: string): Promise<ShareCard | null> {
  if (!isShareId(id)) return null;
  const s = (await shares().doc(id).get()).data() as StoredShare | undefined;
  if (!s) return null;
  const card: ShareCard = { section: s.section, kind: s.kind, band: s.band, takenAt: s.takenAt };
  if (s.title) card.title = s.title;
  return card;
}
