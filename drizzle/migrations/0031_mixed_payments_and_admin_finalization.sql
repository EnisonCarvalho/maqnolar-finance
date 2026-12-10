ALTER TABLE public.service_orders ADD COLUMN IF NOT EXISTS payment_details jsonb;
ALTER TABLE public.order_financials ADD COLUMN IF NOT EXISTS payment_fees_cents integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.normalize_payment_details(_payments jsonb, _total integer)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public' AS $$
DECLARE p jsonb; norm jsonb := '[]'::jsonb; m text; c integer; f integer; i integer; s integer := 0;
BEGIN
 IF _payments IS NULL OR _payments='null'::jsonb THEN RETURN NULL; END IF;
 IF jsonb_typeof(_payments)<>'array' OR jsonb_array_length(_payments)>10 THEN RAISE EXCEPTION 'Formas de pagamento inválidas.'; END IF;
 IF jsonb_array_length(_payments)=0 THEN RETURN NULL; END IF;
 FOR p IN SELECT * FROM jsonb_array_elements(_payments) LOOP
  m := p->>'method';
  IF m IS NULL OR m NOT IN ('pix','dinheiro','credito','debito') THEN RAISE EXCEPTION 'Forma de pagamento inválida.'; END IF;
  IF jsonb_typeof(p->'cents')<>'number' OR jsonb_typeof(coalesce(p->'fee_cents','0'::jsonb))<>'number' THEN RAISE EXCEPTION 'Valor de pagamento inválido.'; END IF;
  c := (p->>'cents')::integer; f := coalesce((p->>'fee_cents')::integer,0);
  IF c<=0 OR f<0 OR f>c THEN RAISE EXCEPTION 'Pagamento sem valor, negativo ou com taxa maior que o valor pago.'; END IF;
  i := CASE WHEN m='credito' THEN greatest(1,least(coalesce((p->>'installments')::integer,1),24)) ELSE 1 END;
  s := s+c; norm := norm||jsonb_build_array(jsonb_build_object('method',m,'cents',c,'fee_cents',f,'installments',i));
 END LOOP;
 IF s<>_total THEN RAISE EXCEPTION 'A soma das formas de pagamento deve ser igual ao total cobrado.'; END IF;
 RETURN norm;
END $$;

CREATE OR REPLACE FUNCTION public.guard_technician_order_update()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE ex text[] := ARRAY['status','updated_at','executed_at','completed_at','technician_reported_cents','technician_reported_at','technician_reported_by','technician_reported_name','technician_reported_parts','offered_warranty_days','payment_details'];
BEGIN
 IF public.has_role(auth.uid(),'admin') THEN
  IF NEW.technician_reported_cents IS DISTINCT FROM OLD.technician_reported_cents OR NEW.technician_reported_parts IS DISTINCT FROM OLD.technician_reported_parts OR NEW.technician_reported_by IS DISTINCT FROM OLD.technician_reported_by OR NEW.technician_reported_at IS DISTINCT FROM OLD.technician_reported_at OR NEW.technician_reported_name IS DISTINCT FROM OLD.technician_reported_name THEN RAISE EXCEPTION 'A declaração original do técnico é preservada; corrija a apuração administrativa.'; END IF;
  RETURN NEW;
 END IF;
 IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(),'admin') THEN
  IF NOT public.has_role(auth.uid(),'tecnico') OR OLD.technician_id IS DISTINCT FROM public.my_technician_id() THEN RAISE EXCEPTION 'Este atendimento não é seu.'; END IF;
  IF (to_jsonb(NEW)-ex) IS DISTINCT FROM (to_jsonb(OLD)-ex) THEN RAISE EXCEPTION 'Técnico não pode alterar dados administrativos ou financeiros.'; END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT ((NEW.status='servico_em_andamento' AND OLD.status IN ('novo','aguardando_agendamento','visita_agendada','tecnico_a_caminho','em_diagnostico','orcamento_aprovado','aguardando_peca')) OR (NEW.status IN ('servico_concluido','visita_concluida') AND OLD.status='servico_em_andamento')) THEN RAISE EXCEPTION 'Transição de atendimento não permitida nesta etapa.'; END IF;
  IF NEW.status='servico_concluido' AND OLD.status<>'servico_concluido' AND NEW.technician_reported_cents IS NULL THEN RAISE EXCEPTION 'Informe o valor total cobrado para concluir o serviço.'; END IF;
  IF (NEW.technician_reported_cents IS DISTINCT FROM OLD.technician_reported_cents OR NEW.technician_reported_parts IS DISTINCT FROM OLD.technician_reported_parts OR NEW.offered_warranty_days IS DISTINCT FROM OLD.offered_warranty_days OR NEW.payment_details IS DISTINCT FROM OLD.payment_details) AND NOT (OLD.status='servico_em_andamento' AND NEW.status='servico_concluido') THEN RAISE EXCEPTION 'O valor cobrado é informado somente ao concluir o serviço.'; END IF;
 END IF;
 IF NEW.technician_reported_cents IS DISTINCT FROM OLD.technician_reported_cents OR NEW.technician_reported_parts IS DISTINCT FROM OLD.technician_reported_parts OR NEW.offered_warranty_days IS DISTINCT FROM OLD.offered_warranty_days THEN
  IF NOT public.has_role(auth.uid(),'tecnico') OR OLD.technician_id IS DISTINCT FROM public.my_technician_id() THEN RAISE EXCEPTION 'Somente o técnico responsável pode informar este valor.'; END IF;
  IF OLD.financial_confirmed_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.order_financials WHERE order_id=OLD.id) THEN RAISE EXCEPTION 'Apuração financeira já confirmada; valor do técnico bloqueado.'; END IF;
  IF OLD.status IN ('cancelado','finalizado') THEN RAISE EXCEPTION 'Atendimento encerrado.'; END IF;
  IF NEW.technician_reported_cents IS NULL THEN RAISE EXCEPTION 'Informe um valor válido.'; END IF;
  NEW.technician_reported_at:=now(); NEW.technician_reported_by:=auth.uid(); SELECT full_name INTO NEW.technician_reported_name FROM public.profiles WHERE id=auth.uid();
 ELSE NEW.technician_reported_at:=OLD.technician_reported_at; NEW.technician_reported_by:=OLD.technician_reported_by; NEW.technician_reported_name:=OLD.technician_reported_name;
 END IF;
 RETURN NEW;
