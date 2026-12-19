create or replace function public.proposal_problems(_c jsonb)
 returns text[] language plpgsql immutable set search_path to 'public'
as $function$
declare out text[] := array[]::text[]; t jsonb := public.proposal_totals(_c); l jsonb; i integer := 0; td jsonb := _c->'tender'; s jsonb; v_printed jsonb;
begin
  if td is null and coalesce(_c->>'scope', '') = '' then out := array_append(out, 'scope'::text); end if;
  if coalesce(_c->>'author_name', '') = '' then out := array_append(out, 'author'::text); end if;
  if jsonb_array_length(coalesce(_c->'lines', '[]'::jsonb)) = 0 then out := array_append(out, 'lines'::text); end if;
  for l in select e.value from jsonb_array_elements(coalesce(_c->'lines', '[]'::jsonb)) with ordinality as e(value, ord) order by e.ord loop
    if coalesce(l->>'description', '') = '' then out := array_append(out, 'line_description'::text); end if;
    if (t->'lines'->>i)::bigint <= 0 then out := array_append(out, 'line_amount'::text); end if;
    i := i + 1;
  end loop;
  if td is not null then
    if coalesce(_c->'lines', '[]'::jsonb) <> public.proposal_tender_lines(td) then out := array_append(out, 'stage_lines'::text); end if;
    for s in select e.value from jsonb_array_elements(td->'stages') with ordinality as e(value, ord) order by e.ord loop
      if (s->>'included')::boolean then
        if s->>'title' = '' then out := array_append(out, 'stage_title'::text); end if;
        if (s->>'qty')::bigint <= 0 or (s->>'rate')::bigint <= 0 then out := array_append(out, 'stage_price'::text); end if;
      elsif (s->>'qty')::bigint > 0 or (s->>'rate')::bigint > 0 then out := array_append(out, 'stage_stale'::text);
      end if;
    end loop;
    if td->>'commencement' = '' or td->>'completion' = '' then out := array_append(out, 'dates'::text);
    elsif (td->>'completion')::date < (td->>'commencement')::date then out := array_append(out, 'dates_order'::text); end if;
    if td->>'return_date' = '' or td->>'return_time' = '' then out := array_append(out, 'tender_return'::text); end if;
    if td->>'project_summary' = '' then out := array_append(out, 'project_summary'::text); end if;
    if td->>'payment_terms' = '' then out := array_append(out, 'payment_terms'::text); end if;
    -- Only what a template document prints is searched: its text, the included stages and list items, and the general fields it shows.
    v_printed := jsonb_build_array(
      td - 'stages' - 'extras' - 'client_info' - 'exclusions',
      (select coalesce(jsonb_agg(e.value), '[]'::jsonb) from jsonb_array_elements(td->'stages') e where (e.value->>'included')::boolean),
      (select coalesce(jsonb_agg(e.value), '[]'::jsonb) from jsonb_array_elements((td->'extras') || (td->'client_info') || (td->'exclusions')) e where (e.value->>'included')::boolean),
      _c->'title', _c->'attention', _c->'client_address', _c->'author_name', _c->'author_role',
      case when _c->>'vat' = 'none' then _c->'vat_note' end);
    if v_printed::text ~* '\[\s*(time|date)\s*\]' then out := array_append(out, 'placeholder'::text); end if;
  end if;
  return out;
end $function$;