ALTER TABLE public.split_rules ADD COLUMN region text NOT NULL DEFAULT 'geral', ADD COLUMN total_cents integer;
UPDATE public.split_rules SET total_cents=technician_fixed_cents+company_fixed_cents WHERE kind='visita';
ALTER TABLE public.split_rules ADD CONSTRAINT split_region_valid CHECK (region IN ('geral','fortaleza','demais')), ADD CONSTRAINT split_values_valid CHECK ((kind='visita' AND total_cents>=0 AND technician_fixed_cents>=0 AND company_fixed_cents>=0 AND total_cents=technician_fixed_cents+company_fixed_cents) OR (kind='mao_obra' AND technician_percent>=0 AND company_percent>=0 AND technician_percent+company_percent=100));
CREATE FUNCTION public.get_financial_rule(_kind text,_city text DEFAULT NULL) RETURNS public.split_rules LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.split_rules; region_key text;
BEGIN
 IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'tecnico')) THEN RAISE EXCEPTION 'Acesso não autorizado.'; END IF;
 IF _kind NOT IN ('visita','mao_obra') THEN RAISE EXCEPTION 'Modalidade inválida.'; END IF;
 IF _kind='visita' AND length(trim(coalesce(_city,'')))=0 THEN RAISE EXCEPTION 'Informe a cidade do atendimento para calcular a visita.'; END IF;
 region_key:=CASE WHEN _kind='mao_obra' THEN 'geral' WHEN lower(trim(_city))='fortaleza' THEN 'fortaleza' ELSE 'demais' END;
 SELECT * INTO r FROM public.split_rules WHERE kind=_kind AND region=region_key AND valid_from<=now() AND (valid_until IS NULL OR valid_until>now()) ORDER BY valid_from DESC,created_at DESC,id DESC LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Regra financeira vigente não configurada.'; END IF;
 RETURN r;
END $$;
CREATE FUNCTION public.save_financial_rule(_kind text,_region text,_total integer DEFAULT NULL,_technician integer DEFAULT NULL,_company integer DEFAULT NULL,_technician_percent numeric DEFAULT NULL,_company_percent numeric DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Somente administradores alteram regras financeiras.'; END IF;
 IF _kind='visita' THEN
  IF _region NOT IN ('fortaleza','demais') OR _total IS NULL OR _technician IS NULL OR _company IS NULL OR _total<0 OR _technician<0 OR _company<0 OR _total<>_technician+_company THEN RAISE EXCEPTION 'As parcelas da visita devem somar o valor total.'; END IF;
 ELSIF _kind='mao_obra' THEN
  IF _region<>'geral' OR _technician_percent IS NULL OR _company_percent IS NULL OR _technician_percent<0 OR _company_percent<0 OR _technician_percent+_company_percent<>100 THEN RAISE EXCEPTION 'As porcentagens devem totalizar cem por cento.'; END IF;
 ELSE RAISE EXCEPTION 'Modalidade inválida.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('financial-rule:'||_kind||':'||_region));
 UPDATE public.split_rules SET valid_until=now() WHERE kind=_kind AND region=_region AND valid_until IS NULL;
 INSERT INTO public.split_rules(kind,region,total_cents,technician_fixed_cents,company_fixed_cents,technician_percent,company_percent,valid_from) VALUES(_kind,_region,CASE WHEN _kind='visita' THEN _total END,CASE WHEN _kind='visita' THEN _technician END,CASE WHEN _kind='visita' THEN _company END,CASE WHEN _kind='mao_obra' THEN _technician_percent END,CASE WHEN _kind='mao_obra' THEN _company_percent END,now());
END $$;
REVOKE ALL ON FUNCTION public.get_financial_rule(text,text), public.save_financial_rule(text,text,integer,integer,integer,numeric,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_financial_rule(text,text), public.save_financial_rule(text,text,integer,integer,integer,numeric,numeric) TO authenticated;
REVOKE INSERT,UPDATE,DELETE ON public.split_rules FROM authenticated;