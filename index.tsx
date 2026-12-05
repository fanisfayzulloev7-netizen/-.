import { createFileRoute } from "@tanstack/react-router";
import { KinApp } from "@/components/kin-app";
import { normalizeRoom } from "@/lib/transfer";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>) => {
    const room = normalizeRoom(search.room);
    return room ? { room } : {};
  },
  component: Home,
});

function Home() {
  const { room } = Route.useSearch();
  return <KinApp room={room} />;
}
