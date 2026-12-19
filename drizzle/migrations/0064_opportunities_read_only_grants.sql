revoke all on public.opportunities, public.opportunity_events, public.client_activities from anon, authenticated;
grant select on public.opportunities, public.opportunity_events, public.client_activities to authenticated;
create index opportunities_project_idx on public.opportunities (tenant_id, project_id);