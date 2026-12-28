import type { Tables } from "@/integrations/supabase/types";
import type { SplitRuleSnapshot } from "@/lib/settlement-math";

export function visitRegion(city: string | null | undefined): "fortaleza" | "demais" {
  if (!city?.trim()) throw new Error("Informe a cidade do atendimento para calcular a visita.");
  return city.trim().toLocaleLowerCase("pt-BR") === "fortaleza" ? "fortaleza" : "demais";
}
export function validateVisitAmounts(total: number, technician: number, company: number) {
  if (![total, technician, company].every((n) => Number.isSafeInteger(n) && n >= 0) || total !== technician + company) throw new Error("As parcelas da visita devem somar o valor total.");
}
export function validateSplitPercentages(technician: number, company: number) {
  if (![technician, company].every((n) => Number.isFinite(n) && n >= 0 && n <= 100) || Math.abs(technician + company - 100) > 0.000001) throw new Error("As porcentagens devem totalizar 100%.");
}
export function ruleSnapshot(rule: Tables<"split_rules">): SplitRuleSnapshot {
  if (rule.kind === "mao_obra") {
    if (rule.technician_percent == null || rule.company_percent == null) throw new Error("Regra financeira não configurada.");
    validateSplitPercentages(rule.technician_percent, rule.company_percent);
  }
  return { technicianPercent: rule.technician_percent, companyPercent: rule.company_percent, technicianFixedCents: rule.technician_fixed_cents, companyFixedCents: rule.company_fixed_cents };
}
