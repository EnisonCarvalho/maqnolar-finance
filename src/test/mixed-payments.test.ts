import { describe, expect, it } from "vitest";
import { paymentsPreview, serviceFinalizationPreview, paymentMethodsText, paymentRemainingCents } from "@/lib/technician-service";
import { periodRange } from "@/lib/cashflow-math";

const rule = { technicianPercent: 50, companyPercent: 50, technicianFixedCents: null, companyFixedCents: null };

describe("pagamentos mistos e divisão", () => {
  it("R$500 = Pix 200 + crédito 300 com taxa 15", () => {
    const r = paymentsPreview(50000, [
      { method: "pix", valueReais: "200,00", feeReais: "", installments: "1" },
      { method: "credito", valueReais: "300,00", feeReais: "15,00", installments: "3" },
    ]);
    expect(r.feesCents).toBe(1500);
    expect(r.payments[1]).toEqual({ method: "credito", cents: 30000, fee_cents: 1500, installments: 3 });
  });
  it("bloqueia soma divergente, taxa maior que a parcela e valor negativo", () => {
    expect(() => paymentsPreview(50000, [{ method: "pix", valueReais: "400,00", feeReais: "", installments: "1" }])).toThrow();
    expect(() => paymentsPreview(10000, [{ method: "credito", valueReais: "100,00", feeReais: "150,00", installments: "1" }])).toThrow();
    expect(() => paymentsPreview(10000, [{ method: "pix", valueReais: "-100,00", feeReais: "", installments: "1" }])).toThrow();
  });
  it("pagamento único vazio assume o total", () => {
    expect(paymentsPreview(12345, [{ method: "dinheiro", valueReais: "", feeReais: "", installments: "1" }]).payments[0]?.cents).toBe(12345);
  });
  it("restante a distribuir", () => {
    expect(paymentRemainingCents(50000, [{ method: "pix", valueReais: "200", feeReais: "", installments: "1" }])).toBe(30000);
  });
  it("500 − 200 peças − 15 taxas = 285; 142,50 para cada", () => {
    const p = serviceFinalizationPreview(50000, 20000, 1500, rule);
    expect(p.laborCents).toBe(28500);
    expect(p.companyShareCents).toBe(14250);
    expect(p.technicianShareCents).toBe(14250);
  });
  it("centavos ímpares não se perdem", () => {
    const p = serviceFinalizationPreview(10001, 0, 0, rule);
    expect(p.companyShareCents + p.technicianShareCents).toBe(10001);
  });
  it("nota mostra apenas as formas, sem taxas", () => {
    expect(paymentMethodsText([{ method: "pix", cents: 20000, fee_cents: 0, installments: 1 }, { method: "credito", cents: 30000, fee_cents: 1500, installments: 3 }])).toEqual({ method: "Pix + Cartão de crédito", installments: 1 });
  });
  it("mês anterior", () => {
    expect(periodRange("mes_anterior", { start: "", end: "" }, new Date(2026, 0, 15))).toEqual({ start: "2025-12-01", end: "2025-12-31" });
  });
});
