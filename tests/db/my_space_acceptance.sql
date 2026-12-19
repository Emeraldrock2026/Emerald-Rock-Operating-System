-- My space (HR): privacy, authorship, leave and document rules. Isolated fixtures only; the final
-- RESULT exception rolls everything back, so no real data changes. Expect fails={}.
-- Run through the privileged database query tool; sandbox psql cannot execute these helpers.
-- Each check: label | user (blank = privileged) | SQL | ok, n=<count>, rows=<affected> or err:<text>.
do $$
declare
 ids jsonb := '{"t":"00000000-0000-0000-0000-00000000af01","t2":"00000000-0000-0000-0000-00000000af02",
  "u":"10000000-0000-0000-0000-00000000af01","u2":"10000000-0000-0000-0000-00000000af02","w":"10000000-0000-0000-0000-00000000af03",
  "w2":"10000000-0000-0000-0000-00000000af04","r":"10000000-0000-0000-0000-00000000af05","x":"10000000-0000-0000-0000-00000000af06","o":"10000000-0000-0000-0000-00000000af07",
  "eo":"20000000-0000-0000-0000-00000000af01","eo2":"20000000-0000-0000-0000-00000000af02","ew":"20000000-0000-0000-0000-00000000af03",
  "ew2":"20000000-0000-0000-0000-00000000af04","er":"20000000-0000-0000-0000-00000000af05","ex":"20000000-0000-0000-0000-00000000af07",
  "d1":"50000000-0000-0000-0000-00000000af01","d2":"50000000-0000-0000-0000-00000000af02","c1":"50000000-0000-0000-0000-00000000af03",
  "f1":"60000000-0000-0000-0000-00000000af01","f2":"60000000-0000-0000-0000-00000000af02","f3":"60000000-0000-0000-0000-00000000af03","f4":"60000000-0000-0000-0000-00000000af04"}';
 pdf text := $j$'{"mimetype":"application/pdf","size":2048}'$j$;
 spec text[]; k text; q text; n bigint; passes int := 0; fails text[] := '{}';
 specs text[] := array[
 -- ===== set-up (privileged) =====
 ['setup tenants','',$q$insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{t}','HR SQL acceptance','HR SQL','HRS',true),('{t2}','HR SQL other','HR other','HRO',true)$q$,'ok'],
 ['setup members','',$q$insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values('{t}','{u}','owner@hrs.test','owner_admin','active',true),('{t}','{u2}','owner2@hrs.test','owner_admin','active',true),('{t}','{w}','emp@hrs.test','employee','active',false),('{t}','{w2}','emp2@hrs.test','employee','active',false),('{t}','{r}','rm@hrs.test','resource_manager','active',true),('{t}','{x}','unlinked@hrs.test','employee','active',false),('{t2}','{o}','owner@hro.test','owner_admin','active',true)$q$,'ok'],
 ['setup people','',$q$insert into employees(id,tenant_id,full_name,user_id) values('{eo}','{t}','HR Owner','{u}'),('{eo2}','{t}','HR Owner Two','{u2}'),('{ew}','{t}','HR Employee','{w}'),('{ew2}','{t}','HR Employee Two','{w2}'),('{er}','{t}','HR Manager','{r}'),('{ex}','{t2}','Other Owner','{o}')$q$,'ok'],
 ['setup 8h patterns','',$q$update working_patterns set mon_hours=8,tue_hours=8,wed_hours=8,thu_hours=8,fri_hours=8,sat_hours=0,sun_hours=0 where tenant_id in('{t}','{t2}')$q$,'rows=6'],
 ['setup late pattern for ew2','',$q$update working_patterns set effective_from='2027-03-01' where employee_id='{ew2}'$q$,'rows=1'],
 -- ===== existing People grants: managers cannot relink logins =====
 ['manager cannot unlink a login','r',$q$update employees set user_id=null where id='{ew}'$q$,'err:ADMIN_ONLY'],
 ['manager cannot relink a login','r',$q$update employees set user_id='{x}' where id='{ew2}'$q$,'err:ADMIN_ONLY'],
 ['manager cannot add a person already linked','r',$q$insert into employees(tenant_id,full_name,user_id) values('{t}','Sneaky','{x}')$q$,'err:ADMIN_ONLY'],
 ['employee cannot relink anyone','w',$q$update employees set user_id='{w}' where id='{eo}'$q$,'rows=0'],
 ['other business owner cannot relink','o',$q$update employees set user_id='{o}' where id='{ew}'$q$,'rows=0'],
 -- ===== 1. diary: author only =====
 ['employee writes own diary','w',$q$insert into diary_entries(id,tenant_id,employee_id,entry_date,body) values('{d1}','{t}','{ew}','2026-12-14','private'),('{d2}','{t}','{ew}','2026-12-15','second')$q$,'ok'],
 ['employee cannot write in another diary','w',$q$insert into diary_entries(tenant_id,employee_id,entry_date,body) values('{t}','{eo}','2026-12-14','x')$q$,'err:row-level security'],
 ['employee cannot write as another author','w',$q$insert into diary_entries(tenant_id,employee_id,author_id,entry_date,body) values('{t}','{ew}','{u}','2026-12-14','x')$q$,'err:row-level security'],
 ['author reads own diary','w',$q$select count(*) from diary_entries$q$,'n=2'],
 ['author edits own entry','w',$q$update diary_entries set body='edited' where id='{d1}'$q$,'rows=1'],
 ['owner cannot read diary','u',$q$select count(*) from diary_entries$q$,'n=0'],
 ['owner cannot edit diary','u',$q$update diary_entries set body='x' where id='{d1}'$q$,'rows=0'],
 ['owner cannot remove diary','u',$q$delete from diary_entries where id='{d1}'$q$,'rows=0'],
 ['manager cannot read diary','r',$q$select count(*) from diary_entries$q$,'n=0'],
 ['other employee cannot read diary','w2',$q$select count(*) from diary_entries$q$,'n=0'],
 ['other business cannot read diary','o',$q$select count(*) from diary_entries$q$,'n=0'],
 ['unlinked login cannot write a diary','x',$q$insert into diary_entries(tenant_id,employee_id,entry_date,body) values('{t}','{ew}','2026-12-14','x')$q$,'err:row-level security'],
 ['author removes own entry','w',$q$delete from diary_entries where id='{d2}'$q$,'rows=1'],
 -- ===== 2. check-ins: the person and Owner/Admin =====
 ['owner schedules a check-in','u',$q$insert into check_ins(id,tenant_id,employee_id,scheduled_for) values('{c1}','{t}','{ew}','2026-12-18')$q$,'ok'],
 ['person sees their check-in','w',$q$select count(*) from check_ins$q$,'n=1'],
 ['person records notes','w',$q$update check_ins set notes='went well',status='held',held_on='2026-12-18' where id='{c1}'$q$,'rows=1'],
 ['person adds a follow-up action','w',$q$insert into check_in_actions(tenant_id,employee_id,check_in_id,description) values('{t}','{ew}','{c1}','Book course')$q$,'ok'],
 ['owner sees the action','u',$q$select count(*) from check_in_actions where check_in_id='{c1}'$q$,'n=1'],
 ['action cannot point at another person','u',$q$insert into check_in_actions(tenant_id,employee_id,check_in_id,description) values('{t}','{ew2}','{c1}','x')$q$,'err:HR_MISMATCH'],
 ['person cannot schedule for someone else','w',$q$insert into check_ins(tenant_id,employee_id,scheduled_for) values('{t}','{ew2}','2026-12-18')$q$,'err:row-level security'],
 ['manager cannot read check-ins','r',$q$select count(*) from check_ins$q$,'n=0'],
 ['manager cannot read actions','r',$q$select count(*) from check_in_actions$q$,'n=0'],
 ['manager cannot add a check-in','r',$q$insert into check_ins(tenant_id,employee_id,scheduled_for) values('{t}','{ew}','2026-12-19')$q$,'err:row-level security'],
 ['manager cannot change a check-in','r',$q$update check_ins set notes='x' where id='{c1}'$q$,'rows=0'],
 ['other employee cannot read check-ins','w2',$q$select count(*) from check_ins$q$,'n=0'],
 ['other business cannot read check-ins','o',$q$select count(*) from check_ins$q$,'n=0'],
 ['other business cannot add a check-in','o',$q$insert into check_ins(tenant_id,employee_id,scheduled_for) values('{t}','{ew}','2026-12-19')$q$,'err:row-level security'],
 ['check-in cannot move to another person','u',$q$update check_ins set employee_id='{ew2}' where id='{c1}'$q$,'err:HR_IMMUTABLE'],
 ['check-ins cannot be deleted','u',$q$delete from check_ins where id='{c1}'$q$,'err:permission denied'],
 -- ===== 3. reviews: authors respected =====
 ['person starts review with reflection','w',$q$insert into performance_reviews(tenant_id,employee_id,review_year,review_quarter,employee_reflection) values('{t}','{ew}',2026,4,'my reflection')$q$,'ok'],
 ['reflection author stamped','',$q$select count(*) from performance_reviews where employee_id='{ew}' and reflection_by='{w}' and feedback_by is null$q$,'n=1'],
 ['person cannot write feedback','w',$q$update performance_reviews set manager_feedback='great' where employee_id='{ew}'$q$,'err:REVIEW_AUTHOR'],
 ['person cannot complete own review','w',$q$update performance_reviews set status='completed' where employee_id='{ew}'$q$,'err:REVIEW_AUTHOR'],
 ['owner cannot rewrite reflection','u',$q$update performance_reviews set employee_reflection='rewritten' where employee_id='{ew}'$q$,'err:REVIEW_AUTHOR'],
 ['owner writes feedback and goals and completes','u',$q$update performance_reviews set manager_feedback='good quarter',agreed_goals='goal 1',status='completed' where employee_id='{ew}'$q$,'rows=1'],
 ['feedback author stamped','',$q$select count(*) from performance_reviews where employee_id='{ew}' and feedback_by='{u}' and completed_at is not null and employee_reflection='my reflection'$q$,'n=1'],
 ['completed review locks the reflection','w',$q$update performance_reviews set employee_reflection='late change' where employee_id='{ew}'$q$,'err:REVIEW_COMPLETED'],
 ['one review per quarter','u',$q$insert into performance_reviews(tenant_id,employee_id,review_year,review_quarter) values('{t}','{ew}',2026,4)$q$,'err:duplicate key'],
 ['owner cannot give own feedback','u',$q$insert into performance_reviews(tenant_id,employee_id,review_year,review_quarter,manager_feedback) values('{t}','{eo}',2026,4,'I am great')$q$,'err:REVIEW_AUTHOR'],
 ['owner starts own review','u',$q$insert into performance_reviews(tenant_id,employee_id,review_year,review_quarter,employee_reflection) values('{t}','{eo}',2026,4,'owner reflection')$q$,'ok'],
 ['second owner gives feedback','u2',$q$update performance_reviews set manager_feedback='from second owner' where employee_id='{eo}'$q$,'rows=1'],
 ['manager cannot read reviews','r',$q$select count(*) from performance_reviews$q$,'n=0'],
 ['manager cannot start a review','r',$q$insert into performance_reviews(tenant_id,employee_id,review_year,review_quarter) values('{t}','{ew}',2027,1)$q$,'err:row-level security'],
 ['other employee cannot read reviews','w2',$q$select count(*) from performance_reviews$q$,'n=0'],
 ['other business cannot read reviews','o',$q$select count(*) from performance_reviews$q$,'n=0'],
 -- ===== 4. training =====
 ['person adds a course','w',$q$insert into training_records(tenant_id,employee_id,title,kind,target_on) values('{t}','{ew}','NEC4 course','course','2027-03-31')$q$,'ok'],
 ['owner marks it completed with expiry','u',$q$update training_records set status='completed',completed_on='2026-12-10',expires_on='2029-12-10' where employee_id='{ew}'$q$,'rows=1'],
 ['completed needs a completion date','w',$q$insert into training_records(tenant_id,employee_id,title,status) values('{t}','{ew}','No date','completed')$q$,'err:check constraint'],
 ['expiry cannot precede completion','w',$q$update training_records set expires_on='2026-01-01' where employee_id='{ew}'$q$,'err:check constraint'],
 ['manager cannot read training','r',$q$select count(*) from training_records$q$,'n=0'],
 ['manager cannot add training','r',$q$insert into training_records(tenant_id,employee_id,title) values('{t}','{ew}','x')$q$,'err:row-level security'],
 ['other employee cannot read training','w2',$q$select count(*) from training_records$q$,'n=0'],
 ['other business cannot read training','o',$q$select count(*) from training_records$q$,'n=0'],
 -- ===== 6. private contact details =====
 ['person saves own private details','w',$q$insert into employee_private_profiles(tenant_id,employee_id,personal_phone,emergency_name) values('{t}','{ew}','07000 000000','A Person')$q$,'ok'],
 ['owner can read them','u',$q$select count(*) from employee_private_profiles where employee_id='{ew}'$q$,'n=1'],
 ['owner cannot edit them','u',$q$update employee_private_profiles set personal_phone='x' where employee_id='{ew}'$q$,'rows=0'],
 ['owner cannot create them for someone','u',$q$insert into employee_private_profiles(tenant_id,employee_id) values('{t}','{ew2}')$q$,'err:row-level security'],
 ['manager cannot read them','r',$q$select count(*) from employee_private_profiles$q$,'n=0'],
 ['other employee cannot read them','w2',$q$select count(*) from employee_private_profiles$q$,'n=0'],
 ['other business cannot read them','o',$q$select count(*) from employee_private_profiles$q$,'n=0'],
 ['directory still shows no private details','r',$q$select count(*) from employees where tenant_id='{t}'$q$,'n=5'],
 -- ===== 5. annual leave =====
 ['no period means no leave','w',$q$select request_leave('{t}','2026-12-14','2026-12-15','')$q$,'err:LEAVE_OUTSIDE_PERIOD'],
 ['employee cannot set own entitlement','w',$q$insert into leave_periods(tenant_id,employee_id,starts_on,ends_on,entitlement_hours) values('{t}','{ew}','2026-01-01','2026-12-31',400)$q$,'err:row-level security'],
 ['manager cannot set entitlement','r',$q$insert into leave_periods(tenant_id,employee_id,starts_on,ends_on,entitlement_hours) values('{t}','{ew}','2026-01-01','2026-12-31',400)$q$,'err:row-level security'],
 ['owner sets a period of 40 h','u',$q$insert into leave_periods(tenant_id,employee_id,starts_on,ends_on,entitlement_hours) values('{t}','{ew}','2026-01-01','2026-12-31',40)$q$,'ok'],
 ['overlapping period refused','u',$q$insert into leave_periods(tenant_id,employee_id,starts_on,ends_on,entitlement_hours) values('{t}','{ew}','2026-12-01','2027-11-30',40)$q$,'err:LEAVE_PERIOD_OVERLAP'],
 ['two working days requested','w',$q$select request_leave('{t}','2026-12-14','2026-12-15','family')$q$,'ok'],
 ['counted as 16 h from the pattern','w',$q$select count(*) from leave_requests where starts_on='2026-12-14' and hours=16 and status='pending' and jsonb_array_length(day_hours)=2$q$,'n=1'],
 ['weekend only refused','w',$q$select request_leave('{t}','2026-12-19','2026-12-20','')$q$,'err:LEAVE_NO_WORKING_HOURS'],
 ['overlap refused','w',$q$select request_leave('{t}','2026-12-15','2026-12-16','')$q$,'err:LEAVE_OVERLAP'],
 ['outside the period refused','w',$q$select request_leave('{t}','2026-12-30','2027-01-04','')$q$,'err:LEAVE_OUTSIDE_PERIOD'],
 ['last day before first refused','w',$q$select request_leave('{t}','2026-12-22','2026-12-21','')$q$,'err:LEAVE_BAD_DATES'],
 ['overbooking refused (pending counts)','w',$q$select request_leave('{t}','2026-12-21','2026-12-24','')$q$,'err:LEAVE_OVERBOOKED'],
 ['exactly the remainder allowed','w',$q$select request_leave('{t}','2026-12-21','2026-12-23','')$q$,'ok'],
 ['employee cannot approve own leave','w',$q$select decide_leave('{t}',(select id from leave_requests where starts_on='2026-12-14'),true,'',1)$q$,'err:NOT_AUTHORISED'],
 ['employee cannot write leave directly','w',$q$update leave_requests set status='approved'$q$,'err:permission denied'],
 ['manager cannot read leave','r',$q$select (select count(*) from leave_requests)+(select count(*) from leave_periods)$q$,'n=0'],
 ['manager cannot decide leave','r',$q$select decide_leave('{t}','{c1}',true,'',1)$q$,'err:NOT_AUTHORISED'],
 ['other business owner cannot decide','o',$q$select decide_leave('{t}','{c1}',true,'',1)$q$,'err:NOT_AUTHORISED'],
 ['other employee cannot read leave','w2',$q$select count(*) from leave_requests$q$,'n=0'],
 ['stale approval refused','u',$q$select decide_leave('{t}',(select id from leave_requests where starts_on='2026-12-14'),true,'',99)$q$,'err:STALE_RECORD'],
 ['owner approves','u',$q$select decide_leave('{t}',(select id from leave_requests where starts_on='2026-12-14'),true,'',1)$q$,'ok'],
 ['approval recorded','',$q$select count(*) from leave_requests where starts_on='2026-12-14' and status='approved' and decided_by='{u}' and version=2$q$,'n=1'],
 ['decline needs a reason','u',$q$select decide_leave('{t}',(select id from leave_requests where starts_on='2026-12-21'),false,' ',1)$q$,'err:LEAVE_REASON_REQUIRED'],
 ['owner declines with a reason','u',$q$select decide_leave('{t}',(select id from leave_requests where starts_on='2026-12-21'),false,'Project deadline',1)$q$,'ok'],
 ['cannot decide twice','u',$q$select decide_leave('{t}',(select id from leave_requests where starts_on='2026-12-21'),true,'',2)$q$,'err:LEAVE_NOT_PENDING'],
 ['entitlement cannot drop below booked','u',$q$update leave_periods set entitlement_hours=8 where employee_id='{ew}'$q$,'err:LEAVE_PERIOD_IN_USE'],
 ['period cannot shrink past booked leave','u',$q$update leave_periods set ends_on='2026-12-14' where employee_id='{ew}'$q$,'err:LEAVE_PERIOD_IN_USE'],
 ['approved leave cannot be withdrawn by the person','w',$q$select withdraw_leave('{t}',(select id from leave_requests where starts_on='2026-12-14'),2)$q$,'err:LEAVE_NOT_PENDING'],
 ['declined hours are free again','w',$q$select request_leave('{t}','2026-12-22','2026-12-22','')$q$,'ok'],
 ['someone else cannot withdraw it','w2',$q$select withdraw_leave('{t}',(select id from leave_requests where starts_on='2026-12-22' and status='pending'),1)$q$,'err:NOT_AUTHORISED'],
 ['owner cannot withdraw it for them','u',$q$select withdraw_leave('{t}',(select id from leave_requests where starts_on='2026-12-22' and status='pending'),1)$q$,'err:NOT_AUTHORISED'],
 ['person withdraws pending leave','w',$q$select withdraw_leave('{t}',(select id from leave_requests where starts_on='2026-12-22' and status='pending'),1)$q$,'ok'],
 ['cancel needs a reason','u',$q$select cancel_leave('{t}',(select id from leave_requests where starts_on='2026-12-14'),'',2)$q$,'err:LEAVE_REASON_REQUIRED'],
 ['person cannot cancel booked leave','w',$q$select cancel_leave('{t}',(select id from leave_requests where starts_on='2026-12-14'),'x',2)$q$,'err:NOT_AUTHORISED'],
 ['owner cancels booked leave','u',$q$select cancel_leave('{t}',(select id from leave_requests where starts_on='2026-12-14'),'Plans changed',2)$q$,'ok'],
 ['statuses end as expected','',$q$select count(*) from leave_requests where employee_id='{ew}' and status in('cancelled','declined','withdrawn')$q$,'n=3'],
 ['owner sets own period','u',$q$insert into leave_periods(tenant_id,employee_id,starts_on,ends_on,entitlement_hours) values('{t}','{eo}','2026-01-01','2026-12-31',80)$q$,'ok'],
 ['owner requests own leave','u',$q$select request_leave('{t}','2026-12-28','2026-12-29','')$q$,'ok'],
 ['no self-approval','u',$q$select decide_leave('{t}',(select id from leave_requests where employee_id='{eo}'),true,'',1)$q$,'err:LEAVE_SELF_DECISION'],
 ['no self-decline either','u',$q$select decide_leave('{t}',(select id from leave_requests where employee_id='{eo}'),false,'no',1)$q$,'err:LEAVE_SELF_DECISION'],
 ['another owner approves','u2',$q$select decide_leave('{t}',(select id from leave_requests where employee_id='{eo}'),true,'',1)$q$,'ok'],
 ['owner period for ew2','u',$q$insert into leave_periods(tenant_id,employee_id,starts_on,ends_on,entitlement_hours) values('{t}','{ew2}','2027-01-01','2027-12-31',80)$q$,'ok'],
 ['dates without a working pattern refused','w2',$q$select request_leave('{t}','2027-02-01','2027-02-02','')$q$,'err:LEAVE_NO_PATTERN'],
 ['dates with a pattern accepted','w2',$q$select request_leave('{t}','2027-03-01','2027-03-02','')$q$,'ok'],
 ['unlinked login cannot request leave','x',$q$select request_leave('{t}','2026-12-14','2026-12-15','')$q$,'err:HR_NOT_LINKED'],
 ['other business owner cannot request in this one','o',$q$select request_leave('{t}','2026-12-14','2026-12-15','')$q$,'err:NOT_AUTHORISED'],
 -- ===== 7 and 8. payslips and contracts =====
 ['employee cannot upload','w',$q$insert into storage.objects(bucket_id,name,metadata) values('employee-documents','{t}/{ew}/payslip/{f1}.pdf',{pdf})$q$,'err:row-level security'],
 ['manager cannot upload','r',$q$insert into storage.objects(bucket_id,name,metadata) values('employee-documents','{t}/{ew}/payslip/{f1}.pdf',{pdf})$q$,'err:row-level security'],
 ['other business owner cannot upload here','o',$q$insert into storage.objects(bucket_id,name,metadata) values('employee-documents','{t}/{ew}/payslip/{f1}.pdf',{pdf})$q$,'err:row-level security'],
 ['owner cannot upload to a made-up folder','u',$q$insert into storage.objects(bucket_id,name,metadata) values('employee-documents','{t}/{ew}/other/{f1}.pdf',{pdf})$q$,'err:row-level security'],
 ['owner cannot upload a non-pdf name','u',$q$insert into storage.objects(bucket_id,name,metadata) values('employee-documents','{t}/{ew}/payslip/{f1}.exe',{pdf})$q$,'err:row-level security'],
 ['owner cannot upload for another business person','u',$q$insert into storage.objects(bucket_id,name,metadata) values('employee-documents','{t}/{ex}/payslip/{f1}.pdf',{pdf})$q$,'err:row-level security'],
 ['owner cannot upload into another business','u',$q$insert into storage.objects(bucket_id,name,metadata) values('employee-documents','{t2}/{ex}/payslip/{f1}.pdf',{pdf})$q$,'err:row-level security'],
 ['owner uploads a payslip','u',$q$insert into storage.objects(bucket_id,name,metadata) values('employee-documents','{t}/{ew}/payslip/{f1}.pdf',{pdf})$q$,'ok'],
 ['person cannot read an unregistered file','w',$q$select count(*) from storage.objects where bucket_id='employee-documents'$q$,'n=0'],
 ['register without upload refused','u',$q$select register_employee_document('{t}','{ew}','{f2}','contract','c.pdf',null,null,'2026-01-01','')$q$,'err:UPLOAD_MISSING'],
 ['manager cannot register','r',$q$select register_employee_document('{t}','{ew}','{f1}','payslip','p.pdf','2026-11-01','2026-11-30',null,'')$q$,'err:NOT_AUTHORISED'],
 ['employee cannot register','w',$q$select register_employee_document('{t}','{ew}','{f1}','payslip','p.pdf','2026-11-01','2026-11-30',null,'')$q$,'err:NOT_AUTHORISED'],
 ['payslip needs a pay period','u',$q$select register_employee_document('{t}','{ew}','{f1}','payslip','p.pdf',null,null,null,'')$q$,'err:DOCUMENT_INVALID'],
 ['owner registers the payslip','u',$q$select register_employee_document('{t}','{ew}','{f1}','payslip','november.pdf','2026-11-01','2026-11-30',null,'November')$q$,'ok'],
 ['cannot register twice','u',$q$select register_employee_document('{t}','{ew}','{f1}','payslip','november.pdf','2026-11-01','2026-11-30',null,'')$q$,'err:duplicate key'],
 ['cannot upload over a registered document','u',$q$insert into storage.objects(bucket_id,name,metadata) values('employee-documents','{t}/{ew}/payslip/{f1}.pdf',{pdf})$q$,'err:'],
 ['non-pdf content refused at registration','u',$q$insert into storage.objects(bucket_id,name,metadata) values('employee-documents','{t}/{ew}/contract/{f3}.pdf','{"mimetype":"text/plain","size":10}')$q$,'ok'],
 ['non-pdf content refused at registration (2)','u',$q$select register_employee_document('{t}','{ew}','{f3}','contract','c.pdf',null,null,'2026-01-01','')$q$,'err:DOCUMENT_NOT_PDF'],
 ['owner uploads and registers a contract','u',$q$insert into storage.objects(bucket_id,name,metadata) values('employee-documents','{t}/{ew}/contract/{f4}.pdf',{pdf})$q$,'ok'],
 ['owner uploads and registers a contract (2)','u',$q$select register_employee_document('{t}','{ew}','{f4}','contract','contract.pdf',null,null,'2026-01-05','Contract')$q$,'ok'],
 ['person sees own document records','w',$q$select count(*) from employee_documents$q$,'n=2'],
 ['person reads exactly the registered files','w',$q$select count(*) from storage.objects where bucket_id='employee-documents'$q$,'n=2'],
 ['owner reads the files','u',$q$select count(*) from storage.objects where bucket_id='employee-documents' and name like '{t}/%'$q$,'n=3'],
 ['second owner reads the files','u2',$q$select count(*) from employee_documents$q$,'n=2'],
 ['manager sees no document records','r',$q$select count(*) from employee_documents$q$,'n=0'],
 ['manager reads no files','r',$q$select count(*) from storage.objects where bucket_id='employee-documents'$q$,'n=0'],
 ['other employee sees no document records','w2',$q$select count(*) from employee_documents$q$,'n=0'],
 ['other employee reads no files','w2',$q$select count(*) from storage.objects where bucket_id='employee-documents'$q$,'n=0'],
 ['other business sees no records or files','o',$q$select (select count(*) from employee_documents)+(select count(*) from storage.objects where bucket_id='employee-documents')$q$,'n=0'],
 ['person cannot add a record directly','w',$q$insert into employee_documents(id,tenant_id,employee_id,kind,effective_on,storage_path,file_name,size_bytes) values('{f2}','{t}','{ew}','contract','2026-01-01','x','x.pdf',1)$q$,'err:permission denied'],
 ['owner cannot change a record directly','u',$q$update employee_documents set employee_id='{ew2}'$q$,'err:permission denied'],
 ['person cannot overwrite a file','w',$q$update storage.objects set metadata='{}' where bucket_id='employee-documents'$q$,'rows=0'],
 ['owner cannot overwrite a file','u',$q$update storage.objects set metadata='{}' where bucket_id='employee-documents'$q$,'rows=0'],
 ['person cannot withdraw a document','w',$q$select void_employee_document('{t}','{f1}','wrong')$q$,'err:NOT_AUTHORISED'],
 ['withdrawal needs a reason','u',$q$select void_employee_document('{t}','{f1}','')$q$,'err:LEAVE_REASON_REQUIRED'],
 ['owner withdraws the payslip','u',$q$select void_employee_document('{t}','{f1}','Sent to the wrong person')$q$,'ok'],
 ['withdrawn record hidden from the person','w',$q$select count(*) from employee_documents$q$,'n=1'],
 ['withdrawn file unreadable by the person','w',$q$select count(*) from storage.objects where bucket_id='employee-documents'$q$,'n=1'],
 ['owner still sees the withdrawn record','u',$q$select count(*) from employee_documents where voided_at is not null$q$,'n=1'],
 -- ===== signed-out, suspended, inactive, relinked =====
 ['suspend w','',$q$update tenant_memberships set status='suspended' where tenant_id='{t}' and user_id='{w}'$q$,'rows=1'],
 ['suspended member reads nothing','w',$q$select (select count(*) from diary_entries)+(select count(*) from check_ins)+(select count(*) from performance_reviews)+(select count(*) from training_records)+(select count(*) from leave_requests)+(select count(*) from employee_private_profiles)+(select count(*) from employee_documents)+(select count(*) from storage.objects where bucket_id='employee-documents')$q$,'n=0'],
 ['suspended member cannot request leave','w',$q$select request_leave('{t}','2026-12-16','2026-12-16','')$q$,'err:NOT_AUTHORISED'],
 ['deactivate ew2','',$q$update employees set active=false where id='{ew2}'$q$,'rows=1'],
 ['inactive person reads nothing','w2',$q$select (select count(*) from leave_periods)+(select count(*) from leave_requests)$q$,'n=0'],
 ['inactive person cannot request leave','w2',$q$select request_leave('{t}','2027-03-03','2027-03-03','')$q$,'err:HR_NOT_LINKED'],
 ['signed-out visitors have no access','anon',$q$select count(*) from check_ins$q$,'err:permission denied'],
 ['relink ew to another login','',$q$update employees set user_id='{x}' where id='{ew}'$q$,'rows=1'],
 ['a relinked login never sees the earlier diary','x',$q$select count(*) from diary_entries$q$,'n=0'],
 ['the earlier diary entry still exists','',$q$select count(*) from diary_entries where id='{d1}' and author_id='{w}'$q$,'n=1'],
 ['no HR content reached the shared audit log','',$q$select count(*) from audit_log where tenant_id='{t}' and record_table in('diary_entries','check_ins','check_in_actions','performance_reviews','training_records','leave_periods','leave_requests','employee_private_profiles','employee_documents')$q$,'n=0']
 ];
begin
 foreach spec slice 1 in array specs loop
  q := replace(spec[3], '{pdf}', pdf);
  for k in select jsonb_object_keys(ids) loop q := replace(q, '{' || k || '}', ids->>k); end loop;
  begin
   execute 'reset role';
   if spec[2] = '' then perform set_config('request.jwt.claims','',true);
   elsif spec[2] = 'anon' then
    perform set_config('request.jwt.claims','{"role":"anon"}',true);
    execute 'set local role anon';
   else
    perform set_config('request.jwt.claims',json_build_object('sub',ids->>spec[2],'role','authenticated')::text,true);
    execute 'set local role authenticated';
   end if;
   if spec[4] like 'n=%' then
    execute q into n;
    if n = substr(spec[4],3)::bigint then passes := passes + 1; else fails := fails || (spec[1] || ' (got ' || n || ')'); end if;
   else
    execute q; get diagnostics n = row_count;
    if spec[4] = 'ok' then passes := passes + 1;
    elsif spec[4] like 'rows=%' then
     if n = substr(spec[4],6)::bigint then passes := passes + 1; else fails := fails || (spec[1] || ' (rows ' || n || ')'); end if;
    else fails := fails || (spec[1] || ' (was allowed)');
    end if;
   end if;
  exception when others then
   if spec[4] like 'err:%' and sqlerrm ilike '%' || substr(spec[4],5) || '%' then passes := passes + 1;
   else fails := fails || (spec[1] || ': ' || left(sqlerrm, 120)); end if;
  end;
 end loop;
 execute 'reset role';
 perform set_config('request.jwt.claims','',true);
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
