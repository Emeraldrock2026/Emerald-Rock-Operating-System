-- Removes Plan's storage. Run only on the owner's instruction: it deletes every saved programme, template and appendix record.
-- Final proposal PDFs already made are not touched (their pages include the appendix).
drop function if exists public.plan_record_appendix_issue(uuid, uuid, uuid, text), public.plan_remove_appendix(uuid, uuid), public.plan_attach_appendix(uuid, uuid, integer, text, text, integer, integer, text),
  public.plan_link(uuid, uuid, integer, uuid, uuid), public.plan_archive(uuid, uuid, integer, boolean), public.plan_rename(uuid, uuid, integer, text), public.plan_save(uuid, uuid, integer, text, text, jsonb),
  public.plan_create(uuid, uuid, text, text, text, uuid, uuid, jsonb), public.plan_locked(uuid, uuid, integer), public.plan_check_links(uuid, text, uuid, uuid), public.plan_note(uuid, text, text, text, uuid, jsonb);
drop table if exists public.plan_appendix_issues, public.plan_proposal_appendices, public.plan_programmes;
drop function if exists public.plan_appendix_issue_locked(), public.plan_content_ok(jsonb), public.plan_can_write(uuid, uuid, uuid, uuid), public.plan_can_read(uuid, text, uuid, uuid, uuid), public.plan_access(uuid);
