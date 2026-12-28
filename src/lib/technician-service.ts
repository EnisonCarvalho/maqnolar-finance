import type { OrderStatus } from "@/lib/order-status";
import { splitLabor, type SplitRuleSnapshot } from "@/lib/settlement-math";

export function canConfirmServiceValues(status: string, confirmedAt: string | null): boolean {
  return !confirmedAt && ["servico_concluido", "aguardando_pagamento", "finalizado"].includes(status);
}

export function canConfirmVisit(status: string, confirmedAt: string | null): boolean {
  return !confirmedAt && status === "visita_concluida";
}

/** Prévia da regra oficial de visita, sem valores alternativos fixos. */
export function visitCompositionPreview(rule: { technicianFixedCents: number | null; companyFixedCents: number | null } | null | undefined) {
  if (rule?.technicianFixedCents == null || rule.companyFixedCents == null) throw new Error("Regra de visita não configurada.");
  const technicianShareCents = rule.technicianFixedCents;
  const companyShareCents = rule.companyFixedCents;
  return { totalCents: technicianShareCents + companyShareCents, technicianShareCents, companyShareCents };
}

export function serviceCompositionPreview(totalReais: string, partsReais: string, rule: SplitRuleSnapshot) {
  const totalCents = reportedReaisToCents(totalReais);
  const partsCents = reportedReaisToCents(partsReais);
  if (partsCents > totalCents) throw new Error("Peças não podem superar o valor total cobrado.");
  const laborCents = totalCents - partsCents;
  return { totalCents, partsCents, laborCents, ...splitLabor(laborCents, rule) };
}

export function canEditTechnicianValue(status: OrderStatus, confirmedAt: string | null): boolean {
  return !confirmedAt && status !== "cancelado" && status !== "finalizado";
}

export function canStartPartnerService(status: OrderStatus): boolean {
  return !["cancelado", "finalizado", "servico_concluido", "visita_concluida", "aguardando_pagamento", "servico_em_andamento"].includes(status);
}

/** Reais digitados pelo técnico; conversão e validação também no servidor. */
export function reportedReaisToCents(value: string): number {
  let normalized = value.trim().replace(/^R\$\s*/, "").replace(/\s/g, "");
  // "150.00" / "150.5" sem vírgula: ponto é separador decimal; caso contrário, ponto é milhar.
  if (!normalized.includes(",") && /^\d+\.\d{1,2}$/.test(normalized)) normalized = normalized.replace(".", ",");
  else normalized = normalized.replace(/\./g, "");
  if (!/^\d+(,\d{1,2})?$/.test(normalized)) throw new Error("Informe um valor em reais, como 150,00.");
  const [whole, fraction = ""] = normalized.split(",");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents) || cents > 2147483647) throw new Error("Valor acima do limite permitido.");
  return cents;
}

/** Próximas ações do técnico: somente a etapa atual (validado também no banco). */
export type TechnicianStep = "iniciar" | "concluir";
export function technicianStep(status: OrderStatus): TechnicianStep | null {
  if (["novo", "aguardando_agendamento", "visita_agendada", "tecnico_a_caminho", "em_diagnostico", "orcamento_aprovado", "aguardando_peca"].includes(status)) return "iniciar";
  if (status === "servico_em_andamento") return "concluir";
  return null;
}

export type ReportedPart = { description: string; cents: number };

export function parseWarrantyDays(value: string | null | undefined): number | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) throw new Error("Informe um número inteiro positivo de dias para a garantia.");
  const days = Number(trimmed);
  if (!Number.isSafeInteger(days) || days < 1 || days > 2147483647) {
    throw new Error("Informe um número inteiro positivo de dias para a garantia.");
  }
  return days;
}

export function initialWarrantyNoteDays(offeredWarrantyDays: number | null | undefined): string {
  return offeredWarrantyDays != null && offeredWarrantyDays > 0 ? String(offeredWarrantyDays) : "90";
}

export function completionPreview(totalReais: string, parts: { description: string; valueReais: string }[], warrantyDays?: string) {
  const totalCents = reportedReaisToCents(totalReais);
  const normalized: ReportedPart[] = parts.map((p) => {
    const description = p.description.trim();
    if (!description) throw new Error("Informe a descrição de cada peça.");
    return { description, cents: reportedReaisToCents(p.valueReais) };
  });
  const partsCents = normalized.reduce((a, p) => a + p.cents, 0);
  if (partsCents > totalCents) throw new Error("A soma das peças não pode ultrapassar o total cobrado.");
  return { totalCents, partsCents, parts: normalized, warrantyDays: parseWarrantyDays(warrantyDays) };
}

