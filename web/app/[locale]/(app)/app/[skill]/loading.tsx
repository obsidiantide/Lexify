import { PageLoading } from "@/components/PageLoading";

/** The skill title and tabs come from the layout and stay on screen; only the tab's content waits. */
export default function SkillLoading() {
  return <PageLoading heading={false} cards={4} />;
}
