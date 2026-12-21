-- Performance & development (migration 0099): who may read and write conversations, actions, reviews and development plans; sharing with the current line manager only; retries and stale saves.
-- Isolated fixtures only, every change names exact fixture ids; no files or storage. The final RESULT exception rolls everything back. Expect fails={}.
-- Run through the privileged database query tool; sandbox psql cannot execute these helpers.
-- Each check: label | user (blank = privileged) | SQL | ok, n=<count>, rows=<affected> or err:<text>. {rv:<person>:<year>:<quarter>} becomes that review's id.
-- People: u owner, w employee managed by m, w2 employee with no manager, r resource manager, m and m2 employee-role line managers, ei inactive report of m, o owner of another business.
do $$
declare
 ids jsonb := '{"t":"00000000-0000-0000-0000-00000000c601","t2":"00000000-0000-0000-0000-00000000c602",
  "u":"10000000-0000-0000-0000-00000000c601","w":"10000000-0000-0000-0000-00000000c603","w2":"10000000-0000-0000-0000-00000000c604",
  "r":"10000000-0000-0000-0000-00000000c605","m":"10000000-0000-0000-0000-00000000c606","m2":"10000000-0000-0000-0000-00000000c608","o":"10000000-0000-0000-0000-00000000c607",
  "eo":"20000000-0000-0000-0000-00000000c601","ew":"20000000-0000-0000-0000-00000000c603","ew2":"20000000-0000-0000-0000-00000000c604",
  "er":"20000000-0000-0000-0000-00000000c605","em":"20000000-0000-0000-0000-00000000c606","em2":"20000000-0000-0000-0000-00000000c608","ei":"20000000-0000-0000-0000-00000000c60a","ex":"20000000-0000-0000-0000-00000000c607",
  "h1":"50000000-0000-0000-0000-00000000c601","c1":"50000000-0000-0000-0000-00000000c611","c2":"50000000-0000-0000-0000-00000000c612","c3":"50000000-0000-0000-0000-00000000c613","c4":"50000000-0000-0000-0000-00000000c614","c5":"50000000-0000-0000-0000-00000000c615","c6":"50000000-0000-0000-0000-00000000c616","c7":"50000000-0000-0000-0000-00000000c617","c9":"50000000-0000-0000-0000-00000000c619",
  "ha1":"60000000-0000-0000-0000-00000000c601","a1":"60000000-0000-0000-0000-00000000c611","a2":"60000000-0000-0000-0000-00000000c612","a3":"60000000-0000-0000-0000-00000000c613",
  "g1":"70000000-0000-0000-0000-00000000c601","g2":"70000000-0000-0000-0000-00000000c602","g3":"70000000-0000-0000-0000-00000000c603",
  "tr1":"80000000-0000-0000-0000-00000000c601","tr2":"80000000-0000-0000-0000-00000000c602","tr3":"80000000-0000-0000-0000-00000000c603"}';
 spec text[]; k text; q text; n bigint; passes int := 0; fails text[] := '{}'; sr record;
 specs text[] := array[
 ['setup tenants','',$q$insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{t}','Perf SQL acceptance','Perf SQL','PFQ',true),('{t2}','Perf SQL other','Perf other','PFO',true)$q$,'ok'],
 ['setup members','',$q$insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values('{t}','{u}','owner@pfq.test','owner_admin','active',true),('{t}','{w}','emp@pfq.test','employee','active',false),('{t}','{w2}','emp2@pfq.test','employee','active',false),('{t}','{r}','rm@pfq.test','resource_manager','active',false),('{t}','{m}','lm@pfq.test','employee','active',false),('{t}','{m2}','lm2@pfq.test','employee','active',false),('{t2}','{o}','owner@pfo.test','owner_admin','active',true)$q$,'ok'],
 ['setup people','',$q$insert into employees(id,tenant_id,full_name,user_id) values('{eo}','{t}','Perf Owner','{u}'),('{ew}','{t}','Perf Employee','{w}'),('{ew2}','{t}','Perf Employee Two','{w2}'),('{er}','{t}','Perf Planner','{r}'),('{em}','{t}','Perf Manager','{m}'),('{em2}','{t}','Perf Manager Two','{m2}'),('{ei}','{t}','Perf Leaver',null),('{ex}','{t2}','Other Owner','{o}')$q$,'ok'],
 ['setup line managers','',$q$insert into line_managers(tenant_id,employee_id,manager_employee_id,approve_leave,approve_timesheets) values('{t}','{ew}','{em}',false,false),('{t}','{ei}','{em}',false,false)$q$,'ok'],
 ['the leaver is inactive','',$q$update employees set active=false where id='{ei}' and tenant_id='{t}'$q$,'ok'],
 ['setup an earlier check-in, as recorded before this change','',$q$insert into check_ins(id,tenant_id,employee_id,scheduled_for,status,held_on,notes) values('{h1}','{t}','{ew}','2026-03-02','held','2026-03-02','Historic note')$q$,'ok'],
 ['setup its earlier action','',$q$insert into check_in_actions(id,tenant_id,employee_id,check_in_id,description,owner) values('{ha1}','{t}','{ew}','{h1}','Historic action','employee')$q$,'ok'],
 ['setup an earlier review','',$q$insert into performance_reviews(tenant_id,employee_id,review_year,review_quarter,employee_reflection) values('{t}','{ew}',2020,1,'Historic reflection')$q$,'ok'],
 ['setup training records','',$q$insert into training_records(id,tenant_id,employee_id,kind,title,status) values('{tr1}','{t}','{ew}','course','Perf course','planned'),('{tr2}','{t}','{ew}','goal','Perf private goal','planned'),('{tr3}','{t}','{ew2}','course','Perf other course','planned')$q$,'ok'],

 ['employee schedules a regular check-in','w',$q$select save_meeting('{t}','{ew}','{c1}','check_in','{d7}','scheduled',null,'',0)$q$,'ok'],
 ['a retry of the same new conversation changes nothing','w',$q$select save_meeting('{t}','{ew}','{c1}','check_in','{d7}','scheduled',null,'',0)$q$,'ok'],
 ['it exists once and is shared with the current line manager','',$q$select count(*) from check_ins where id='{c1}' and tenant_id='{t}' and shared_manager_id='{em}' and meeting_type='check_in'$q$,'n=1'],
 ['an unknown kind of conversation is refused','w',$q$select save_meeting('{t}','{ew}','{c7}','appraisal','{d7}','scheduled',null,'',0)$q$,'err:PERF_INVALID'],
 ['held on a future date is refused','w',$q$select save_meeting('{t}','{ew}','{c7}','check_in','{d7}','held','{d7}','',0)$q$,'err:PERF_BAD_DATES'],
 ['long notes are refused','w',$q$select save_meeting('{t}','{ew}','{c7}','check_in','{d7}','scheduled',null,repeat('x',2001),0)$q$,'err:PERF_NOTES_LONG'],
 ['a direct insert cannot share itself with a manager','w',$q$insert into check_ins(id,tenant_id,employee_id,scheduled_for,shared_manager_id) values('{c9}','{t}','{ew}','{d7}','{em}')$q$,'rows=1'],
 ['it stayed unshared','',$q$select count(*) from check_ins where id='{c9}' and tenant_id='{t}' and shared_manager_id is null$q$,'n=1'],
 ['an Owner/Admin cannot open an earlier check-in to a manager','u',$q$update check_ins set shared_manager_id='{em}' where id='{h1}' and tenant_id='{t}'$q$,'rows=1'],
 ['the earlier check-in stayed unshared, note intact','',$q$select count(*) from check_ins where id='{h1}' and tenant_id='{t}' and shared_manager_id is null and notes='Historic note' and meeting_type='check_in'$q$,'n=1'],

 ['employee sees their earlier and new conversations','w',$q$select jsonb_array_length(performance_person('{t}','{ew}')->'meetings')$q$,'n=3'],
 ['Owner/Admin sees them too','u',$q$select jsonb_array_length(performance_person('{t}','{ew}')->'meetings')$q$,'n=3'],
 ['line manager sees only the conversation shared with them','m',$q$select jsonb_array_length(performance_person('{t}','{ew}')->'meetings')$q$,'n=1'],
 ['line manager sees no earlier actions','m',$q$select jsonb_array_length(performance_person('{t}','{ew}')->'actions')$q$,'n=0'],
 ['line manager sees no earlier review','m',$q$select jsonb_array_length(performance_person('{t}','{ew}')->'reviews')$q$,'n=0'],
 ['line manager cannot change an earlier check-in','m',$q$select save_meeting('{t}','{ew}','{h1}','check_in','2026-03-02','held','2026-03-02','x',1)$q$,'err:NOT_AUTHORISED'],
 ['line manager cannot add to an earlier check-in','m',$q$select save_meeting_action('{t}','{h1}','{a3}','x','manager',null,false,0)$q$,'err:NOT_AUTHORISED'],
 ['resource manager cannot read','r',$q$select performance_person('{t}','{ew}')$q$,'err:NOT_AUTHORISED'],
 ['colleague cannot read','w2',$q$select performance_person('{t}','{ew}')$q$,'err:NOT_AUTHORISED'],
 ['other business cannot read','o',$q$select performance_person('{t}','{ew}')$q$,'err:NOT_AUTHORISED'],
 ['signed-out callers cannot read','anon',$q$select performance_person('{t}','{ew}')$q$,'err:permission denied'],
 ['line manager cannot read someone who is not their report','m',$q$select performance_person('{t}','{ew2}')$q$,'err:NOT_AUTHORISED'],
 ['line manager cannot read an inactive report','m',$q$select performance_person('{t}','{ei}')$q$,'err:NOT_AUTHORISED'],
 ['Owner/Admin cannot read another business person','u',$q$select performance_person('{t}','{ex}')$q$,'err:NOT_AUTHORISED'],
 ['resource manager cannot record a conversation','r',$q$select save_meeting('{t}','{ew}','{c7}','check_in','{d7}','scheduled',null,'',0)$q$,'err:NOT_AUTHORISED'],
 ['colleague cannot record a conversation','w2',$q$select save_meeting('{t}','{ew}','{c7}','check_in','{d7}','scheduled',null,'',0)$q$,'err:NOT_AUTHORISED'],
 ['other business cannot record a conversation','o',$q$select save_meeting('{t}','{ew}','{c7}','check_in','{d7}','scheduled',null,'',0)$q$,'err:NOT_AUTHORISED'],
 ['line manager cannot record for a non-report','m',$q$select save_meeting('{t}','{ew2}','{c7}','check_in','{d7}','scheduled',null,'',0)$q$,'err:NOT_AUTHORISED'],
 ['signed-out callers cannot record','anon',$q$select save_meeting('{t}','{ew}','{c7}','check_in','{d7}','scheduled',null,'',0)$q$,'err:permission denied'],

 ['line manager holds the check-in with short notes','m',$q$select save_meeting('{t}','{ew}','{c1}','check_in','{d0}','held','{d0}','Good week',1)$q$,'ok'],
 ['a stale save is refused','w',$q$select save_meeting('{t}','{ew}','{c1}','check_in','{d0}','held','{d0}','Overwrite',1)$q$,'err:STALE_RECORD'],
 ['line manager adds an action they own','m',$q$select save_meeting_action('{t}','{c1}','{a1}','Take the client call off their plate','manager','{d7}',false,0)$q$,'ok'],
 ['employee adds their own action','w',$q$select save_meeting_action('{t}','{c1}','{a2}','Send the programme','employee','{d7}',false,0)$q$,'ok'],
 ['a retry of the same new action changes nothing','w',$q$select save_meeting_action('{t}','{c1}','{a2}','Send the programme','employee','{d7}',false,0)$q$,'ok'],
 ['two actions, one per owner','',$q$select count(distinct owner) * 10 + count(*) from check_in_actions where check_in_id='{c1}' and tenant_id='{t}'$q$,'n=22'],
 ['employee marks theirs done','w',$q$select save_meeting_action('{t}','{c1}','{a2}','Send the programme','employee','{d7}',true,1)$q$,'ok'],
 ['it is dated done','',$q$select count(*) from check_in_actions where id='{a2}' and tenant_id='{t}' and done and done_on is not null$q$,'n=1'],
 ['line manager reopens it','m',$q$select save_meeting_action('{t}','{c1}','{a2}','Send the programme','employee','{d7}',false,2)$q$,'ok'],
 ['it is open again','',$q$select count(*) from check_in_actions where id='{a2}' and tenant_id='{t}' and not done and done_on is null$q$,'n=1'],
 ['an action needs words','w',$q$select save_meeting_action('{t}','{c1}','{a3}','  ','employee',null,false,0)$q$,'err:PERF_INVALID'],
 ['an action needs a known owner','w',$q$select save_meeting_action('{t}','{c1}','{a3}','x','hr',null,false,0)$q$,'err:PERF_INVALID'],
 ['an action cannot be pulled from another conversation','w',$q$select save_meeting_action('{t}','{c1}','{ha1}','x','employee',null,false,1)$q$,'err:NOT_AUTHORISED'],
 ['colleague cannot add an action','w2',$q$select save_meeting_action('{t}','{c1}','{a3}','x','employee',null,false,0)$q$,'err:NOT_AUTHORISED'],
 ['resource manager cannot add an action','r',$q$select save_meeting_action('{t}','{c1}','{a3}','x','employee',null,false,0)$q$,'err:NOT_AUTHORISED'],
 ['other business cannot add an action','o',$q$select save_meeting_action('{t2}','{c1}','{a3}','x','employee',null,false,0)$q$,'err:NOT_AUTHORISED'],
 ['line manager schedules a development conversation','m',$q$select save_meeting('{t}','{ew}','{c2}','development','{d14}','scheduled',null,'',0)$q$,'ok'],
 ['Owner/Admin schedules for someone with no line manager','u',$q$select save_meeting('{t}','{ew2}','{c3}','support','{d7}','scheduled',null,'',0)$q$,'ok'],
 ['with no manager it is shared with nobody else','',$q$select count(*) from check_ins where id='{c3}' and tenant_id='{t}' and shared_manager_id is null$q$,'n=1'],
 ['employee schedules the next check-in','w',$q$select save_meeting('{t}','{ew}','{c4}','check_in','{d14}','scheduled',null,'',0)$q$,'ok'],

 ['employee starts a quarterly review','w',$q$select start_review('{t}','{ew}',2031,2)$q$,'ok'],
 ['starting it again gives the same review','m',$q$select start_review('{t}','{ew}',2031,2)$q$,'ok'],
 ['one review for that quarter, shared with the line manager','',$q$select count(*) from performance_reviews where tenant_id='{t}' and employee_id='{ew}' and review_year=2031 and review_quarter=2 and shared_manager_id='{em}'$q$,'n=1'],
 ['line manager cannot open an earlier review by starting it','m',$q$select start_review('{t}','{ew}',2020,1)$q$,'err:PERF_REVIEW_PRIVATE'],
 ['colleague cannot start a review','w2',$q$select start_review('{t}','{ew}',2031,3)$q$,'err:NOT_AUTHORISED'],
 ['employee writes their reflection and feedback for their manager','w',$q$select save_review_reflection('{t}','{rv:{ew}:2031:2}','My quarter','More notice of site visits',1)$q$,'ok'],
 ['line manager cannot write the reflection','m',$q$select save_review_reflection('{t}','{rv:{ew}:2031:2}','x','x',2)$q$,'err:NOT_AUTHORISED'],
 ['Owner/Admin cannot write the reflection','u',$q$select save_review_reflection('{t}','{rv:{ew}:2031:2}','x','x',2)$q$,'err:NOT_AUTHORISED'],
 ['employee cannot write manager feedback','w',$q$select save_review_feedback('{t}','{rv:{ew}:2031:2}','x','x','open',2)$q$,'err:NOT_AUTHORISED'],
 ['employee cannot write manager feedback directly either','w',$q$update performance_reviews set manager_feedback='x' where id='{rv:{ew}:2031:2}' and tenant_id='{t}'$q$,'err:REVIEW_AUTHOR'],
 ['resource manager cannot write feedback','r',$q$select save_review_feedback('{t}','{rv:{ew}:2031:2}','x','x','open',2)$q$,'err:NOT_AUTHORISED'],
 ['line manager writes feedback and commitments','m',$q$select save_review_feedback('{t}','{rv:{ew}:2031:2}','Led the tender well','Shadow a bid review','open',2)$q$,'ok'],
 ['it is recorded as the manager''s own','',$q$select count(*) from performance_reviews where id='{rv:{ew}:2031:2}' and tenant_id='{t}' and feedback_by='{m}' and reflection_by='{w}' and upward_at is not null$q$,'n=1'],
 ['line manager cannot give feedback on an earlier review','m',$q$select save_review_feedback('{t}','{rv:{ew}:2020:1}','x','x','open',1)$q$,'err:NOT_AUTHORISED'],
 ['line manager completes the review','m',$q$select save_review_feedback('{t}','{rv:{ew}:2031:2}','Led the tender well','Shadow a bid review','completed',3)$q$,'ok'],
 ['a completed review cannot be reflected on','w',$q$select save_review_reflection('{t}','{rv:{ew}:2031:2}','Changed','x',4)$q$,'err:REVIEW_COMPLETED'],
 ['Owner/Admin reopens it','u',$q$select save_review_feedback('{t}','{rv:{ew}:2031:2}','Led the tender well','Shadow a bid review','open',4)$q$,'ok'],
 ['an Owner/Admin starts their own review','u',$q$select start_review('{t}','{eo}',2031,2)$q$,'ok'],
 ['and cannot write their own feedback','u',$q$select save_review_feedback('{t}','{rv:{eo}:2031:2}','Great','x','completed',1)$q$,'err:NOT_AUTHORISED'],
 ['the earlier review is unchanged and unshared','',$q$select count(*) from performance_reviews where id='{rv:{ew}:2020:1}' and tenant_id='{t}' and employee_reflection='Historic reflection' and shared_manager_id is null and version=1$q$,'n=1'],
 ['nothing stores a rating or score','',$q$select count(*) from information_schema.columns where table_schema='public' and table_name in('check_ins','check_in_actions','performance_reviews','development_plans','development_goals') and (column_name like '%rating%' or column_name like '%score%')$q$,'n=0'],

 ['employee writes their development plan','w',$q$select save_development_plan('{t}','{ew}','Senior planner','Lead a programme review',0)$q$,'ok'],
 ['a second first save is refused as stale','w',$q$select save_development_plan('{t}','{ew}','Other','x',0)$q$,'err:STALE_RECORD'],
 ['employee updates it','w',$q$select save_development_plan('{t}','{ew}','Senior planner','Lead two programme reviews',1)$q$,'ok'],
 ['line manager cannot change the plan','m',$q$select save_development_plan('{t}','{ew}','x','x',2)$q$,'err:NOT_AUTHORISED'],
 ['Owner/Admin cannot change the plan','u',$q$select save_development_plan('{t}','{ew}','x','x',2)$q$,'err:NOT_AUTHORISED'],
 ['employee adds an objective linked to their course','w',$q$select save_development_goal('{t}','{ew}','{g1}','Pass the course','Certificate held','{d60}','Study days','','not_started','{tr1}',0)$q$,'ok'],
 ['a retry of the same new objective changes nothing','w',$q$select save_development_goal('{t}','{ew}','{g1}','Pass the course','Certificate held','{d60}','Study days','','not_started','{tr1}',0)$q$,'ok'],
 ['a private development goal cannot be linked','w',$q$select save_development_goal('{t}','{ew}','{g3}','x','','{d60}','','','not_started','{tr2}',0)$q$,'err:PERF_TRAINING_LINK'],
 ['someone else''s course cannot be linked','w',$q$select save_development_goal('{t}','{ew}','{g3}','x','','{d60}','','','not_started','{tr3}',0)$q$,'err:PERF_TRAINING_LINK'],
 ['an objective needs words','w',$q$select save_development_goal('{t}','{ew}','{g3}',' ','','{d60}','','','not_started',null,0)$q$,'err:PERF_INVALID'],
 ['employee marks the objective achieved','w',$q$select save_development_goal('{t}','{ew}','{g1}','Pass the course','Certificate held','{d60}','Study days','Done','achieved','{tr1}',1)$q$,'ok'],
 ['a stale objective save is refused','w',$q$select save_development_goal('{t}','{ew}','{g1}','Other','','{d60}','','','dropped',null,1)$q$,'err:STALE_RECORD'],
 ['achieving the objective never awards the training','',$q$select count(*) from training_records where id='{tr1}' and tenant_id='{t}' and status='planned' and completed_on is null and version=1$q$,'n=1'],
 ['line manager cannot change an objective','m',$q$select save_development_goal('{t}','{ew}','{g1}','x','','{d60}','','','dropped',null,2)$q$,'err:NOT_AUTHORISED'],
 ['Owner/Admin cannot change an objective','u',$q$select save_development_goal('{t}','{ew}','{g1}','x','','{d60}','','','dropped',null,2)$q$,'err:NOT_AUTHORISED'],
 ['another person adds their own objective','w2',$q$select save_development_goal('{t}','{ew2}','{g2}','Own objective','','{d60}','','','in_progress',null,0)$q$,'ok'],
 ['an objective cannot be taken over by someone else','w',$q$select save_development_goal('{t}','{ew}','{g2}','Mine now','','{d60}','','','in_progress',null,1)$q$,'err:NOT_AUTHORISED'],
 ['plans are not readable directly','w',$q$select count(*) from development_plans$q$,'err:permission denied'],
 ['objectives are not readable directly','u',$q$select count(*) from development_goals$q$,'err:permission denied'],
 ['line manager reads the objective','m',$q$select jsonb_array_length(performance_person('{t}','{ew}')->'goals')$q$,'n=1'],
 ['line manager is not given the training list','m',$q$select jsonb_array_length(performance_person('{t}','{ew}')->'training')$q$,'n=0'],
 ['line manager never receives the private development goal','m',$q$select count(*) from (select performance_person('{t}','{ew}')::text j) s where j like '%Perf private goal%' or j like '%Historic%'$q$,'n=0'],
 ['employee can choose only their own course to link','w',$q$select jsonb_array_length(performance_person('{t}','{ew}')->'training')$q$,'n=1'],

 ['Owner/Admin overview lists every active person','u',$q$select jsonb_array_length(performance_overview('{t}')->'people')$q$,'n=6'],
 ['Owner/Admin overview includes earlier open actions','u',$q$select count(*) from (select performance_overview('{t}')::text j) s where j like '%Historic action%'$q$,'n=1'],
 ['line manager overview lists only active direct reports','m',$q$select jsonb_array_length(performance_overview('{t}')->'people')$q$,'n=1'],
 ['line manager overview leaves out earlier actions','m',$q$select count(*) from (select performance_overview('{t}')::text j) s where j like '%Historic action%' or j like '%Perf Leaver%' or j like '%Perf Employee Two%'$q$,'n=0'],
 ['line manager overview has both shared commitments','m',$q$select jsonb_array_length(performance_overview('{t}')->'people'->0->'actions')$q$,'n=2'],
 ['employee overview is empty','w',$q$select jsonb_array_length(performance_overview('{t}')->'people')$q$,'n=0'],
 ['resource manager overview is empty','r',$q$select jsonb_array_length(performance_overview('{t}')->'people')$q$,'n=0'],
 ['other business cannot read the overview','o',$q$select performance_overview('{t}')$q$,'err:NOT_AUTHORISED'],
 ['signed-out callers cannot read the overview','anon',$q$select performance_overview('{t}')$q$,'err:permission denied'],

 ['the person is moved to another line manager','',$q$update line_managers set manager_employee_id='{em2}' where tenant_id='{t}' and employee_id='{ew}'$q$,'rows=1'],
 ['the former manager loses access at once','m',$q$select performance_person('{t}','{ew}')$q$,'err:NOT_AUTHORISED'],
 ['the former manager cannot change a conversation they held','m',$q$select save_meeting('{t}','{ew}','{c1}','check_in','{d0}','held','{d0}','Later edit',2)$q$,'err:NOT_AUTHORISED'],
 ['the former manager cannot write review feedback','m',$q$select save_review_feedback('{t}','{rv:{ew}:2031:2}','x','x','open',5)$q$,'err:NOT_AUTHORISED'],
 ['the new manager inherits no earlier conversations','m2',$q$select jsonb_array_length(performance_person('{t}','{ew}')->'meetings')$q$,'n=0'],
 ['the new manager inherits no earlier review','m2',$q$select jsonb_array_length(performance_person('{t}','{ew}')->'reviews')$q$,'n=0'],
 ['the new manager reads the current development objective','m2',$q$select jsonb_array_length(performance_person('{t}','{ew}')->'goals')$q$,'n=1'],
 ['the new manager schedules a conversation','m2',$q$select save_meeting('{t}','{ew}','{c5}','check_in','{d7}','scheduled',null,'',0)$q$,'ok'],
 ['and sees only that one','m2',$q$select jsonb_array_length(performance_person('{t}','{ew}')->'meetings')$q$,'n=1'],
 ['the new manager''s login is suspended','',$q$update tenant_memberships set status='suspended' where tenant_id='{t}' and user_id='{m2}'$q$,'rows=1'],
 ['a suspended manager reads nothing','m2',$q$select performance_person('{t}','{ew}')$q$,'err:NOT_AUTHORISED'],
 ['a suspended manager''s overview is refused','m2',$q$select performance_overview('{t}')$q$,'err:NOT_AUTHORISED'],
 ['a conversation made while the manager is suspended is shared with nobody else','w',$q$select save_meeting('{t}','{ew}','{c6}','support','{d0}','scheduled',null,'',0)$q$,'ok'],
 ['it is unshared','',$q$select count(*) from check_ins where id='{c6}' and tenant_id='{t}' and shared_manager_id is null$q$,'n=1'],
 ['employee still sees everything of their own','w',$q$select jsonb_array_length(performance_person('{t}','{ew}')->'meetings')$q$,'n=7'],

 ['the other business records its own conversation','o',$q$select save_meeting('{t2}','{ex}','{c7}','check_in','{d7}','scheduled',null,'',0)$q$,'ok'],
 ['and it is not in this business','u',$q$select count(*) from (select performance_overview('{t}')::text j) s where j like '%Other Owner%'$q$,'n=0'],
 ['a conversation cannot be moved into another business','o',$q$select save_meeting('{t2}','{ex}','{c1}','check_in','{d7}','scheduled',null,'',2)$q$,'err:NOT_AUTHORISED']
 ];
begin
 ids := ids || jsonb_build_object('d0', current_date::text, 'd7', (current_date + 7)::text, 'd14', (current_date + 14)::text, 'd60', (current_date + 60)::text);
 foreach spec slice 1 in array specs loop
  q := spec[3];
  for k in select jsonb_object_keys(ids) loop q := replace(q, '{' || k || '}', ids->>k); end loop;
  begin
   execute 'reset role';
   perform set_config('request.jwt.claims','',true);
   for sr in select r.employee_id, r.review_year, r.review_quarter, r.id from performance_reviews r where r.tenant_id in ((ids->>'t')::uuid, (ids->>'t2')::uuid) loop
    q := replace(q, '{rv:' || sr.employee_id || ':' || sr.review_year || ':' || sr.review_quarter || '}', sr.id::text);
   end loop;
   if spec[2] = '' then null;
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