END $function$;

DROP FUNCTION IF EXISTS public.complete_service_with_values(uuid, integer, jsonb, integer);
CREATE FUNCTION public.complete_service_with_values(_order uuid, _cents integer, _parts jsonb, _warranty_days integer DEFAULT NULL, _payments jsonb DEFAULT NULL)
 RETURNS void LANGUAGE plpgsql SET search_path TO 'public'
AS $function$
DECLARE p jsonb; norm jsonb := '[]'::jsonb; d text; c integer; s integer := 0; summary text := ''; wtext text := ''; pays jsonb; fees integer := 0;
BEGIN
 IF NOT public.has_role(auth.uid(),'tecnico') THEN RAISE EXCEPTION 'Somente o técnico responsável conclui o serviço.'; END IF;
 IF _cents IS NULL OR _cents<0 THEN RAISE EXCEPTION 'Informe o valor total cobrado.'; END IF;
 IF _warranty_days IS NOT NULL AND _warranty_days<1 THEN RAISE EXCEPTION 'Informe um prazo de garantia inteiro positivo em dias.'; END IF;
 IF _parts IS NULL THEN _parts:='[]'::jsonb; END IF;
 IF jsonb_typeof(_parts)<>'array' OR jsonb_array_length(_parts)>50 THEN RAISE EXCEPTION 'Lista de peças inválida.'; END IF;
 FOR p IN SELECT * FROM jsonb_array_elements(_parts) LOOP
  d:=left(trim(coalesce(p->>'description','')),200);
  IF d='' THEN RAISE EXCEPTION 'Informe a descrição de cada peça.'; END IF;
  IF jsonb_typeof(p->'cents')<>'number' THEN RAISE EXCEPTION 'Valor de peça inválido.'; END IF;
  c:=(p->>'cents')::integer;
  IF c<0 THEN RAISE EXCEPTION 'Valor de peça inválido.'; END IF;
  s:=s+c; norm:=norm||jsonb_build_array(jsonb_build_object('description',d,'cents',c));
  summary:=summary||CASE WHEN summary='' THEN '' ELSE '; ' END||d||' '||c||' centavos';
 END LOOP;
 pays := public.normalize_payment_details(_payments,_cents);
 SELECT coalesce(sum((x->>'fee_cents')::integer),0) INTO fees FROM jsonb_array_elements(coalesce(pays,'[]'::jsonb)) x;
 IF s+fees>_cents THEN RAISE EXCEPTION 'A soma das peças e taxas não pode ultrapassar o total cobrado.'; END IF;
 UPDATE public.service_orders SET status='servico_concluido', technician_reported_cents=_cents, technician_reported_parts=norm, offered_warranty_days=_warranty_days, payment_details=pays WHERE id=_order AND technician_id=public.my_technician_id() AND status='servico_em_andamento';
 IF NOT FOUND THEN RAISE EXCEPTION 'Atendimento não está em serviço iniciado ou não é seu.'; END IF;
 wtext := CASE WHEN _warranty_days IS NULL THEN '' ELSE ', garantia informada: '||_warranty_days||' dias' END
   || CASE WHEN pays IS NULL THEN '' ELSE ', pagamentos: '||(SELECT string_agg((x->>'method')||' '||(x->>'cents')||' (taxa '||(x->>'fee_cents')||')',' + ') FROM jsonb_array_elements(pays) x) END;
 INSERT INTO public.service_order_events(order_id,event_type,description,actor_user_id,actor_name)
 SELECT _order,'conclusao','Serviço concluído pelo técnico: total cobrado '||_cents||' centavos, peças '||s||' centavos'||CASE WHEN summary='' THEN ' (nenhuma peça)' ELSE ' ('||summary||')' END||wtext||'. Aguardando conferência do administrador.',auth.uid(),full_name FROM public.profiles WHERE id=auth.uid();
