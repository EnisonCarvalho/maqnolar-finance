import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { reportedReaisToCents, completionPreview, paymentsPreview, parseWarrantyDays, type PaymentLineInput } from "@/lib/technician-service";

function paymentInputs(v: unknown): PaymentLineInput[] {
  if (!Array.isArray(v) || v.length > 10) throw new Error("Formas de pagamento inválidas.");
  return v.map((p) => ({ method: String(p?.method ?? "") as PaymentLineInput["method"], valueReais: String(p?.valueReais ?? ""), feeReais: String(p?.feeReais ?? ""), installments: String(p?.installments ?? "1") }));
}

function orderId(value: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) throw new Error("Atendimento inválido.");
  return value;
}

export const reportTechnicianValue = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { orderId: string; valueReais: string }) => ({ orderId: orderId(input.orderId), cents: reportedReaisToCents(input.valueReais) }))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("report_technician_value", { _order: data.orderId, _cents: data.cents });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const confirmVisitComposition = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { orderId: string; reason?: string }) => ({ orderId: orderId(input.orderId), reason: (input.reason ?? "").trim().slice(0, 1000) }))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("confirm_visit_composition", { _order: data.orderId, _reason: data.reason });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const confirmServiceComposition = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { orderId: string; totalReais: string; partsReais: string; reason?: string; payments?: PaymentLineInput[]; partItems?: { description: string; valueReais: string }[]; warrantyDays?: string }) => {
    const total = reportedReaisToCents(input.totalReais);
    let parts = reportedReaisToCents(input.partsReais);
    let partItems: { description: string; cents: number }[] | null = null;
    if (input.partItems) {
      if (!Array.isArray(input.partItems) || input.partItems.length > 50) throw new Error("Lista de peças inválida.");
      partItems = input.partItems.map((p) => {
        const description = String(p?.description ?? "").trim().slice(0, 200);
        if (!description) throw new Error("Informe o nome de cada peça.");
        return { description, cents: reportedReaisToCents(String(p?.valueReais ?? "")) };
      });
      parts = partItems.reduce((a, p) => a + p.cents, 0);
    }
    const payments = input.payments ? paymentsPreview(total, paymentInputs(input.payments)).payments : null;
    return { orderId: orderId(input.orderId), total, parts, reason: (input.reason ?? "").trim().slice(0, 1000), payments, partItems, warrantyDays: parseWarrantyDays(input.warrantyDays) };
  })
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("confirm_service_composition", {
      _order: data.orderId, _total: data.total, _parts: data.parts, _reason: data.reason,
      ...(data.payments ? { _payments: data.payments } : {}),
      ...(data.partItems ? { _part_items: data.partItems } : {}),
      ...(data.warrantyDays != null ? { _warranty_days: data.warrantyDays } : {}),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
export const completeServiceWithValues = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { orderId: string; totalReais: string; parts: { description: string; valueReais: string }[]; warrantyDays?: string; payments: PaymentLineInput[] }) => {
    if (!Array.isArray(input.parts) || input.parts.length > 50) throw new Error("Lista de peças inválida.");
    const preview = completionPreview(
      String(input.totalReais ?? ""),
      input.parts.map((p) => ({ description: String(p?.description ?? "").slice(0, 200), valueReais: String(p?.valueReais ?? "") })),
      input.warrantyDays,
    );
    const pay = paymentsPreview(preview.totalCents, paymentInputs(input.payments));
    if (preview.partsCents + pay.feesCents > preview.totalCents) throw new Error("A soma das peças e taxas não pode ultrapassar o total cobrado.");
    return { orderId: orderId(input.orderId), cents: preview.totalCents, parts: preview.parts, warrantyDays: preview.warrantyDays, payments: pay.payments };
  })
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("complete_service_with_values", {
      _order: data.orderId,
      _cents: data.cents,
      _parts: data.parts,
      _payments: data.payments,
      ...(data.warrantyDays != null ? { _warranty_days: data.warrantyDays } : {}),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
