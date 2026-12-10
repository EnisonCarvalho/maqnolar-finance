CREATE OR REPLACE FUNCTION public.payment_details_fees(_details jsonb)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
 SELECT coalesce(sum(coalesce((x->>'fee_cents')::integer,0)),0)::integer FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_details)='array' THEN _details ELSE '[]'::jsonb END) x
$$;
DO $do$
DECLARE src text;
BEGIN
 SELECT pg_get_functiondef('public.confirm_service_composition(uuid,integer,integer,text,jsonb,jsonb,integer)'::regprocedure) INTO src;
 src := replace(src, $r$SELECT coalesce(sum((x->>'fee_cents')::integer),0) INTO fees FROM jsonb_array_elements(coalesce(pays,'[]'::jsonb)) x;$r$,
   $r$IF pays IS NOT NULL THEN fees := public.payment_details_fees(pays); ELSE SELECT public.payment_details_fees(payment_details) INTO fees FROM public.service_orders WHERE id=_order; fees := coalesce(fees,0); END IF;$r$);
 IF position('payment_details_fees' in src)=0 THEN RAISE EXCEPTION 'patch failed'; END IF;
 EXECUTE src;
END $do$;