END $function$;
GRANT EXECUTE ON FUNCTION public.complete_service_with_values(uuid, integer, jsonb, integer, jsonb) TO authenticated;

DROP FUNCTION IF EXISTS public.confirm_service_composition(uuid, integer, integer, text);
CREATE FUNCTION public.confirm_service_composition(_order uuid, _total integer, _parts integer, _reason text, _payments jsonb DEFAULT NULL, _part_items jsonb DEFAULT NULL, _warranty_days integer DEFAULT NULL)
 RETURNS void LANGUAGE plpgsql SET search_path TO 'public'
AS $function$
DECLARE r public.split_rules; labor integer; tech integer; paid integer; initial_confirmation boolean := length(trim(coalesce(_reason,'')))=0; order_status text; prev_kind text; pays jsonb; fees integer := 0; items jsonb := NULL; p jsonb; isum integer := 0;
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Somente administradores confirmam a composição financeira.'; END IF;
 IF _total IS NULL OR _parts IS NULL OR _total<0 OR _parts<0 OR _parts>_total THEN RAISE EXCEPTION 'Valores inválidos: peças não podem superar o total.'; END IF;
 IF NOT initial_confirmation AND length(trim(_reason))<3 THEN RAISE EXCEPTION 'Informe a justificativa da correção.'; END IF;
 IF _warranty_days IS NOT NULL AND _warranty_days<1 THEN RAISE EXCEPTION 'Informe um prazo de garantia inteiro positivo em dias.'; END IF;
 pays := public.normalize_payment_details(_payments,_total);
 SELECT coalesce(sum((x->>'fee_cents')::integer),0) INTO fees FROM jsonb_array_elements(coalesce(pays,'[]'::jsonb)) x;
 IF _part_items IS NOT NULL AND jsonb_typeof(_part_items)='array' THEN
  IF jsonb_array_length(_part_items)>50 THEN RAISE EXCEPTION 'Lista de peças inválida.'; END IF;
  items := '[]'::jsonb;
  FOR p IN SELECT * FROM jsonb_array_elements(_part_items) LOOP
   IF length(trim(coalesce(p->>'description','')))=0 OR jsonb_typeof(p->'cents')<>'number' OR (p->>'cents')::integer<0 THEN RAISE EXCEPTION 'Peça inválida: informe nome e custo.'; END IF;
   isum := isum+(p->>'cents')::integer;
   items := items||jsonb_build_array(jsonb_build_object('description',left(trim(p->>'description'),200),'cents',(p->>'cents')::integer));
  END LOOP;
  IF isum<>_parts THEN RAISE EXCEPTION 'A soma das peças não confere com o custo total informado.'; END IF;
 END IF;
 IF _parts+fees>_total THEN RAISE EXCEPTION 'Peças e taxas não podem superar o total cobrado.'; END IF;
 SELECT status::text INTO order_status FROM public.service_orders WHERE id=_order FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Atendimento não encontrado.'; END IF;
 IF order_status='cancelado' THEN RAISE EXCEPTION 'Atendimento cancelado não pode ter valores confirmados.'; END IF;
 SELECT kind INTO prev_kind FROM public.order_financials WHERE order_id=_order;
 IF initial_confirmation THEN
  IF prev_kind IS NOT NULL OR EXISTS(SELECT 1 FROM public.service_orders WHERE id=_order AND financial_confirmed_at IS NOT NULL) THEN RAISE EXCEPTION 'Valores já confirmados. Para alterar, use a correção com justificativa.'; END IF;
 END IF;
 IF prev_kind='visita' THEN
  IF EXISTS(SELECT 1 FROM public.customer_payments WHERE order_id=_order AND status='ativo') THEN RAISE EXCEPTION 'Há recebimento ativo da visita nesta OS. Estorne-o antes de corrigir para serviço.'; END IF;
  IF EXISTS(SELECT 1 FROM public.technician_transfers WHERE _order=ANY(order_ids) AND status='ativo') THEN RAISE EXCEPTION 'Há repasse ativo vinculado a esta OS. Estorne-o antes de corrigir para serviço.'; END IF;
 END IF;
 IF order_status NOT IN ('servico_concluido','aguardando_pagamento','finalizado') THEN
  UPDATE public.service_orders SET status='servico_concluido' WHERE id=_order;
 END IF;
 IF pays IS NOT NULL OR items IS NOT NULL OR _warranty_days IS NOT NULL THEN
  UPDATE public.service_orders SET payment_details=coalesce(pays,payment_details), corrected_parts=coalesce(items,corrected_parts), offered_warranty_days=coalesce(_warranty_days,offered_warranty_days) WHERE id=_order;
 END IF;
 PERFORM public.assert_month_open((SELECT coalesce(completed_at,now())::date FROM public.service_orders WHERE id=_order));
 SELECT coalesce(sum(amount_cents),0) INTO paid FROM public.customer_payments WHERE order_id=_order AND status='ativo';
 IF _total<paid THEN RAISE EXCEPTION 'Total inferior aos recebimentos já registrados.'; END IF;
 SELECT * INTO r FROM public.split_rules WHERE kind='mao_obra' AND valid_from<=now() AND (valid_until IS NULL OR valid_until>now()) ORDER BY valid_from DESC LIMIT 1;
 labor:=_total-_parts-fees; tech:=round(labor*coalesce(r.technician_percent,50)/100);
 INSERT INTO public.order_financials(order_id,kind,total_cents,labor_cents,parts_estimated_cents,payment_fees_cents,rule_technician_percent,rule_company_percent,technician_share_cents,company_share_cents,status,created_by)
 VALUES(_order,'servico',_total,labor,_parts,fees,coalesce(r.technician_percent,50),coalesce(r.company_percent,50),tech,labor-tech,CASE WHEN paid=0 THEN 'previsto' WHEN paid>=_total THEN 'realizado' ELSE 'parcial' END,auth.uid())
 ON CONFLICT(order_id) DO UPDATE SET kind='servico',total_cents=_total,labor_cents=labor,parts_estimated_cents=_parts,payment_fees_cents=fees,rule_technician_percent=coalesce(r.technician_percent,50),rule_company_percent=coalesce(r.company_percent,50),rule_technician_fixed_cents=NULL,rule_company_fixed_cents=NULL,technician_share_cents=tech,company_share_cents=labor-tech,status=CASE WHEN paid=0 THEN 'previsto' WHEN paid>=_total THEN 'realizado' ELSE 'parcial' END;
 INSERT INTO public.service_order_events(order_id,event_type,description,actor_user_id,actor_name) SELECT _order,'apuracao_financeira','Composição confirmada pelo administrador: total '||_total||' centavos; peças '||_parts||' centavos; taxas '||fees||' centavos'||CASE WHEN prev_kind='visita' THEN ' (substitui a apuração de visita)' ELSE '' END||'. Justificativa: '||CASE WHEN initial_confirmation THEN 'Confirmação inicial dos valores do serviço' ELSE trim(_reason) END,auth.uid(),full_name FROM public.profiles WHERE id=auth.uid();
 IF initial_confirmation THEN
  UPDATE public.service_orders SET status='finalizado' WHERE id=_order AND status<>'finalizado';
 END IF;
END $function$;
GRANT EXECUTE ON FUNCTION public.confirm_service_composition(uuid, integer, integer, text, jsonb, jsonb, integer) TO authenticated;