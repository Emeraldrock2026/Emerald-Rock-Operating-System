revoke insert, update, delete, truncate, references, trigger on public.opportunity_proposals, public.opportunity_proposal_revisions from authenticated, anon;
revoke all on public.opportunity_proposals, public.opportunity_proposal_revisions from anon;

create or replace function public.proposal_problems(_c jsonb) returns text[] language plpgsql immutable set search_path = public as $$
declare out text[] := array[]::text[]; t jsonb := public.proposal_totals(_c); l jsonb; i integer := 0;
begin
  if coalesce(_c->>'scope', '') = '' then out := array_append(out, 'scope'::text); end if;
  if coalesce(_c->>'author_name', '') = '' then out := array_append(out, 'author'::text); end if;
  if jsonb_array_length(coalesce(_c->'lines', '[]'::jsonb)) = 0 then out := array_append(out, 'lines'::text); end if;
  for l in select e.value from jsonb_array_elements(coalesce(_c->'lines', '[]'::jsonb)) with ordinality as e(value, ord) order by e.ord loop
    if coalesce(l->>'description', '') = '' then out := array_append(out, 'line_description'::text); end if;
    if (t->'lines'->>i)::bigint <= 0 then out := array_append(out, 'line_amount'::text); end if;
    i := i + 1;
  end loop;
  return out;
end $$;