import { NextResponse } from "next/server";
import { deleteLesson } from "@/server/admin/content";
import { logAdmin } from "@/server/admin/guard";
import { refreshCatalogue } from "@/server/content";
import { needAdmin, route } from "@/server/http";

export const DELETE = route<RouteContext<"/api/admin/lessons/[id]">>(async (_req, ctx) => {
  const admin = await needAdmin();
  const { id } = await ctx.params;
  await deleteLesson(id);
  await logAdmin(admin, "lesson.delete", id);
  refreshCatalogue();
  return NextResponse.json({ ok: true });
});
