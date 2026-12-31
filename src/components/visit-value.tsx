import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getOrderVisitComposition } from "@/lib/technician-service.functions";
import { formatBRL } from "@/lib/format";

/** Valor regional vigente, ou a cópia histórica quando a visita já foi confirmada. */
export function VisitValue({ orderId }: { orderId: string }) {
  const getVisit = useServerFn(getOrderVisitComposition);
  const { data, isError } = useQuery({ queryKey: ["visit-split-rule", orderId], staleTime: 0, queryFn: () => getVisit({ data: { orderId } }) });
  if (!data) return <>{isError ? "verifique a cidade e a regra de visita" : "consultando regra regional…"}</>;
  return <>{formatBRL(data.totalCents)} — técnico {formatBRL(data.technicianShareCents)} / MaqnoLar {formatBRL(data.companyShareCents)}</>;
}
