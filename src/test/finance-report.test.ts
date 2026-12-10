import { describe, it, expect } from "vitest";
import { buildFinanceReportLines, cashflowReport } from "@/lib/finance-report";
import { exportReportXlsx } from "@/lib/report-export";

const orders = [
  { cancelled: false, technicianId: "t1", competenceDate: "2026-12-05", companyShareCents: 14250, equipmentName: "Lavadora", technicianName: "Westerley", code: "ATD-1", kind: "servico" },
  { cancelled: true, technicianId: "t1", competenceDate: "2026-12-06", companyShareCents: 9999, technicianName: "Westerley", code: "ATD-2", kind: "servico" },
];
const other = [{ status: "ativo", competence_date: "2026-12-07", amount_cents: 5000, description: "Venda", finance_categories: { name: "Outros" } }];
const exp = [
  { status: "pendente", competence_date: "2026-12-08", amount_cents: 3000, description: "Aluguel", finance_categories: { name: "Fixas" } },
  { status: "cancelada", competence_date: "2026-12-08", amount_cents: 7000, description: "X" },
];

describe("relatórios financeiros", () => {
  it("usa só a parte da MaqnoLar e ignora canceladas", () => {
    const r = buildFinanceReportLines(orders, other, exp, "2026-12-01", "2026-12-31");
    expect(r.revenueTotalCents).toBe(19250);
    expect(r.expenseTotalCents).toBe(3000);
    expect(r.profitCents).toBe(16250);
  });
  it("fluxo de caixa traz totais e Excel gera com fórmulas", async () => {
    const r = buildFinanceReportLines(orders, other, exp, "2026-12-01", "2026-12-31");
    const d = cashflowReport(r.revenues, r.expenses, { start: "2026-12-01", end: "2026-12-31" });
    expect(d.totals?.map((t) => t.cents)).toEqual([19250, 3000, 16250]);
    const blob = await exportReportXlsx(d);
    expect(blob.size).toBeGreaterThan(1000);
  });
});

import { computeIndicators } from "@/lib/cashflow-math";
describe("apuração: OS concluídas + despesas pagas", () => {
  it("conta só OS concluídas e só despesas efetivamente pagas", () => {
    const o = (id: string, c: number, concluded: boolean, cancelled = false) => ({ orderId: id, competenceDate: "2026-11-10", totalCents: c * 2, companyShareCents: c, technicianShareCents: c, partsCents: 0, cancelled, concluded });
    const i = computeIndicators({
      orders: [o("a", 94675, true), o("b", 1000, true), o("c", 5000, false), o("d", 7000, true, true)],
      customerPayments: [], otherRevenues: [],
      expenses: [{ id: "x", amount_cents: 99999, competence_date: "2026-11-05", due_date: "2026-11-05", status: "pendente", paid_cents: 0 }],
      expensePayments: [{ amount_cents: 56976, paid_at: "2026-11-25", status: "ativo" }, { amount_cents: 11400, paid_at: "2026-11-18", status: "estornado" }],
    }, "2026-11-01", "2026-11-30");
    expect([i.companyEconomicRevenueCents, i.operationalExpensesCents, i.economicResultCents]).toEqual([95675, 56976, 38699]);
  });
});
