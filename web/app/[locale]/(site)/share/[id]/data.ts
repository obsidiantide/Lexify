import "server-only";
import { cache } from "react";
import { isFirebaseConfigured } from "@/server/firebase-admin";
import { getShareCard } from "@/server/share";

/** One Firestore read per request, shared by the page, its metadata and the OG image. */
export const loadShare = cache(async (id: string) => (isFirebaseConfigured() ? getShareCard(id) : null));
