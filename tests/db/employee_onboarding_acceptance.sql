-- Employee onboarding and probation (migration 0095): who may start, read, tick, adapt and decide, checked in the database.
-- Isolated fixtures only; the final RESULT exception rolls everything back, so no real data changes. Expect fails={}.
-- Run through the privileged data-change tool (supabase--run_sql); the read-only query tool and sandbox psql cannot run it.
-- Each check: label | user (blank = privileged) | SQL | ok, n=<count>, rows=<affected> or err:<text>.
-- People: u owner, r resource manager, m and m2 employee-role line managers, w and w2 employees (w reports to m, w2 to m2), x member with no person record, o owner of another business.
do $$
declare
 ids jsonb := '{"t": "00000000-0000-0000-0000-00000000c401", "t2": "00000000-0000-0000-0000-00000000c402", "u": "10000000-0000-0000-0000-00000000c401", "w": "10000000-0000-0000-0000-00000000c402", "w2": "10000000-0000-0000-0000-00000000c403", "r": "10000000-0000-0000-0000-00000000c404", "m": "10000000-0000-0000-0000-00000000c405", "m2": "10000000-0000-0000-0000-00000000c406", "x": "10000000-0000-0000-0000-00000000c407", "o": "10000000-0000-0000-0000-00000000c408", "eo": "20000000-0000-0000-0000-00000000c401", "ew": "20000000-0000-0000-0000-00000000c402", "ew2": "20000000-0000-0000-0000-00000000c403", "er": "20000000-0000-0000-0000-00000000c404", "em": "20000000-0000-0000-0000-00000000c405", "em2": "20000000-0000-0000-0000-00000000c406", "ex": "20000000-0000-0000-0000-00000000c407", "ed": "20000000-0000-0000-0000-00000000c408", "rq1": "30000000-0000-0000-0000-00000000c401", "rq2": "30000000-0000-0000-0000-00000000c402", "rq3": "30000000-0000-0000-0000-00000000c403", "rq4": "30000000-0000-0000-0000-00000000c404", "rq5": "30000000-0000-0000-0000-00000000c405", "rq6": "30000000-0000-0000-0000-00000000c406", "rq7": "30000000-0000-0000-0000-00000000c407", "rq8": "30000000-0000-0000-0000-00000000c408"}';
 spec text[]; k text; q text; n bigint; passes int := 0; fails text[] := '{}';
 specs text[] := array[
 ['setup tenants','',$q$insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{t}','Onb SQL acceptance','Onb SQL','OSQ',true),('{t2}','Onb SQL other','Onb other','OSO',true)$q$,'ok'],
 ['setup members','',$q$insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values('{t}','{u}','owner@osq.test','owner_admin','active',true),('{t}','{w}','emp@osq.test','employee','active',false),('{t}','{w2}','emp2@osq.test','employee','active',false),('{t}','{r}','rm@osq.test','resource_manager','active',false),('{t}','{m}','lm@osq.test','employee','active',false),('{t}','{m2}','lm2@osq.test','employee','active',false),('{t}','{x}','nolink@osq.test','employee','active',false),('{t2}','{o}','owner@oso.test','owner_admin','active',true)$q$,'ok'],
 ['setup people','',$q$insert into employees(id,tenant_id,full_name,user_id) values('{eo}','{t}','Onb Owner','{u}'),('{ew}','{t}','Onb Employee','{w}'),('{ew2}','{t}','Onb Employee Two','{w2}'),('{er}','{t}','Onb Planner','{r}'),('{em}','{t}','Onb Manager','{m}'),('{em2}','{t}','Onb Manager Two','{m2}'),('{ex}','{t2}','Other Owner','{o}')$q$,'ok'],
 ['setup line managers, with no approval grants','',$q$insert into line_managers(tenant_id,employee_id,manager_employee_id,approve_leave,approve_timesheets) values('{t}','{ew}','{em}',false,false),('{t}','{ew2}','{em2}',false,false)$q$,'ok'],
 ['resource manager cannot start onboarding','r',$q$select start_employee_onboarding('{t}','{ew}','{s}',true,array[4,8,12],'{rq1}')$q$,'err:NOT_AUTHORISED'],
 ['line manager cannot start onboarding','m',$q$select start_employee_onboarding('{t}','{ew}','{s}',true,array[4,8,12],'{rq1}')$q$,'err:NOT_AUTHORISED'],
 ['a person cannot start their own','w',$q$select start_employee_onboarding('{t}','{ew}','{s}',true,array[4,8,12],'{rq1}')$q$,'err:NOT_AUTHORISED'],
 ['other business owner cannot start one here','o',$q$select start_employee_onboarding('{t}','{ew}','{s}',true,array[4,8,12],'{rq1}')$q$,'err:NOT_AUTHORISED'],
 ['signed-out caller is refused','anon',$q$select start_employee_onboarding('{t}','{ew}','{s}',true,array[4,8,12],'{rq1}')$q$,'err:permission denied'],
 ['repeated review weeks are refused','u',$q$select start_employee_onboarding('{t}','{ew}','{s}',true,array[4,4],'{rq1}')$q$,'err:STARTER_WEEKS'],
 ['week 0 is refused','u',$q$select start_employee_onboarding('{t}','{ew}','{s}',true,array[0],'{rq1}')$q$,'err:STARTER_WEEKS'],
 ['probation with no weeks is refused','u',$q$select start_employee_onboarding('{t}','{ew}','{s}',true,array[]::int[],'{rq1}')$q$,'err:STARTER_WEEKS'],
 ['no probation with weeks is refused','u',$q$select start_employee_onboarding('{t}','{ew}','{s}',false,array[4],'{rq1}')$q$,'err:STARTER_WEEKS'],
 ['a start date years ahead is refused','u',$q$select start_employee_onboarding('{t}','{ew}','{toofar}',true,array[4],'{rq1}')$q$,'err:STARTER_INVALID'],
 ['a person from another business is refused','u',$q$select start_employee_onboarding('{t}','{ex}','{s}',true,array[4],'{rq1}')$q$,'err:STARTER_NO_PERSON'],
 ['nothing was created by the refusals','',$q$select count(*) from employee_onboarding_plans where tenant_id in ('{t}','{t2}')$q$,'n=0'],
 ['owner starts a plan for an existing person','u',$q$select count(*) from (select start_employee_onboarding('{t}','{ew}','{s}',true,array[4,8,12],'{rq1}') j) s where not (j->>'existing')::boolean$q$,'n=1'],
 ['a retry of the same request returns the same plan','u',$q$select count(*) from (select start_employee_onboarding('{t}','{ew}','{s}',true,array[4,8,12],'{rq1}') j) s where (j->>'existing')::boolean$q$,'n=1'],
 ['a second attempt with other dates returns the existing plan, unchanged','u',$q$select count(*) from (select start_employee_onboarding('{t}','{ew}','{y}',true,array[2],'{rq2}') j) s where (j->>'existing')::boolean$q$,'n=1'],
 ['one plan only, with the first start date','',$q$select count(*) from employee_onboarding_plans where tenant_id='{t}' and employee_id='{ew}' and start_date='{s}'$q$,'n=1'],
 ['fifteen checklist tasks','',$q$select count(*) from employee_onboarding_tasks where tenant_id='{t}'$q$,'n=15'],
 ['before-start tasks are due three days before','',$q$select count(*) from employee_onboarding_tasks where tenant_id='{t}' and stage='before_start' and due_on=date '{s}'-3$q$,'n=4'],
 ['day-one tasks are due on the start date','',$q$select count(*) from employee_onboarding_tasks where tenant_id='{t}' and stage='day_one' and due_on=date '{s}'$q$,'n=4'],
 ['first-week tasks are due four days in','',$q$select count(*) from employee_onboarding_tasks where tenant_id='{t}' and stage='first_week' and due_on=date '{s}'+4$q$,'n=4'],
 ['follow-up tasks are due four weeks in','',$q$select count(*) from employee_onboarding_tasks where tenant_id='{t}' and stage='follow_up' and due_on=date '{s}'+28$q$,'n=3'],
 ['responsibility is split: HR 5, manager 6, starter 4','',$q$select count(*) from (select count(*) filter (where owner='hr') h, count(*) filter (where owner='manager') m, count(*) filter (where owner='starter') s from employee_onboarding_tasks where tenant_id='{t}') x where h=5 and m=6 and s=4$q$,'n=1'],
 ['every required topic is covered','',$q$select count(distinct category) from employee_onboarding_tasks where tenant_id='{t}' and category in ('equipment','software_access','induction','policies','training_review','role_expectations')$q$,'n=6'],
 ['nothing is ticked by generating','',$q$select count(*) from employee_onboarding_tasks where tenant_id='{t}' and completed_at is not null$q$,'n=0'],
 ['review dates at weeks 4, 8 and 12','',$q$select count(*) from employee_probation_reviews where tenant_id='{t}' and due_on in (date '{s}'+28, date '{s}'+56, date '{s}'+84) and held_on is null$q$,'n=3'],
 ['no training record or certificate was created','',$q$select count(*) from training_records where tenant_id='{t}'$q$,'n=0'],
 ['the same request cannot be reused for another person','u',$q$select start_employee_onboarding('{t}','{ew2}','{s}',true,array[4],'{rq1}')$q$,'err:STARTER_INVALID'],
 ['owner starts a plan with no probation','u',$q$select count(*) from (select start_employee_onboarding('{t}','{ew2}','{s}',false,array[]::int[],'{rq3}') j) s where not (j->>'existing')::boolean$q$,'n=1'],
 ['which has no review dates','',$q$select count(*) from employee_probation_reviews r join employee_onboarding_plans p on p.id=r.plan_id where p.employee_id='{ew2}'$q$,'n=0'],
 ['resource manager cannot create a person with a plan','r',$q$select add_employee_with_onboarding('{t}','Onb Starter New','Planner',null,'{tom}',true,array[4,8,12],'{rq4}')$q$,'err:NOT_AUTHORISED'],
 ['owner creates a person and their plan together','u',$q$select count(*) from (select add_employee_with_onboarding('{t}','Onb Starter New','Planner',null,'{tom}',true,array[4,8,12],'{rq4}') j) s where not (j->>'existing')::boolean$q$,'n=1'],
 ['a retry does not add the person twice','u',$q$select count(*) from (select add_employee_with_onboarding('{t}','Onb Starter New','Planner',null,'{tom}',true,array[4,8,12],'{rq4}') j) s where (j->>'existing')::boolean$q$,'n=1'],
 ['one person, one plan','',$q$select count(*) from employees e join employee_onboarding_plans p on p.employee_id=e.id where e.tenant_id='{t}' and e.full_name='Onb Starter New' and p.start_date='{tom}'$q$,'n=1'],
 ['the new person got the standard working week as before','',$q$select count(*) from working_patterns w join employees e on e.id=w.employee_id where e.full_name='Onb Starter New'$q$,'n=1'],
 ['a blank name is refused','u',$q$select add_employee_with_onboarding('{t}','  ','',null,'{tom}',true,array[4],'{rq5}')$q$,'err:employees_full_name_check'],
 ['and leaves no plan behind','',$q$select count(*) from employee_onboarding_plans where tenant_id='{t}'$q$,'n=3'],
 ['the existing way of adding a person still works for a resource manager','r',$q$insert into employees(id,tenant_id,full_name) values('{ed}','{t}','Onb Direct Person')$q$,'ok'],
 ['and creates no plan: no automatic backfill','',$q$select count(*) from employee_onboarding_plans where tenant_id='{t}'$q$,'n=3'],
 ['owner cannot read plans directly','u',$q$select count(*) from employee_onboarding_plans$q$,'err:permission denied'],
 ['owner cannot read tasks directly','u',$q$select count(*) from employee_onboarding_tasks$q$,'err:permission denied'],
 ['owner cannot read review dates directly','u',$q$select count(*) from employee_probation_reviews$q$,'err:permission denied'],
 ['owner cannot read outcomes directly','u',$q$select count(*) from employee_probation_decisions$q$,'err:permission denied'],
 ['owner cannot read history directly','u',$q$select count(*) from employee_onboarding_events$q$,'err:permission denied'],
 ['owner cannot plant an outcome directly','u',$q$insert into employee_probation_decisions(tenant_id,plan_id,revision,outcome,decided_on,recorded_by_name,request_id) select tenant_id,id,1,'passed',current_date,'x',gen_random_uuid() from employee_onboarding_plans$q$,'err:permission denied'],
 ['line manager cannot read tasks directly','m',$q$select count(*) from employee_onboarding_tasks$q$,'err:permission denied'],
 ['starter cannot tick a task directly','w',$q$update employee_onboarding_tasks set completed_at=now(), completed_by_name='x'$q$,'err:permission denied'],
 ['signed-out caller cannot read plans','anon',$q$select count(*) from employee_onboarding_plans$q$,'err:permission denied'],
 ['internal helpers cannot be called directly','u',$q$select starter_build_plan('{t}','{er}',current_date,false,array[]::int[],gen_random_uuid())$q$,'err:permission denied'],
 ['owner sees every plan','u',$q$select count(*) from (select employee_onboarding('{t}') j) s where j->>'role'='admin' and jsonb_array_length(j->'plans')=3$q$,'n=1'],
 ['owner gets outcomes and history with each plan','u',$q$select count(*) from (select p from jsonb_array_elements(employee_onboarding('{t}')->'plans') p where p->>'employee_id'='{ew}') s where p ? 'decisions' and p ? 'events' and jsonb_array_length(p->'tasks')=15 and jsonb_array_length(p->'reviews')=3$q$,'n=1'],
 ['line manager sees only their current report','m',$q$select count(*) from (select employee_onboarding('{t}') j) s where j->>'role'='manager' and jsonb_array_length(j->'plans')=1 and j->'plans'->0->>'employee_id'='{ew}'$q$,'n=1'],
 ['with the checklist and review dates','m',$q$select count(*) from (select p from jsonb_array_elements(employee_onboarding('{t}')->'plans') p where p->>'employee_id'='{ew}') s where jsonb_array_length(p->'tasks')=15 and jsonb_array_length(p->'reviews')=3$q$,'n=1'],
 ['and no outcomes or history fields at all','m',$q$select count(*) from (select employee_onboarding('{t}') j) s where j::text like '%decisions%' or j::text like '%events%' or j::text like '%outcome%'$q$,'n=0'],
 ['the other line manager sees only theirs','m2',$q$select count(*) from (select employee_onboarding('{t}') j) s where jsonb_array_length(j->'plans')=1 and j->'plans'->0->>'employee_id'='{ew2}'$q$,'n=1'],
 ['a line manager has no plan of their own','m',$q$select count(*) from (select employee_onboarding('{t}') j) s where j->'mine'='null'::jsonb$q$,'n=1'],
 ['resource manager with no reports gets nobody','r',$q$select count(*) from (select employee_onboarding('{t}') j) s where j->>'role'='none' and jsonb_array_length(j->'plans')=0 and j->'mine'='null'::jsonb$q$,'n=1'],
 ['the starter gets nobody else','w',$q$select count(*) from (select employee_onboarding('{t}') j) s where j->>'role'='none' and jsonb_array_length(j->'plans')=0$q$,'n=1'],
 ['the starter gets only their own four starter tasks','w',$q$select count(*) from (select employee_onboarding('{t}') j) s where jsonb_array_length(j->'mine'->'tasks')=4 and not exists (select 1 from jsonb_array_elements(j->'mine'->'tasks') t where t->>'owner'<>'starter')$q$,'n=1'],
 ['and their three review dates','w',$q$select count(*) from (select employee_onboarding('{t}') j) s where jsonb_array_length(j->'mine'->'reviews')=3$q$,'n=1'],
 ['and no manager or HR tasks, outcomes or history','w',$q$select count(*) from (select employee_onboarding('{t}') j) s where j::text like '%Order and prepare%' or j::text like '%Welcome, introductions%' or j::text like '%decisions%' or j::text like '%events%'$q$,'n=0'],
 ['member with no person record gets nothing','x',$q$select count(*) from (select employee_onboarding('{t}') j) s where j->>'role'='none' and jsonb_array_length(j->'plans')=0 and j->'mine'='null'::jsonb$q$,'n=1'],
 ['other business owner is refused here','o',$q$select employee_onboarding('{t}')$q$,'err:NOT_AUTHORISED'],
 ['other business owner sees nothing of ours in theirs','o',$q$select count(*) from (select employee_onboarding('{t2}') j) s where jsonb_array_length(j->'plans')=0$q$,'n=1'],
 ['our owner is refused in the other business','u',$q$select employee_onboarding('{t2}')$q$,'err:NOT_AUTHORISED'],
 ['signed-out caller is refused the read','anon',$q$select employee_onboarding('{t}')$q$,'err:permission denied'],
 ['starter ticks their own starter task','w',$q$select set_onboarding_task_done('{t}','{ts}',true,1)$q$,'ok'],
 ['recorded with who and when','',$q$select count(*) from employee_onboarding_tasks where id='{ts}' and completed_at is not null and completed_by='{w}' and completed_by_name='Onb Employee' and version=2$q$,'n=1'],
 ['a retry with the old version changes nothing','w',$q$select set_onboarding_task_done('{t}','{ts}',true,1)$q$,'ok'],
 ['still version 2, one completion in history','',$q$select count(*) from employee_onboarding_tasks t where id='{ts}' and version=2 and (select count(*) from employee_onboarding_events e where e.plan_id=t.plan_id and e.action='task_completed')=1$q$,'n=1'],
 ['starter cannot tick a manager task','w',$q$select set_onboarding_task_done('{t}','{tm}',true,1)$q$,'err:NOT_AUTHORISED'],
 ['starter cannot tick an HR task','w',$q$select set_onboarding_task_done('{t}','{th}',true,1)$q$,'err:NOT_AUTHORISED'],
 ['another employee cannot tick this starter''s task','w2',$q$select set_onboarding_task_done('{t}','{ts}',false,2)$q$,'err:NOT_AUTHORISED'],
 ['line manager ticks a manager task','m',$q$select set_onboarding_task_done('{t}','{tm}',true,1)$q$,'ok'],
 ['line manager cannot tick the starter''s task','m',$q$select set_onboarding_task_done('{t}','{ts}',false,2)$q$,'err:NOT_AUTHORISED'],
 ['line manager cannot tick an HR task','m',$q$select set_onboarding_task_done('{t}','{th}',true,1)$q$,'err:NOT_AUTHORISED'],
 ['the wrong line manager cannot tick it','m2',$q$select set_onboarding_task_done('{t}','{tm}',false,2)$q$,'err:NOT_AUTHORISED'],
 ['resource manager cannot tick anything','r',$q$select set_onboarding_task_done('{t}','{tm}',false,2)$q$,'err:NOT_AUTHORISED'],
 ['member with no person record cannot tick','x',$q$select set_onboarding_task_done('{t}','{ts}',false,2)$q$,'err:NOT_AUTHORISED'],
 ['other business owner cannot tick','o',$q$select set_onboarding_task_done('{t}','{ts}',false,2)$q$,'err:NOT_AUTHORISED'],
 ['signed-out caller cannot tick','anon',$q$select set_onboarding_task_done('{t}','{ts}',false,2)$q$,'err:permission denied'],
 ['starter reopens their task','w',$q$select set_onboarding_task_done('{t}','{ts}',false,2)$q$,'ok'],
 ['reopened: cleared, with both steps kept in history','',$q$select count(*) from employee_onboarding_tasks t where id='{ts}' and completed_at is null and completed_by_name is null and version=3 and (select count(*) from employee_onboarding_events e where e.plan_id=t.plan_id and e.action in ('task_completed','task_reopened') and e.detail like 'Sign in%')=2$q$,'n=1'],
 ['a stale tick is refused','w',$q$select set_onboarding_task_done('{t}','{ts}',true,1)$q$,'err:STARTER_STALE'],
 ['owner ticks an HR task','u',$q$select set_onboarding_task_done('{t}','{th}',true,1)$q$,'ok'],
 ['line manager cannot add a task','m',$q$select save_onboarding_task('{t}','{pl}',null,'first_week','other','Planted','manager','{today}',null)$q$,'err:NOT_AUTHORISED'],
 ['starter cannot add a task','w',$q$select save_onboarding_task('{t}','{pl}',null,'first_week','other','Planted','starter','{today}',null)$q$,'err:NOT_AUTHORISED'],
 ['other business owner cannot add a task to our plan','o',$q$select save_onboarding_task('{t}','{pl}',null,'first_week','other','Planted','hr','{today}',null)$q$,'err:NOT_AUTHORISED'],
 ['our plan cannot be reached through the other business','o',$q$select save_onboarding_task('{t2}','{pl}',null,'first_week','other','Planted','hr','{today}',null)$q$,'err:STARTER_NOT_FOUND'],
 ['owner adds a task','u',$q$select save_onboarding_task('{t}','{pl}',null,'first_week','other','Site induction at head office','manager','{today}',null)$q$,'ok'],
 ['an unknown responsible party is refused','u',$q$select save_onboarding_task('{t}','{pl}',null,'first_week','other','Bad','client','{today}',null)$q$,'err:STARTER_INVALID'],
 ['a blank title is refused','u',$q$select save_onboarding_task('{t}','{pl}',null,'first_week','other','   ','hr','{today}',null)$q$,'err:STARTER_INVALID'],
 ['an edit with an old version is refused','u',$q$select save_onboarding_task('{t}','{pl}','{te}','before_start','policies','Changed','hr','{today}',9)$q$,'err:STARTER_STALE'],
 ['owner edits a task and its due date','u',$q$select save_onboarding_task('{t}','{pl}','{te}','day_one','policies','Send the contract and handbook','starter','{tom}',1)$q$,'ok'],
 ['saved as edited','',$q$select count(*) from employee_onboarding_tasks where id='{te}' and title='Send the contract and handbook' and owner='starter' and stage='day_one' and due_on='{tom}' and version=2$q$,'n=1'],
 ['line manager cannot remove a task','m',$q$select remove_onboarding_task('{t}','{te}',2)$q$,'err:NOT_AUTHORISED'],
 ['owner removes a task','u',$q$select remove_onboarding_task('{t}','{te}',2)$q$,'ok'],
 ['it is kept, not deleted, and no longer shown','m',$q$select count(*) from (select p from jsonb_array_elements(employee_onboarding('{t}')->'plans') p where p->>'employee_id'='{ew}') s where jsonb_array_length(p->'tasks')=15 and p::text not like '%Send the contract%'$q$,'n=1'],
 ['the row still exists','',$q$select count(*) from employee_onboarding_tasks where id='{te}' and removed_at is not null$q$,'n=1'],
 ['a removed task cannot be ticked','u',$q$select set_onboarding_task_done('{t}','{te}',true,3)$q$,'err:NOT_AUTHORISED'],
 ['line manager records a review as held today','m',$q$select set_probation_review_held('{t}','{rv1}','{today}',1)$q$,'ok'],
 ['line manager cannot change a held review','m',$q$select set_probation_review_held('{t}','{rv1}','{y}',2)$q$,'err:STARTER_REVIEW_HELD'],
 ['line manager cannot clear it','m',$q$select set_probation_review_held('{t}','{rv1}',null,2)$q$,'err:NOT_AUTHORISED'],
 ['the starter cannot record a review as held','w',$q$select set_probation_review_held('{t}','{rv2}','{today}',1)$q$,'err:NOT_AUTHORISED'],
 ['the wrong line manager cannot','m2',$q$select set_probation_review_held('{t}','{rv2}','{today}',1)$q$,'err:NOT_AUTHORISED'],
 ['a future held date is refused','u',$q$select set_probation_review_held('{t}','{rv2}','{tom}',1)$q$,'err:STARTER_INVALID'],
 ['a held date before the start is refused','u',$q$select set_probation_review_held('{t}','{rv2}',date '{s}'-1,1)$q$,'err:STARTER_INVALID'],
 ['owner clears the held date','u',$q$select set_probation_review_held('{t}','{rv1}',null,2)$q$,'ok'],
 ['owner records it as held yesterday','u',$q$select set_probation_review_held('{t}','{rv1}','{y}',3)$q$,'ok'],
 ['line manager cannot add a review date','m',$q$select save_probation_review('{t}','{pl}',null,'Extra','{next}',null)$q$,'err:NOT_AUTHORISED'],
 ['owner adds a review date','u',$q$select save_probation_review('{t}','{pl}',null,'Six month review','{next}',null)$q$,'ok'],
 ['owner moves a review date','u',$q$select save_probation_review('{t}','{pl}','{rv2}','Week 9 probation review',date '{s}'+63,1)$q$,'ok'],
 ['a held review cannot be edited','u',$q$select save_probation_review('{t}','{pl}','{rv1}','Changed','{next}',4)$q$,'err:STARTER_REVIEW_HELD'],
 ['a held review cannot be removed','u',$q$select remove_probation_review('{t}','{rv1}',4)$q$,'err:STARTER_REVIEW_HELD'],
 ['a review before the start date is refused','u',$q$select save_probation_review('{t}','{pl}',null,'Early',date '{s}'-1,null)$q$,'err:STARTER_INVALID'],
 ['a plan with no probation takes no review dates','u',$q$select save_probation_review('{t}','{pl2}',null,'Extra','{next}',null)$q$,'err:STARTER_NO_PROBATION'],
 ['owner removes an unheld review date','u',$q$select remove_probation_review('{t}','{rv3}',1)$q$,'ok'],
 ['three live review dates now','',$q$select count(*) from employee_probation_reviews where plan_id='{pl}' and removed_at is null$q$,'n=3'],
 ['line manager cannot record an outcome','m',$q$select record_probation_decision('{t}','{pl}','passed','{today}',null,1,'{rq6}')$q$,'err:NOT_AUTHORISED'],
 ['starter cannot record an outcome','w',$q$select record_probation_decision('{t}','{pl}','passed','{today}',null,1,'{rq6}')$q$,'err:NOT_AUTHORISED'],
 ['resource manager cannot record an outcome','r',$q$select record_probation_decision('{t}','{pl}','passed','{today}',null,1,'{rq6}')$q$,'err:NOT_AUTHORISED'],
 ['other business owner cannot record an outcome','o',$q$select record_probation_decision('{t}','{pl}','passed','{today}',null,1,'{rq6}')$q$,'err:NOT_AUTHORISED'],
 ['an old plan version is refused','u',$q$select record_probation_decision('{t}','{pl}','passed','{today}',null,7,'{rq6}')$q$,'err:STARTER_STALE'],
 ['a future decision date is refused','u',$q$select record_probation_decision('{t}','{pl}','passed','{tom}',null,1,'{rq6}')$q$,'err:STARTER_DECISION'],
 ['an unknown outcome is refused','u',$q$select record_probation_decision('{t}','{pl}','dismissed','{today}',null,1,'{rq6}')$q$,'err:STARTER_DECISION'],
 ['an extension without a next date is refused','u',$q$select record_probation_decision('{t}','{pl}','extended','{today}',null,1,'{rq6}')$q$,'err:STARTER_DECISION'],
 ['a pass with a next date is refused','u',$q$select record_probation_decision('{t}','{pl}','passed','{today}','{next}',1,'{rq6}')$q$,'err:STARTER_DECISION'],
 ['no outcome on a plan with no probation','u',$q$select record_probation_decision('{t}','{pl2}','passed','{today}',null,1,'{rq6}')$q$,'err:STARTER_NO_PROBATION'],
 ['nothing recorded by the refusals','',$q$select count(*) from employee_probation_decisions where tenant_id='{t}'$q$,'n=0'],
 ['owner records an extension with the next date','u',$q$select record_probation_decision('{t}','{pl}','extended','{today}','{next}',1,'{rq6}')$q$,'ok'],
 ['a retry records nothing more','u',$q$select record_probation_decision('{t}','{pl}','extended','{today}','{next}',1,'{rq6}')$q$,'ok'],
 ['one outcome, one new review date on the next date','',$q$select count(*) from employee_probation_decisions d where d.plan_id='{pl}' and d.revision=1 and d.recorded_by_name='Onb Owner' and (select count(*) from employee_probation_decisions where tenant_id='{t}')=1 and (select count(*) from employee_probation_reviews r where r.plan_id=d.plan_id and r.label='Probation review' and r.due_on='{next}' and r.removed_at is null)=1$q$,'n=1'],
 ['the same request cannot be reused on another plan','u',$q$select record_probation_decision('{t}','{pl2}','extended','{today}','{next}',1,'{rq6}')$q$,'err:STARTER_DECISION'],
 ['a second outcome needs the current version','u',$q$select record_probation_decision('{t}','{pl}','passed','{today}',null,1,'{rq7}')$q$,'err:STARTER_STALE'],
 ['owner records a pass','u',$q$select record_probation_decision('{t}','{pl}','passed','{today}',null,2,'{rq7}')$q$,'ok'],
 ['both outcomes are kept in order','',$q$select count(*) from employee_probation_decisions where plan_id='{pl}' and ((revision=1 and outcome='extended') or (revision=2 and outcome='passed'))$q$,'n=2'],
 ['outstanding review dates are closed, the held one is kept','',$q$select count(*) from (select count(*) filter (where removed_at is null and held_on is null) a, count(*) filter (where removed_at is null and held_on is not null) b from employee_probation_reviews where plan_id='{pl}') x where a=0 and b=1$q$,'n=1'],
 ['the outcome changed nobody''s status or access','',$q$select count(*) from employees e join tenant_memberships m on m.tenant_id=e.tenant_id and m.user_id=e.user_id where e.id='{ew}' and e.active and e.version=1 and m.status='active' and m.role='employee'$q$,'n=1'],
 ['owner sees both outcomes, latest first','u',$q$select count(*) from (select p from jsonb_array_elements(employee_onboarding('{t}')->'plans') p where p->>'employee_id'='{ew}') s where jsonb_array_length(p->'decisions')=2 and p->'decisions'->0->>'outcome'='passed'$q$,'n=1'],
 ['line manager is told nothing about the outcome','m',$q$select count(*) from (select employee_onboarding('{t}') j) s where j::text like '%passed%' or j::text like '%extended%' or j::text like '%decision%' or j::text like '%unsuccessful%'$q$,'n=0'],
 ['nor is the starter','w',$q$select count(*) from (select employee_onboarding('{t}') j) s where j::text like '%passed%' or j::text like '%extended%' or j::text like '%decision%' or j::text like '%unsuccessful%'$q$,'n=0'],
 ['outcomes cannot be edited, even with full rights','',$q$update employee_probation_decisions set outcome='unsuccessful' where tenant_id='{t}'$q$,'err:STARTER_HISTORY_LOCKED'],
 ['outcomes cannot be deleted','',$q$delete from employee_probation_decisions where tenant_id='{t}'$q$,'err:STARTER_HISTORY_LOCKED'],
 ['history cannot be deleted','',$q$delete from employee_onboarding_events where tenant_id='{t}'$q$,'err:STARTER_HISTORY_LOCKED'],
 ['none of this reached the general audit log','',$q$select count(*) from audit_log where tenant_id='{t}' and (record_table like 'employee_onboarding%' or record_table like 'employee_probation%')$q$,'n=0'],
 ['probation cannot be switched off once used','u',$q$select set_onboarding_probation('{t}','{pl}',false,3)$q$,'err:STARTER_PROBATION_USED'],
 ['line manager cannot switch probation','m2',$q$select set_onboarding_probation('{t}','{pl2}',true,1)$q$,'err:NOT_AUTHORISED'],
 ['owner switches probation on for the other plan','u',$q$select set_onboarding_probation('{t}','{pl2}',true,1)$q$,'ok'],
 ['and adds a review date','u',$q$select save_probation_review('{t}','{pl2}',null,'Week 6 review',date '{s}'+42,null)$q$,'ok'],
 ['and switches it off again, which closes the unheld date','u',$q$select set_onboarding_probation('{t}','{pl2}',false,2)$q$,'ok'],
 ['no live review dates on that plan','',$q$select count(*) from employee_probation_reviews where plan_id='{pl2}' and removed_at is null$q$,'n=0'],
 ['the report moves to the other line manager','',$q$update line_managers set manager_employee_id='{em2}' where tenant_id='{t}' and employee_id='{ew}'$q$,'ok'],
 ['the old line manager loses the plan at once','m',$q$select count(*) from (select employee_onboarding('{t}') j) s where j->>'role'='none' and jsonb_array_length(j->'plans')=0$q$,'n=1'],
 ['and can no longer tick its manager tasks','m',$q$select set_onboarding_task_done('{t}','{tm}',false,2)$q$,'err:NOT_AUTHORISED'],
 ['the new line manager has both','m2',$q$select count(*) from (select employee_onboarding('{t}') j) s where jsonb_array_length(j->'plans')=2$q$,'n=1'],
 ['and can reopen the manager task','m2',$q$select set_onboarding_task_done('{t}','{tm}',false,2)$q$,'ok'],
 ['the new line manager is marked inactive','',$q$update employees set active=false where id='{em2}'$q$,'ok'],
 ['an inactive line manager gets nobody','m2',$q$select count(*) from (select employee_onboarding('{t}') j) s where j->>'role'='none' and jsonb_array_length(j->'plans')=0$q$,'n=1'],
 ['and cannot tick','m2',$q$select set_onboarding_task_done('{t}','{tm}',true,3)$q$,'err:NOT_AUTHORISED'],
 ['active again','',$q$update employees set active=true where id='{em2}'$q$,'ok'],
 ['their access is suspended','',$q$update tenant_memberships set status='suspended' where tenant_id='{t}' and user_id='{m2}'$q$,'ok'],
 ['a suspended line manager is refused the read','m2',$q$select employee_onboarding('{t}')$q$,'err:NOT_AUTHORISED'],
 ['and the tick','m2',$q$select set_onboarding_task_done('{t}','{tm}',true,3)$q$,'err:NOT_AUTHORISED'],
 ['access restored','',$q$update tenant_memberships set status='active' where tenant_id='{t}' and user_id='{m2}'$q$,'ok'],
 ['the starter is marked inactive','',$q$update employees set active=false where id='{ew}'$q$,'ok'],
 ['an inactive starter gets nothing of their own','w',$q$select count(*) from (select employee_onboarding('{t}') j) s where j->'mine'='null'::jsonb$q$,'n=1'],
 ['and cannot tick','w',$q$select set_onboarding_task_done('{t}','{ts}',true,3)$q$,'err:NOT_AUTHORISED'],
 ['their line manager no longer sees them','m2',$q$select count(*) from (select employee_onboarding('{t}') j) s where jsonb_array_length(j->'plans')=1 and j->'plans'->0->>'employee_id'='{ew2}'$q$,'n=1'],
 ['the owner still sees every plan, marked inactive','u',$q$select count(*) from (select p from jsonb_array_elements(employee_onboarding('{t}')->'plans') p where p->>'employee_id'='{ew}') s where not (p->>'active')::boolean$q$,'n=1'],
 ['starter active again','',$q$update employees set active=true where id='{ew}'$q$,'ok'],
 ['the login is unlinked from the starter','',$q$update employees set user_id=null where id='{ew}'$q$,'ok'],
 ['an unlinked login gets nothing and cannot tick','w',$q$select set_onboarding_task_done('{t}','{ts}',true,3)$q$,'err:NOT_AUTHORISED'],
 ['a person marked inactive cannot be given a plan','',$q$update employees set active=false where id='{ed}'$q$,'ok'],
 ['refused','u',$q$select start_employee_onboarding('{t}','{ed}','{s}',true,array[4],'{rq8}')$q$,'err:STARTER_NO_PERSON'],
 ['the other business has no plans','',$q$select count(*) from employee_onboarding_plans where tenant_id='{t2}'$q$,'n=0'],
 ['three plans in all, one per person','',$q$select count(*) from (select employee_id from employee_onboarding_plans where tenant_id='{t}' group by 1 having count(*)=1) s$q$,'n=3']
 ];
begin
 ids := ids || jsonb_build_object('s', (current_date - 10)::text, 'today', current_date::text, 'y', (current_date - 1)::text, 'tom', (current_date + 1)::text, 'next', (current_date + 30)::text, 'toofar', (current_date + 800)::text);
 foreach spec slice 1 in array specs loop
  -- Ids the functions generated, picked up once they exist (first value kept): {pl} {pl2} plans, {ts} {tm} {th} {te} tasks, {rv1}..{rv3} review dates.
  execute 'reset role';
  select coalesce(jsonb_object_agg(z.k, z.id), '{}'::jsonb) || ids into ids from (
   select case p.employee_id when (ids->>'ew')::uuid then 'pl' else 'pl2' end k, p.id from employee_onboarding_plans p where p.employee_id in ((ids->>'ew')::uuid, (ids->>'ew2')::uuid)
   union all select case when t.title like 'Sign in to email%' then 'ts' when t.title like 'Welcome, introductions%' then 'tm' when t.title like 'Order and prepare%' then 'th' else 'te' end, t.id
    from employee_onboarding_tasks t join employee_onboarding_plans p on p.id = t.plan_id where p.employee_id = (ids->>'ew')::uuid
     and (t.title like 'Sign in to email%' or t.title like 'Welcome, introductions%' or t.title like 'Order and prepare%' or t.title like 'Send the contract%')
   union all select 'rv' || row_number() over (order by r.due_on), r.id from employee_probation_reviews r join employee_onboarding_plans p on p.id = r.plan_id where p.employee_id = (ids->>'ew')::uuid) z;
  q := spec[3];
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
