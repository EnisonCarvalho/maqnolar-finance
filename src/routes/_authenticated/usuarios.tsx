import { createFileRoute, redirect } from "@tanstack/react-router";

// Unificado em "Gestão de Equipe" (/tecnicos).
export const Route = createFileRoute("/_authenticated/usuarios")({
  beforeLoad: () => {
    throw redirect({ to: "/tecnicos" });
  },
});
