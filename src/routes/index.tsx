import { createFileRoute } from "@tanstack/react-router";
import { Rollpit } from "@/components/rollpit/rollpit";

export const Route = createFileRoute("/")({
  ssr: false,
  component: Rollpit,
});
