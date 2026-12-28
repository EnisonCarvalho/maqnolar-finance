DO $$ DECLARE d text; old text; BEGIN
 SELECT pg_get_functiondef('public.confirm_visit_composition(uuid,text)'::regprocedure) INTO d;
 old:='SELECT * INTO r FROM public.split_rules WHERE kind=''visita'' AND valid_from<=now() AND (valid_until IS NULL OR valid_until>now()) ORDER BY valid_from DESC LIMIT 1;';
 IF position(old in d)=0 THEN RAISE EXCEPTION 'Consulta original da visita não encontrada'; END IF;
 d:=replace(d,old,'SELECT * INTO r FROM public.get_financial_rule(''visita'',(SELECT cidade FROM public.service_orders WHERE id=_order)); IF NOT initial_confirmation THEN SELECT rule_technician_fixed_cents,rule_company_fixed_cents INTO r.technician_fixed_cents,r.company_fixed_cents FROM public.order_financials WHERE order_id=_order AND kind=''visita''; IF NOT FOUND THEN RAISE EXCEPTION ''Composição de visita não encontrada.''; END IF; END IF;');
 d:=replace(d,'tech:=coalesce(r.technician_fixed_cents,2000); company:=coalesce(r.company_fixed_cents,1000); total:=tech+company;','tech:=r.technician_fixed_cents; company:=r.company_fixed_cents; total:=tech+company;');
 EXECUTE d;
 SELECT pg_get_functiondef('public.confirm_service_composition(uuid,integer,integer,text,jsonb,jsonb,integer)'::regprocedure) INTO d;
 old:='SELECT * INTO r FROM public.split_rules WHERE kind=''mao_obra'' AND valid_from<=now() AND (valid_until IS NULL OR valid_until>now()) ORDER BY valid_from DESC LIMIT 1;';
 IF position(old in d)=0 THEN RAISE EXCEPTION 'Consulta original de serviço não encontrada'; END IF;
 d:=replace(d,old,'SELECT * INTO r FROM public.get_financial_rule(''mao_obra''); IF NOT initial_confirmation AND prev_kind=''servico'' THEN SELECT rule_technician_percent,rule_company_percent INTO r.technician_percent,r.company_percent FROM public.order_financials WHERE order_id=_order; END IF;');
 d:=replace(replace(d,'coalesce(r.technician_percent,50)','r.technician_percent'),'coalesce(r.company_percent,50)','r.company_percent');
 EXECUTE d;
END $$;