/** Formas de pagamento do atendimento (uma ou várias). Taxas são custo interno e nunca aumentam o total cobrado. */
export const PAYMENT_METHOD_LABELS = { pix: "Pix", dinheiro: "Dinheiro", credito: "Cartão de crédito", debito: "Cartão de débito" } as const;
export type PaymentMethodKey = keyof typeof PAYMENT_METHOD_LABELS;
export type PaymentLineInput = { method: PaymentMethodKey; valueReais: string; feeReais: string; installments: string };
export type PaymentLine = { method: PaymentMethodKey; cents: number; fee_cents: number; installments: number };

export const emptyPaymentLine = (): PaymentLineInput => ({ method: "pix", valueReais: "", feeReais: "", installments: "1" });

function optionalCents(v: string): number {
  return v.trim() ? reportedReaisToCents(v) : 0;
}

/** Soma ainda não distribuída entre as formas de pagamento (pode ser negativa quando excede). */
export function paymentRemainingCents(totalCents: number, lines: PaymentLineInput[]): number {
  let paid = 0;
  for (const l of lines) { try { paid += optionalCents(l.valueReais); } catch { /* ignorado na prévia */ } }
  return totalCents - paid;
}

/** Valida e normaliza: soma deve ser igual ao total; taxa não negativa e não maior que o valor da parcela. Uma única linha vazia assume o total. */
export function paymentsPreview(totalCents: number, lines: PaymentLineInput[]): { payments: PaymentLine[]; feesCents: number } {
  if (lines.length === 0) throw new Error("Adicione ao menos uma forma de pagamento.");
  const payments = lines.map((l, i): PaymentLine => {
    if (!(l.method in PAYMENT_METHOD_LABELS)) throw new Error("Forma de pagamento inválida.");
    const cents = lines.length === 1 && !l.valueReais.trim() ? totalCents : reportedReaisToCents(l.valueReais);
    const fee = optionalCents(l.feeReais);
    if (cents <= 0) throw new Error(`Informe o valor pago na forma ${i + 1}.`);
    if (fee > cents) throw new Error("A taxa não pode ser maior que o valor pago nessa forma.");
    const inst = l.method === "credito" ? Math.min(Math.max(Number.parseInt(l.installments, 10) || 1, 1), 24) : 1;
    return { method: l.method, cents, fee_cents: fee, installments: inst };
  });
  const paid = payments.reduce((s, p) => s + p.cents, 0);
  if (paid !== totalCents) throw new Error(`A soma das formas de pagamento (${(paid / 100).toFixed(2).replace(".", ",")}) deve ser igual ao total cobrado.`);
  return { payments, feesCents: payments.reduce((s, p) => s + p.fee_cents, 0) };
}

export function parsePaymentDetails(details: unknown): PaymentLine[] {
  if (!Array.isArray(details)) return [];
  return details.filter((p): p is PaymentLine => Boolean(p) && typeof p === "object" && (p as PaymentLine).method in PAYMENT_METHOD_LABELS && typeof (p as PaymentLine).cents === "number");
}

export function paymentDetailsToInputs(details: unknown): PaymentLineInput[] {
  const list = parsePaymentDetails(details);
  if (list.length === 0) return [emptyPaymentLine()];
  const r = (c: number) => (c / 100).toFixed(2).replace(".", ",");
  return list.map((p) => ({ method: p.method, valueReais: r(p.cents), feeReais: p.fee_cents ? r(p.fee_cents) : "", installments: String(p.installments ?? 1) }));
}

/** Texto para a nota de garantia: só as formas (nunca taxas). */
export function paymentMethodsText(details: unknown): { method: string; installments: number } | null {
  const list = parsePaymentDetails(details);
  if (list.length === 0) return null;
  const names = [...new Set(list.map((p) => PAYMENT_METHOD_LABELS[p.method]))];
  const credit = list.find((p) => p.method === "credito");
  return { method: names.join(" + "), installments: list.length === 1 && credit ? credit.installments : 1 };
}

/** Resumo interno: total − peças − taxas = resultado dividido pela regra vigente. */
export function serviceFinalizationPreview(totalCents: number, partsCents: number, feesCents: number, rule: SplitRuleSnapshot) {
  if (partsCents + feesCents > totalCents) throw new Error("Peças e taxas não podem superar o total cobrado.");
  const laborCents = totalCents - partsCents - feesCents;
  return { totalCents, partsCents, feesCents, laborCents, ...splitLabor(laborCents, rule) };
}
