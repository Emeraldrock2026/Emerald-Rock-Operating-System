// The synthetic XER text used by the source package's regression tests.
export const xer = [
  "ERMHDR\ttest", "%T\tPROJECT", "%F\tproj_id\tproj_short_name\tlast_recalc_date", "%R\t1\tDemo\t2026-12-26 17:00",
  "%T\tTASK", "%F\ttask_id\tproj_id\ttask_code\ttask_name\ttask_type\tstatus_code\ttarget_drtn_hr_cnt\ttotal_float_hr_cnt\tclndr_id\twbs_id\tcstr_type\tact_start_date\tact_end_date\tearly_start_date\tearly_end_date",
  "%R\t1\t1\tA100\tTask 1\tTT_Task\tTK_NotStart\t40\t-8\t10\t20\t\t\t\t2026-12-28 08:00\t2027-01-01 17:00",
  "%R\t2\t1\tA110\tTask 2\tTT_FinMile\tTK_NotStart\t0\t0\t10\t20\t\t\t\t2027-01-01 17:00\t2027-01-01 17:00",
  "%T\tTASKPRED", "%F\tpred_task_id\ttask_id\tpred_type\tlag_hr_cnt", "%R\t1\t2\tPR_FS\t0", "%E",
].join("\n");
export const multiXer = xer.replace("%T\tTASK\n", "%R\t2\tOther\t2026-12-26 17:00\n%T\tTASK\n");

