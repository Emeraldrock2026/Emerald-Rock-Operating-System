-- My space: remove table privileges the app never needs, so denial does not rest on row rules alone.
revoke all on public.diary_entries, public.check_ins, public.check_in_actions, public.performance_reviews, public.training_records,
  public.employee_private_profiles, public.leave_periods, public.leave_requests, public.employee_documents from anon, public;
revoke truncate, references, trigger on public.diary_entries, public.check_ins, public.check_in_actions, public.performance_reviews, public.training_records,
  public.employee_private_profiles, public.leave_periods, public.leave_requests, public.employee_documents from authenticated;
revoke delete on public.check_ins, public.check_in_actions, public.performance_reviews, public.training_records,
  public.employee_private_profiles, public.leave_periods from authenticated;
revoke insert, update, delete on public.leave_requests, public.employee_documents from authenticated;