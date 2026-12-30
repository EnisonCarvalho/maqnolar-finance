CREATE FUNCTION public.apply_rule_to_open_orders() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NEW.kind='mao_obra' THEN
  UPDATE public.order_financials f SET rule_technician_percent=NEW.technician_percent,rule_company_percent=NEW.company_percent,technician_share_cents=round(f.labor_cents*NEW.technician_percent/100),company_share_cents=f.labor_cents-round(f.labor_cents*NEW.technician_percent/100)
  FROM public.service_orders o WHERE o.id=f.order_id AND f.kind='servico' AND o.completed_at IS NULL AND o.test_reset_batch IS NULL AND o.status NOT IN ('servico_concluido','visita_concluida','finalizado','aguardando_pagamento','cancelado');
 ELSIF NEW.kind='visita' AND NEW.region IN ('fortaleza','demais') THEN
  UPDATE public.order_financials f SET total_cents=NEW.total_cents,rule_technician_fixed_cents=NEW.technician_fixed_cents,rule_company_fixed_cents=NEW.company_fixed_cents,technician_share_cents=NEW.technician_fixed_cents,company_share_cents=NEW.company_fixed_cents
  FROM public.service_orders o WHERE o.id=f.order_id AND f.kind='visita' AND o.completed_at IS NULL AND o.test_reset_batch IS NULL AND o.status NOT IN ('servico_concluido','visita_concluida','finalizado','aguardando_pagamento','cancelado') AND length(trim(coalesce(o.cidade,'')))>0 AND (CASE WHEN lower(trim(o.cidade))='fortaleza' THEN 'fortaleza' ELSE 'demais' END)=NEW.region;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.apply_rule_to_open_orders() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER apply_saved_financial_rule AFTER INSERT ON public.split_rules FOR EACH ROW EXECUTE FUNCTION public.apply_rule_to_open_orders();