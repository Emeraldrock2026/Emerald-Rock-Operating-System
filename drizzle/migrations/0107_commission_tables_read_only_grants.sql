-- The commission tables are changed only through checked functions. Row-level security already refused direct writes; this also removes the write privileges
-- so a direct write is refused outright rather than silently touching no rows.
revoke insert, update, delete, truncate on public.commission_settings, public.commission_settings_history, public.commission_terms, public.workflow_guidance, public.commissions, public.commission_events,
  public.commission_checks, public.commission_launch_packs, public.commission_launch_acks, public.programme_reviews, public.commission_closeouts, public.commission_actions from authenticated, anon;
revoke select on public.commission_settings, public.commission_settings_history, public.commission_terms, public.workflow_guidance, public.commissions, public.commission_events,
  public.commission_checks, public.commission_launch_packs, public.commission_launch_acks, public.programme_reviews, public.commission_closeouts, public.commission_actions from anon;