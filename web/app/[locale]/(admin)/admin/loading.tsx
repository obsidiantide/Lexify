import { PageLoading } from "@/components/PageLoading";

/** Admin lists (users, orders, content) read whole collections; the admin menu stays usable meanwhile. */
export default function AdminLoading() {
  return <PageLoading />;
}
