import type { ReportData, ReportSection } from "@/lib/report-export";
import { formatBRL } from "@/lib/format";
/**
 * Linhas dos relatórios de Receitas, Despesas e Fluxo de Caixa (PDF/Excel).
 * Usa exatamente os mesmos filtros de computeIndicators: receitas = parte da
 * MaqnoLar nas OS não canceladas + receitas manuais ativas (competência);
 * despesas = despesas não canceladas (competência). Ganhos dos técnicos,
 * peças e taxas já estão fora de company_share e não são descontados de novo.
 */
export type RevenueLine = { date: string; type: "Receita"; technicianId: string | null; manual: boolean; equipment: string; technician: string; category: string; description: string; amountCents: number };
export type ExpenseLine = { date: string; type: "Despesa"; category: string; description: string; amountCents: number };

const within = (d: string | null | undefined, s: string, e: string) => !!d && d.slice(0, 10) >= s && d.slice(0, 10) <= e;

export function buildFinanceReportLines(
  orders: { cancelled: boolean; concluded?: boolean; technicianId: string | null; competenceDate: string; companyShareCents: number; equipmentName?: string; technicianName: string; code: string; kind: string }[],
  otherRevenues: { status: string; competence_date: string; received_at?: string | null; amount_cents: number; description?: string | null; finance_categories?: { name: string } | null }[],
  expenses: { status: string; competence_date: string; amount_cents: number; description?: string | null; finance_categories?: { name: string } | null }[],
  start: string,
  end: string,
) {
  const revenues: RevenueLine[] = [
    ...orders.filter((o) => !o.cancelled && o.concluded !== false && within(o.competenceDate, start, end)).map((o) => ({
      date: o.competenceDate, type: "Receita" as const, technicianId: o.technicianId, manual: false, equipment: o.equipmentName || "—", technician: o.technicianName,
      category: o.kind === "visita" ? "Visita" : "Serviço", description: o.code, amountCents: o.companyShareCents,
    })),
    ...otherRevenues.filter((r) => r.status === "ativo" && within(r.received_at ?? r.competence_date, start, end)).map((r) => ({
      date: (r.received_at ?? r.competence_date).slice(0, 10), type: "Receita" as const, technicianId: null, manual: true, equipment: "", technician: "",
      category: r.finance_categories?.name ?? "Receita manual", description: r.description ?? "", amountCents: r.amount_cents,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const expensesOut: ExpenseLine[] = expenses.filter((e) => e.status !== "cancelada" && within(e.competence_date, start, end)).map((e) => ({
    date: e.competence_date.slice(0, 10), type: "Despesa" as const, category: e.finance_categories?.name ?? "Sem categoria", description: e.description ?? "", amountCents: e.amount_cents,
  })).sort((a, b) => a.date.localeCompare(b.date));
  const revenueTotalCents = revenues.reduce((s, r) => s + r.amountCents, 0);
  const expenseTotalCents = expensesOut.reduce((s, e) => s + e.amountCents, 0);
  return { revenues, expenses: expensesOut, revenueTotalCents, expenseTotalCents, profitCents: revenueTotalCents - expenseTotalCents };
}

const revenueSection = (lines: RevenueLine[]): ReportSection => ({
  title: "Receitas",
  columns: ["Data", "Tipo", "Equipamento", "Técnico", "Categoria / Descrição", "Valor MaqnoLar"],
  colTypes: ["date", "text", "text", "text", "text", "money"],
  rows: lines.map((l) => [l.date, l.type, l.manual ? "" : l.equipment, l.manual ? "" : l.technician, l.manual ? [l.category, l.description].filter(Boolean).join(" — ") : `${l.category} ${l.description}`, l.amountCents]),
  totalCol: 5,
  totalLabel: "Total de receitas da MaqnoLar",
});

const expenseSection = (lines: ExpenseLine[]): ReportSection => ({
  title: "Despesas",
  columns: ["Data", "Tipo", "Referência / Categoria", "Nome / Descrição", "Valor"],
  colTypes: ["date", "text", "text", "text", "money"],
  rows: lines.map((l) => [l.date, l.type, l.category, l.description, l.amountCents]),
  totalCol: 4,
  totalLabel: "Total de despesas da MaqnoLar",
});

const sum = (xs: { amountCents: number }[]) => xs.reduce((s, x) => s + x.amountCents, 0);
type Period = { start: string; end: string };

export function revenueReport(lines: RevenueLine[], period: Period): ReportData {
  const t = sum(lines);
  return { title: "Relatório de Receitas", period, criteria: "Atendimentos concluídos (data de conclusão) e receitas manuais recebidas. Somente a parte da MaqnoLar (peças, taxas e ganhos dos técnicos já descontados).",
    indicators: [{ label: "Total de receitas da MaqnoLar", text: formatBRL(t), cents: t }], columns: [], colTypes: [], rows: [], sections: [revenueSection(lines)] };
}

export function expenseReport(lines: ExpenseLine[], period: Period): ReportData {
  const t = sum(lines);
  return { title: "Relatório de Despesas", period, criteria: "Despesas efetivamente pagas pela MaqnoLar no período (data do pagamento).",
    indicators: [{ label: "Total de despesas da MaqnoLar", text: formatBRL(t), cents: t }], columns: [], colTypes: [], rows: [], sections: [expenseSection(lines)] };
}

export function cashflowReport(revenues: RevenueLine[], expenses: ExpenseLine[], period: Period): ReportData {
  const r = sum(revenues), e = sum(expenses);
  const totals = [
    { label: "Total de receitas da MaqnoLar", cents: r, formula: "S0" },
    { label: "Total de despesas da MaqnoLar", cents: e, formula: "S1" },
    { label: "Lucro da MaqnoLar (Receitas - Despesas)", cents: r - e, formula: "S0-S1" },
  ];
  return { title: "Relatório de Fluxo de Caixa", period, criteria: "Lucro = Receitas da MaqnoLar − Despesas da MaqnoLar, por competência. Ganhos dos técnicos não entram.",
    indicators: totals.map((x) => ({ label: x.label, text: formatBRL(x.cents), cents: x.cents })), columns: [], colTypes: [], rows: [],
    sections: [revenueSection(revenues), expenseSection(expenses)], totals };
}
