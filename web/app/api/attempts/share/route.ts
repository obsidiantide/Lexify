import { NextResponse } from "next/server";
import { z } from "zod";
import { needUser, readJson, route } from "@/server/http";
import { shareAttempt, unshareAttempt } from "@/server/share";

const Body = z.object({ attemptId: z.string().min(1).max(64) });

/** Creates (or returns) the public share link for one of the user's scored attempts. */
export const POST = route(async (req) => {
  const user = await needUser();
  const { attemptId } = await readJson(req, Body);
  return NextResponse.json(await shareAttempt(user.uid, attemptId));
});

/** Stops sharing: the link is deleted and shows "not found" from then on. */
export const DELETE = route(async (req) => {
  const user = await needUser();
  const { attemptId } = await readJson(req, Body);
  await unshareAttempt(user.uid, attemptId);
  return NextResponse.json({ ok: true });
});
