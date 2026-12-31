import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/use-session";
import { formatBRL, parseBRLToCents, formatDateBR } from "@/lib/format";
import type { Tables } from "@/integrations/supabase/types";
import { validateVisitAmounts, validateSplitPercentages } from "@/lib/financial-rules";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/_authenticated/divisao-financeira")({
  head: () => ({
    meta: [
      { title: "Composição financeira — MaqnoLar Financeiro" },
      { name: "description", content: "Regras de divisão entre técnico e MaqnoLar." },
      { property: "og:title", content: "Composição financeira — MaqnoLar Financeiro" },
      { property: "og:description", content: "Regras de divisão entre técnico e MaqnoLar." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SplitRulesPage,
});

type SplitRule = Tables<"split_rules">;

function useSplitRules() {
  return useQuery({
    queryKey: ["split-rules"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("split_rules")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

function SplitRulesPage() {
  const { data: session } = useSession();
  const qc = useQueryClient();
  const { data } = useSplitRules();

  if (!session?.isAdmin) {
    return <p className="text-muted-foreground">Esta área é exclusiva para administradores.</p>;
  }

  const rules = data ?? [];
  const currentFortaleza = rules.find((r) => r.kind === "visita" && r.region === "fortaleza" && !r.valid_until);
  const currentDemais = rules.find((r) => r.kind === "visita" && r.region === "demais" && !r.valid_until);
  const currentMaoObra = rules.find((r) => r.kind === "mao_obra" && !r.valid_until);
  const history = rules.filter((r) => r.valid_until);
  const refresh = () => qc.invalidateQueries();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold md:text-3xl">Composição financeira</h1>
        <p className="mt-1 text-muted-foreground">
          Regras de divisão entre técnico e MaqnoLar. Mudanças valem para atendimentos ainda não finalizados e futuros — o histórico
          de cada atendimento preserva a regra aplicada.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <VisitaRuleCard region="fortaleza" current={currentFortaleza} onDone={refresh} />
        <VisitaRuleCard region="demais" current={currentDemais} onDone={refresh} />
        <MaoObraRuleCard current={currentMaoObra} onDone={refresh} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Histórico de regras</CardTitle>
          <CardDescription>Versões anteriores, preservadas para conferência.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {history.length === 0 && <p className="text-muted-foreground">Nenhuma regra substituída ainda.</p>}
          {history.map((r) => (
            <div key={r.id} className="flex flex-wrap justify-between gap-2 border-b py-2 last:border-0">
              <span>
                <strong>{r.kind === "visita" ? `Visita · ${r.region === "fortaleza" ? "Fortaleza" : r.region === "demais" ? "Demais cidades" : "Regra anterior"}` : "Mão de obra"}</strong> —{" "}
                {r.kind === "visita"
                  ? `técnico ${formatBRL(r.technician_fixed_cents)} / MaqnoLar ${formatBRL(r.company_fixed_cents)}`
                  : `técnico ${r.technician_percent}% / MaqnoLar ${r.company_percent}%`}
              </span>
              <span className="text-muted-foreground">
                vigente de {formatDateBR(r.valid_from)} até {formatDateBR(r.valid_until)}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function VisitaRuleCard({ region, current, onDone }: { region: "fortaleza" | "demais"; current?: SplitRule | undefined; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [total, setTotal] = useState("");
  const [tecnico, setTecnico] = useState("");
  const [empresa, setEmpresa] = useState("");
  const label = region === "fortaleza" ? "Fortaleza" : "Demais cidades";
  async function submit(e: FormEvent) {
    e.preventDefault();
    const t = parseBRLToCents(tecnico), m = parseBRLToCents(empresa), v = parseBRLToCents(total);
    try { if (t == null || m == null || v == null) throw new Error("Informe total e parcelas válidos."); validateVisitAmounts(v, t, m); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Valores inválidos."); return; }
    setBusy(true);
    const { error } = await supabase.rpc("save_financial_rule", { _kind: "visita", _region: region, _total: v!, _technician: t!, _company: m! });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Regra de visita atualizada. Atendimentos concluídos preservados.");
    setTotal(""); setTecnico(""); setEmpresa(""); onDone();
  }
  return <Card>
    <CardHeader><CardTitle>Somente visita · {label}</CardTitle><CardDescription>{region === "fortaleza" ? "Atendimentos na cidade de Fortaleza." : "Qualquer município diferente de Fortaleza."} Se o serviço for aprovado, a visita não é cobrada à parte.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
      <p className="text-sm">Regra atual: cliente paga <strong>{formatBRL(current?.total_cents)}</strong> — técnico <strong>{formatBRL(current?.technician_fixed_cents)}</strong>, MaqnoLar <strong>{formatBRL(current?.company_fixed_cents)}</strong>.</p>
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-2"><Label htmlFor={`${region}-total`}>Valor total da visita (R$)</Label><Input id={`${region}-total`} inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} /></div>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2"><Label htmlFor={`${region}-tech`}>Parte do técnico (R$)</Label><Input id={`${region}-tech`} inputMode="decimal" value={tecnico} onChange={(e) => setTecnico(e.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor={`${region}-company`}>Parte da MaqnoLar (R$)</Label><Input id={`${region}-company`} inputMode="decimal" value={empresa} onChange={(e) => setEmpresa(e.target.value)} /></div>
        </div>
        <Button type="submit" disabled={busy}>{busy ? "Salvando..." : `Salvar visita · ${label}`}</Button>
      </form>
    </CardContent>
  </Card>;
}

function MaoObraRuleCard({ current, onDone }: { current?: SplitRule | undefined; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [tecnico, setTecnico] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const t = Number(tecnico.replace(",", "."));
    if (!tecnico.trim() || !Number.isFinite(t) || t < 0 || t > 100) {
      toast.error("Informe um percentual entre 0 e 100.");
      return;
    }
    setBusy(true);
    const m = Math.round((100 - t) * 100) / 100;
    try { validateSplitPercentages(t, m); } catch { setBusy(false); toast.error("As porcentagens devem totalizar 100%."); return; }
    const { error: err } = await supabase.rpc("save_financial_rule", { _kind: "mao_obra", _region: "geral", _technician_percent: t, _company_percent: m });
    setBusy(false);
    if (err) {
      toast.error(err.message);
      return;
    }
    toast.success("Regra de mão de obra atualizada. Atendimentos concluídos preservados.");
    setTecnico("");
    onDone();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Mão de obra (serviço aprovado)</CardTitle>
        <CardDescription>
          Divisão percentual da mão de obra. O custo das peças é separado e não entra nessa divisão.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm">
          Regra atual: técnico <strong>{current?.technician_percent ?? "—"}%</strong>, MaqnoLar{" "}
          <strong>{current?.company_percent ?? "—"}%</strong>.
        </p>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="labor-percent">Percentual do técnico (%)</Label>
            <Input id="labor-percent" inputMode="decimal" placeholder="50" value={tecnico} onChange={(e) => setTecnico(e.target.value)} />
            <p className="text-xs text-muted-foreground">A MaqnoLar fica com o restante até completar 100%.</p>
          </div>
          <Button type="submit" disabled={busy}>
            {busy ? "Salvando..." : "Salvar nova regra de mão de obra"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
