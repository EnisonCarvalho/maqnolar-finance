import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatBRL } from "@/lib/format";
import { PAYMENT_METHOD_LABELS, emptyPaymentLine, paymentRemainingCents, type PaymentLineInput, type PaymentMethodKey } from "@/lib/technician-service";

/** Uma ou mais formas de pagamento (valor, taxa interna e parcelas), com o restante a distribuir. */
export function PaymentLinesEditor({ idPrefix, totalCents, lines, onChange }: { idPrefix: string; totalCents: number | null; lines: PaymentLineInput[]; onChange: (l: PaymentLineInput[]) => void }) {
  const set = (i: number, patch: Partial<PaymentLineInput>) => onChange(lines.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const remaining = totalCents == null ? null : lines.length === 1 && !lines[0]?.valueReais.trim() ? 0 : paymentRemainingCents(totalCents, lines);
  return (
    <div className="grid gap-2">
      <p className="text-sm font-medium">Formas de pagamento</p>
      {lines.map((l, i) => (
        <div key={i} className="grid gap-2 rounded-md border p-2">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
            <div className="grid gap-1">
              <Label htmlFor={`${idPrefix}-pm-${i}`} className="text-xs">Forma {i + 1}</Label>
              <Select value={l.method} onValueChange={(v) => set(i, { method: v as PaymentMethodKey })}>
                <SelectTrigger id={`${idPrefix}-pm-${i}`}><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {lines.length > 1 && <Button type="button" size="icon" variant="ghost" aria-label={`Remover forma ${i + 1}`} onClick={() => onChange(lines.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>}
          </div>
          <div className={`grid gap-2 ${l.method === "credito" ? "grid-cols-3" : "grid-cols-2"}`}>
            <div className="grid gap-1"><Label htmlFor={`${idPrefix}-pv-${i}`} className="text-xs">Valor pago (R$)</Label><Input id={`${idPrefix}-pv-${i}`} inputMode="decimal" placeholder={lines.length === 1 ? "Total" : "0,00"} value={l.valueReais} onChange={(e) => set(i, { valueReais: e.target.value })} /></div>
            <div className="grid gap-1"><Label htmlFor={`${idPrefix}-pf-${i}`} className="text-xs">Taxa (R$)</Label><Input id={`${idPrefix}-pf-${i}`} inputMode="decimal" placeholder="0,00" value={l.feeReais} onChange={(e) => set(i, { feeReais: e.target.value })} /></div>
            {l.method === "credito" && <div className="grid gap-1"><Label htmlFor={`${idPrefix}-pi-${i}`} className="text-xs">Parcelas</Label><Input id={`${idPrefix}-pi-${i}`} inputMode="numeric" value={l.installments} onChange={(e) => set(i, { installments: e.target.value })} /></div>}
          </div>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...lines, emptyPaymentLine()])}><Plus className="mr-1 h-4 w-4" />Adicionar forma de pagamento</Button>
        {remaining != null && <span className={`text-sm ${remaining === 0 ? "text-muted-foreground" : "text-destructive"}`}>Restante a distribuir: {formatBRL(remaining)}</span>}
      </div>
    </div>
  );
}

/** Resumo financeiro interno exibido antes de confirmar. */
export function FinalizationSummary({ preview, technicianLabel, companyLabel }: { preview: { totalCents: number; partsCents: number; feesCents: number; laborCents: number; technicianShareCents: number; companyShareCents: number } | null; technicianLabel: string; companyLabel: string }) {
  const v = (c: number | undefined) => (preview && c != null ? formatBRL(c) : "—");
  return (
    <dl className="grid gap-2 border-y py-3 text-sm">
      <div className="flex justify-between gap-2"><dt>Valor total cobrado</dt><dd className="font-semibold">{v(preview?.totalCents)}</dd></div>
      <div className="flex justify-between gap-2"><dt>− Custos das peças</dt><dd className="font-semibold">{v(preview?.partsCents)}</dd></div>
      <div className="flex justify-between gap-2"><dt>− Taxas de pagamento</dt><dd className="font-semibold">{v(preview?.feesCents)}</dd></div>
      <div className="flex justify-between gap-2"><dt>= Resultado para divisão</dt><dd className="font-semibold">{v(preview?.laborCents)}</dd></div>
      <div className="flex justify-between gap-2"><dt>{technicianLabel}</dt><dd className="font-semibold">{v(preview?.technicianShareCents)}</dd></div>
      <div className="flex justify-between gap-2"><dt>{companyLabel}</dt><dd className="font-semibold">{v(preview?.companyShareCents)}</dd></div>
    </dl>
  );
}
