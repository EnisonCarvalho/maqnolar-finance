import { describe, it, expect } from "vitest";
import { visitRegion, validateVisitAmounts, validateSplitPercentages } from "@/lib/financial-rules";
import { visitCompositionPreview, serviceFinalizationPreview } from "@/lib/technician-service";
import { completionSummaryText } from "@/lib/whatsapp-summary";

describe("Visitas regionais e regras oficiais", () => {
  it("Fortaleza cobra 40 e divide 25/15", () => {
    expect(visitRegion(" Fortaleza ")).toBe("fortaleza");
    expect(visitCompositionPreview({ technicianFixedCents: 2500, companyFixedCents: 1500 })).toEqual({ totalCents: 4000, technicianShareCents: 2500, companyShareCents: 1500 });
  });
  it("qualquer outro município cobra 60 e divide 35/25", () => {
    for (const city of ["Caucaia", "Maracanaú", "Eusébio", "Recife"]) expect(visitRegion(city)).toBe("demais");
    expect(visitCompositionPreview({ technicianFixedCents: 3500, companyFixedCents: 2500 })).toEqual({ totalCents: 6000, technicianShareCents: 3500, companyShareCents: 2500 });
    expect(() => visitRegion("")).toThrow();
  });
  it("bloqueia parcelas que não somam o total", () => {
    expect(() => validateVisitAmounts(4000, 2500, 1500)).not.toThrow();
    expect(() => validateVisitAmounts(4000, 2500, 1000)).toThrow();
    expect(() => validateVisitAmounts(4000, -100, 4100)).toThrow();
  });
  it("bloqueia percentuais diferentes de 100", () => {
    expect(() => validateSplitPercentages(60, 40)).not.toThrow();
    expect(() => validateSplitPercentages(60, 50)).toThrow();
  });
  it("reajuste afeta novas prévias e resumo sem alterar snapshot antigo", () => {
    const old = visitCompositionPreview({ technicianFixedCents: 2500, companyFixedCents: 1500 });
    const adjusted = visitCompositionPreview({ technicianFixedCents: 2800, companyFixedCents: 1700 });
    expect(old.totalCents).toBe(4000);
    expect(adjusted.totalCents).toBe(4500);
    expect(completionSummaryText({ code: "TESTE", kind: "visita", customerName: "Fictício", technicianName: "Fictício", completedAt: "2026-12-28T00:00:00Z", visit: adjusted })).toMatch(/Total: R\$\s?45,00/);
  });
  it("percentual salvo divide somente total menos peças e taxas", () => {
    expect(serviceFinalizationPreview(50000, 20000, 1500, { technicianPercent: 60, companyPercent: 40, technicianFixedCents: null, companyFixedCents: null })).toEqual({ totalCents: 50000, partsCents: 20000, feesCents: 1500, laborCents: 28500, technicianShareCents: 17100, companyShareCents: 11400 });
  });
});
