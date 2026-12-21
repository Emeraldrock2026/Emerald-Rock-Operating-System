-- Employment documents and policy acknowledgements (migration 0097): who may issue, read, open the file and acknowledge; versions, retries and fixed history.
-- Isolated fixtures only; the final RESULT exception rolls everything back, so no real data or files change. Expect fails={}.
-- Storage writes name only this script's own made-up file (bucket, exact name and fixture object id), never a whole bucket.
-- Run through the privileged database query tool; sandbox psql cannot execute these helpers.
-- Each check: label | user (blank = privileged) | SQL | ok, n=<count>, rows=<affected> or err:<text>. {a:<version>:<person>} becomes that assignment's id.
-- People: u owner, w and w2 employees, r resource manager, m employee-role line manager of ew2, ei inactive with no login, o owner of another business.
do $$
declare
 ids jsonb := '{"t":"00000000-0000-0000-0000-00000000c501","t2":"00000000-0000-0000-0000-00000000c502",
  "u":"10000000-0000-0000-0000-00000000c501","w":"10000000-0000-0000-0000-00000000c503","w2":"10000000-0000-0000-0000-00000000c504",
  "r":"10000000-0000-0000-0000-00000000c505","m":"10000000-0000-0000-0000-00000000c506","o":"10000000-0000-0000-0000-00000000c507",
  "eo":"20000000-0000-0000-0000-00000000c501","ew":"20000000-0000-0000-0000-00000000c503","ew2":"20000000-0000-0000-0000-00000000c504",
  "er":"20000000-0000-0000-0000-00000000c505","em":"20000000-0000-0000-0000-00000000c506","ei":"20000000-0000-0000-0000-00000000c50a","ex":"20000000-0000-0000-0000-00000000c507",
  "d1":"50000000-0000-0000-0000-00000000c501","d2":"50000000-0000-0000-0000-00000000c502","d3":"50000000-0000-0000-0000-00000000c503","d4":"50000000-0000-0000-0000-00000000c504","d5":"50000000-0000-0000-0000-00000000c505",
  "v1":"60000000-0000-0000-0000-00000000c501","v2":"60000000-0000-0000-0000-00000000c502","v3":"60000000-0000-0000-0000-00000000c503","v4":"60000000-0000-0000-0000-00000000c504","v5":"60000000-0000-0000-0000-00000000c505","v6":"60000000-0000-0000-0000-00000000c506",
  "q1":"70000000-0000-0000-0000-00000000c501","q2":"70000000-0000-0000-0000-00000000c502","q3":"70000000-0000-0000-0000-00000000c503","q4":"70000000-0000-0000-0000-00000000c504","q5":"70000000-0000-0000-0000-00000000c505","q9":"70000000-0000-0000-0000-00000000c509",
  "f1":"80000000-0000-0000-0000-00000000c501","f2":"80000000-0000-0000-0000-00000000c502","f3":"80000000-0000-0000-0000-00000000c503","f4":"80000000-0000-0000-0000-00000000c504","ob1":"90000000-0000-0000-0000-00000000c501"}';
 pdf text := $j$'{"mimetype":"application/pdf","size":2048}'$j$;
 spec text[]; k text; q text; n bigint; passes int := 0; fails text[] := '{}'; sr record;
 specs text[] := array[
 -- ===== set-up (privileged) =====
 ['setup tenants','',$q$insert into tenants(id,business_name,display_name,project_prefix,is_demo) values('{t}','HR docs SQL acceptance','HRD SQL','HDQ',true),('{t2}','HR docs SQL other','HRD other','HDO',true)$q$,'ok'],
 ['setup members','',$q$insert into tenant_memberships(tenant_id,user_id,email,role,status,commercial_access) values('{t}','{u}','owner@hdq.test','owner_admin','active',true),('{t}','{w}','emp@hdq.test','employee','active',false),('{t}','{w2}','emp2@hdq.test','employee','active',false),('{t}','{r}','rm@hdq.test','resource_manager','active',false),('{t}','{m}','lm@hdq.test','employee','active',false),('{t2}','{o}','owner@hdo.test','owner_admin','active',true)$q$,'ok'],
 ['setup people','',$q$insert into employees(id,tenant_id,full_name,user_id) values('{eo}','{t}','Doc Owner','{u}'),('{ew}','{t}','Doc Employee','{w}'),('{ew2}','{t}','Doc Employee Two','{w2}'),('{er}','{t}','Doc Planner','{r}'),('{em}','{t}','Doc Manager','{m}'),('{ei}','{t}','Doc Leaver',null),('{ex}','{t2}','Other Owner','{o}')$q$,'ok'],
 ['setup line manager','',$q$insert into line_managers(tenant_id,employee_id,manager_employee_id,approve_leave,approve_timesheets) values('{t}','{ew2}','{em}',true,true)$q$,'ok'],
 ['the leaver is inactive','',$q$update employees set active=false where id='{ei}' and tenant_id='{t}'$q$,'ok'],
 ['setup stored contracts and a payslip','',$q$insert into employee_documents(id,tenant_id,employee_id,kind,effective_on,period_start,period_end,storage_path,file_name,size_bytes) values('{f1}','{t}','{ew}','contract','2026-01-01',null,null,'{t}/{ew}/contract/{f1}.pdf','c1.pdf',2048),('{f2}','{t}','{er}','contract','2026-01-01',null,null,'{t}/{er}/contract/{f2}.pdf','c2.pdf',2048),('{f3}','{t}','{ew}','payslip',null,'2026-11-01','2026-11-30','{t}/{ew}/payslip/{f3}.pdf','p.pdf',2048),('{f4}','{t}','{ew}','contract','2026-06-01',null,null,'{t}/{ew}/contract/{f4}.pdf','c4.pdf',2048)$q$,'ok'],

 -- ===== private storage: only an Owner/Admin of that business uploads =====
 ['employee cannot upload','w',$q$insert into storage.objects(bucket_id,name,metadata) values('hr-documents','{t}/{d1}/{v1}.pdf',{pdf})$q$,'err:row-level security'],
 ['resource manager cannot upload','r',$q$insert into storage.objects(bucket_id,name,metadata) values('hr-documents','{t}/{d1}/{v1}.pdf',{pdf})$q$,'err:row-level security'],
 ['line manager cannot upload','m',$q$insert into storage.objects(bucket_id,name,metadata) values('hr-documents','{t}/{d1}/{v1}.pdf',{pdf})$q$,'err:row-level security'],
 ['other business owner cannot upload here','o',$q$insert into storage.objects(bucket_id,name,metadata) values('hr-documents','{t}/{d1}/{v1}.pdf',{pdf})$q$,'err:row-level security'],
 ['owner cannot upload into another business','u',$q$insert into storage.objects(bucket_id,name,metadata) values('hr-documents','{t2}/{d1}/{v1}.pdf',{pdf})$q$,'err:row-level security'],
 ['owner cannot upload to a made-up path','u',$q$insert into storage.objects(bucket_id,name,metadata) values('hr-documents','{t}/{d1}/{v1}.exe',{pdf})$q$,'err:row-level security'],
 ['owner uploads the policy file','u',$q$insert into storage.objects(id,bucket_id,name,metadata) values('{ob1}','hr-documents','{t}/{d1}/{v1}.pdf',{pdf})$q$,'ok'],
 ['nobody else can read the unissued file','w',$q$select count(*) from storage.objects where bucket_id='hr-documents'$q$,'n=0'],

 -- ===== issuing: Owner/Admin only, chosen active people only =====
 ['employee cannot issue','w',$q$select issue_hr_document('{t}','{q1}','{d1}','{v1}','policy','Doc policy','v1.0','p.pdf',null,'{fut}','{fut2}',array['{ew}']::uuid[],0)$q$,'err:NOT_AUTHORISED'],
 ['resource manager cannot issue','r',$q$select issue_hr_document('{t}','{q1}','{d1}','{v1}','policy','Doc policy','v1.0','p.pdf',null,'{fut}','{fut2}',array['{ew}']::uuid[],0)$q$,'err:NOT_AUTHORISED'],
 ['line manager cannot issue','m',$q$select issue_hr_document('{t}','{q1}','{d1}','{v1}','policy','Doc policy','v1.0','p.pdf',null,'{fut}','{fut2}',array['{ew2}']::uuid[],0)$q$,'err:NOT_AUTHORISED'],
 ['other business owner cannot issue here','o',$q$select issue_hr_document('{t}','{q1}','{d1}','{v1}','policy','Doc policy','v1.0','p.pdf',null,'{fut}','{fut2}',array['{ew}']::uuid[],0)$q$,'err:NOT_AUTHORISED'],
 ['signed-out callers are refused','anon',$q$select issue_hr_document('{t}','{q1}','{d1}','{v1}','policy','Doc policy','v1.0','p.pdf',null,null,null,array['{ew}']::uuid[],0)$q$,'err:permission denied'],
 ['no recipients is refused','u',$q$select issue_hr_document('{t}','{q1}','{d1}','{v1}','policy','Doc policy','v1.0','p.pdf',null,null,null,array[]::uuid[],0)$q$,'err:HRDOC_NO_RECIPIENTS'],
 ['an inactive recipient is refused','u',$q$select issue_hr_document('{t}','{q1}','{d1}','{v1}','policy','Doc policy','v1.0','p.pdf',null,null,null,array['{ew}','{ei}']::uuid[],0)$q$,'err:HRDOC_RECIPIENT'],
 ['a recipient from another business is refused','u',$q$select issue_hr_document('{t}','{q1}','{d1}','{v1}','policy','Doc policy','v1.0','p.pdf',null,null,null,array['{ew}','{ex}']::uuid[],0)$q$,'err:HRDOC_RECIPIENT'],
 ['a repeated recipient is refused','u',$q$select issue_hr_document('{t}','{q1}','{d1}','{v1}','policy','Doc policy','v1.0','p.pdf',null,null,null,array['{ew}','{ew}']::uuid[],0)$q$,'err:HRDOC_INVALID'],
 ['an acknowledge-by date in the past is refused','u',$q$select issue_hr_document('{t}','{q1}','{d1}','{v1}','policy','Doc policy','v1.0','p.pdf',null,'{past}',null,array['{ew}']::uuid[],0)$q$,'err:HRDOC_BAD_DATES'],
 ['an unknown kind is refused','u',$q$select issue_hr_document('{t}','{q1}','{d1}','{v1}','memo','Doc policy','v1.0','p.pdf',null,null,null,array['{ew}']::uuid[],0)$q$,'err:HRDOC_INVALID'],
 ['a blank title is refused','u',$q$select issue_hr_document('{t}','{q1}','{d1}','{v1}','policy','  ','v1.0','p.pdf',null,null,null,array['{ew}']::uuid[],0)$q$,'err:HRDOC_INVALID'],
 ['issuing without an uploaded file is refused','u',$q$select issue_hr_document('{t}','{q9}','{d4}','{v6}','policy','No file','v1','p.pdf',null,null,null,array['{ew}']::uuid[],0)$q$,'err:UPLOAD_MISSING'],
 ['nothing was saved by the refusals','',$q$select (select count(*) from hr_documents where tenant_id in('{t}','{t2}'))+(select count(*) from hr_document_versions where tenant_id in('{t}','{t2}'))+(select count(*) from hr_document_assignments where tenant_id in('{t}','{t2}'))$q$,'n=0'],
 ['owner issues the policy to two chosen people','u',$q$select issue_hr_document('{t}','{q1}','{d1}','{v1}','policy','Doc policy','v1.0','p.pdf',null,'{fut}','{fut2}',array['{ew}','{ew2}']::uuid[],0)$q$,'ok'],
 ['a retry with the same request changes nothing','u',$q$select issue_hr_document('{t}','{q1}','{d1}','{v1}','policy','Doc policy','v1.0','p.pdf',null,'{fut}','{fut2}',array['{ew}','{ew2}']::uuid[],0)$q$,'ok'],
 ['one version and two assignments after the retry','',$q$select (select count(*) from hr_document_versions where tenant_id in('{t}','{t2}'))*10+(select count(*) from hr_document_assignments where tenant_id in('{t}','{t2}'))$q$,'n=12'],
 ['nobody is acknowledged automatically','',$q$select count(*) from hr_document_assignments where tenant_id='{t}' and acknowledged_at is not null$q$,'n=0'],
 ['a request cannot be reused for another version','u',$q$select issue_hr_document('{t}','{q1}','{d1}','{v2}','policy','Doc policy','v2.0','p.pdf',null,null,null,array['{ew}']::uuid[],1)$q$,'err:HRDOC_INVALID'],
 ['an issued file cannot be uploaded again','u',$q$insert into storage.objects(bucket_id,name,metadata) values('hr-documents','{t}/{d1}/{v1}.pdf',{pdf})$q$,'err:'],
 ['an issued file cannot be overwritten','u',$q$update storage.objects set metadata='{}' where bucket_id='hr-documents' and name='{t}/{d1}/{v1}.pdf' and id='{ob1}'$q$,'rows=0'],
 ['an issued file cannot be removed directly (and there is no delete rule for the storage service)','u',$q$delete from storage.objects where bucket_id='hr-documents' and name='{t}/{d1}/{v1}.pdf' and id='{ob1}'$q$,'err:Direct deletion'],

 -- ===== reading: the register for Owner/Admins, own documents for the person =====
 ['tables are not readable directly by staff','w',$q$select count(*) from hr_document_assignments$q$,'err:permission denied'],
 ['tables are not readable directly by owners','u',$q$select count(*) from hr_document_versions$q$,'err:permission denied'],
 ['owner reads the register','u',$q$select jsonb_array_length(hr_document_register('{t}')->'assignments')$q$,'n=2'],
 ['employee cannot read the register','w',$q$select hr_document_register('{t}')$q$,'err:NOT_AUTHORISED'],
 ['resource manager cannot read the register','r',$q$select hr_document_register('{t}')$q$,'err:NOT_AUTHORISED'],
 ['line manager cannot read the register','m',$q$select hr_document_register('{t}')$q$,'err:NOT_AUTHORISED'],
 ['other business cannot read the register','o',$q$select hr_document_register('{t}')$q$,'err:NOT_AUTHORISED'],
 ['owner cannot read another business register','u',$q$select hr_document_register('{t2}')$q$,'err:NOT_AUTHORISED'],
 ['signed-out callers cannot read the register','anon',$q$select hr_document_register('{t}')$q$,'err:permission denied'],
 ['employee reads own issued documents','w',$q$select jsonb_array_length(employee_hr_documents('{t}','{ew}')->'items')$q$,'n=1'],
 ['owner reads a person''s issued documents','u',$q$select jsonb_array_length(employee_hr_documents('{t}','{ew}')->'items')$q$,'n=1'],
 ['colleague cannot read them','w',$q$select employee_hr_documents('{t}','{ew2}')$q$,'err:NOT_AUTHORISED'],
 ['line manager cannot read a direct report''s','m',$q$select employee_hr_documents('{t}','{ew2}')$q$,'err:NOT_AUTHORISED'],
 ['resource manager cannot read them','r',$q$select employee_hr_documents('{t}','{ew}')$q$,'err:NOT_AUTHORISED'],
 ['other business cannot read them','o',$q$select employee_hr_documents('{t}','{ew}')$q$,'err:NOT_AUTHORISED'],
 ['owner cannot read another business person through this business','u',$q$select employee_hr_documents('{t}','{ex}')$q$,'err:NOT_AUTHORISED'],
 ['an unassigned person has an empty list','r',$q$select jsonb_array_length(employee_hr_documents('{t}','{er}')->'items')$q$,'n=0'],
 ['assigned person can open the file','w',$q$select count(*) from storage.objects where bucket_id='hr-documents'$q$,'n=1'],
 ['owner can open the file','u',$q$select count(*) from storage.objects where bucket_id='hr-documents'$q$,'n=1'],
 ['resource manager cannot open the file','r',$q$select count(*) from storage.objects where bucket_id='hr-documents'$q$,'n=0'],
 ['line manager of an assigned person cannot open the file','m',$q$select count(*) from storage.objects where bucket_id='hr-documents'$q$,'n=0'],
 ['other business cannot open the file','o',$q$select count(*) from storage.objects where bucket_id='hr-documents'$q$,'n=0'],
 ['signed-out callers cannot open the file','anon',$q$select count(*) from storage.objects where bucket_id='hr-documents'$q$,'n=0'],

 -- ===== acknowledging: only the person, only that exact version, once =====
 ['colleague cannot acknowledge for someone else','w2',$q$select acknowledge_hr_document('{t}','{a:{v1}:{ew}}','{v1}')$q$,'err:NOT_AUTHORISED'],
 ['owner cannot acknowledge for someone else','u',$q$select acknowledge_hr_document('{t}','{a:{v1}:{ew}}','{v1}')$q$,'err:NOT_AUTHORISED'],
 ['line manager cannot acknowledge for a direct report','m',$q$select acknowledge_hr_document('{t}','{a:{v1}:{ew2}}','{v1}')$q$,'err:NOT_AUTHORISED'],
 ['other business cannot acknowledge','o',$q$select acknowledge_hr_document('{t2}','{a:{v1}:{ew}}','{v1}')$q$,'err:NOT_AUTHORISED'],
 ['signed-out callers cannot acknowledge','anon',$q$select acknowledge_hr_document('{t}','{a:{v1}:{ew}}','{v1}')$q$,'err:permission denied'],
 ['a different version than the one issued is refused','w',$q$select acknowledge_hr_document('{t}','{a:{v1}:{ew}}','{v2}')$q$,'err:HRDOC_SUPERSEDED'],
 ['employee acknowledges own document','w',$q$select acknowledge_hr_document('{t}','{a:{v1}:{ew}}','{v1}')$q$,'ok'],
 ['acknowledging again changes nothing','w',$q$select acknowledge_hr_document('{t}','{a:{v1}:{ew}}','{v1}')$q$,'ok'],
 ['it is recorded once against the person''s own login','',$q$select count(*) from hr_document_assignments where acknowledged_by='{w}' and employee_id='{ew}' and acknowledged_at is not null$q$,'n=1'],
 ['the other person is still pending','',$q$select count(*) from hr_document_assignments where employee_id='{ew2}' and acknowledged_at is null$q$,'n=1'],

 -- ===== history is fixed, even for privileged edits =====
 ['a version cannot be edited','',$q$update hr_document_versions set version_label='x' where id='{v1}' and tenant_id='{t}'$q$,'err:HRDOC_HISTORY_FIXED'],
 ['a version cannot be removed','',$q$delete from hr_document_versions where id='{v1}' and tenant_id='{t}'$q$,'err:HRDOC_HISTORY_FIXED'],
 ['a document cannot be renamed','',$q$update hr_documents set title='x' where id='{d1}' and tenant_id='{t}'$q$,'err:HRDOC_HISTORY_FIXED'],
 ['an acknowledgement cannot be cleared','',$q$update hr_document_assignments set acknowledged_at=null, acknowledged_by=null where version_id='{v1}' and employee_id='{ew}' and tenant_id='{t}'$q$,'err:HRDOC_HISTORY_FIXED'],
 ['an acknowledgement cannot be re-dated','',$q$update hr_document_assignments set acknowledged_at=now() where version_id='{v1}' and employee_id='{ew}' and tenant_id='{t}'$q$,'err:HRDOC_HISTORY_FIXED'],
 ['an assignment cannot be removed','',$q$delete from hr_document_assignments where version_id='{v1}' and tenant_id='{t}'$q$,'err:HRDOC_HISTORY_FIXED'],

 -- ===== a new version: stale and duplicate refused, fresh acknowledgement needed =====
 ['a stale new version is refused','u',$q$select issue_hr_document('{t}','{q2}','{d1}','{v2}','policy','Doc policy','v2.0','p.pdf',null,null,null,array['{ew}']::uuid[],0)$q$,'err:STALE_RECORD'],
 ['the same version label again is refused','u',$q$select issue_hr_document('{t}','{q2}','{d1}','{v2}','policy','Doc policy',' V1.0 ','p.pdf',null,null,null,array['{ew}']::uuid[],1)$q$,'err:HRDOC_VERSION_EXISTS'],
 ['owner uploads version two','u',$q$insert into storage.objects(bucket_id,name,metadata) values('hr-documents','{t}/{d1}/{v2}.pdf',{pdf})$q$,'ok'],
 ['owner issues version two to three people','u',$q$select issue_hr_document('{t}','{q2}','{d1}','{v2}','policy','Doc policy','v2.0','p2.pdf',null,null,null,array['{ew}','{ew2}','{em}']::uuid[],1)$q$,'ok'],
 ['a retry of version two changes nothing','u',$q$select issue_hr_document('{t}','{q2}','{d1}','{v2}','policy','Doc policy','v2.0','p2.pdf',null,null,null,array['{ew}','{ew2}','{em}']::uuid[],1)$q$,'ok'],
 ['two versions, five assignments','',$q$select (select count(*) from hr_document_versions where tenant_id in('{t}','{t2}'))*10+(select count(*) from hr_document_assignments where tenant_id in('{t}','{t2}'))$q$,'n=25'],
 ['the earlier acknowledgement is kept','',$q$select count(*) from hr_document_assignments where version_id='{v1}' and employee_id='{ew}' and acknowledged_at is not null$q$,'n=1'],
 ['the new version needs a fresh acknowledgement','',$q$select count(*) from hr_document_assignments where version_id='{v2}' and acknowledged_at is null$q$,'n=3'],
 ['the old version can no longer be acknowledged','w2',$q$select acknowledge_hr_document('{t}','{a:{v1}:{ew2}}','{v1}')$q$,'err:HRDOC_SUPERSEDED'],
 ['the person sees both versions, one marked current','w',$q$select count(*) from jsonb_array_elements(employee_hr_documents('{t}','{ew}')->'items') x where (x->>'latest')::boolean$q$,'n=1'],
 ['and can still open both files','w',$q$select count(*) from storage.objects where bucket_id='hr-documents'$q$,'n=2'],
 ['a person on version two only opens that file','m',$q$select count(*) from storage.objects where bucket_id='hr-documents'$q$,'n=1'],
 ['employee acknowledges version two','w',$q$select acknowledge_hr_document('{t}','{a:{v2}:{ew}}','{v2}')$q$,'ok'],

 -- ===== adding people to the current version =====
 ['employee cannot add recipients','w',$q$select add_hr_document_recipients('{t}','{v2}',array['{er}']::uuid[])$q$,'err:NOT_AUTHORISED'],
 ['recipients cannot be added to an older version','u',$q$select add_hr_document_recipients('{t}','{v1}',array['{er}']::uuid[])$q$,'err:HRDOC_SUPERSEDED'],
 ['an inactive person cannot be added','u',$q$select add_hr_document_recipients('{t}','{v2}',array['{ei}']::uuid[])$q$,'err:HRDOC_RECIPIENT'],
 ['owner adds one more person','u',$q$select add_hr_document_recipients('{t}','{v2}',array['{er}','{ew}']::uuid[])$q$,'n=1'],
 ['adding them again changes nothing','u',$q$select add_hr_document_recipients('{t}','{v2}',array['{er}','{ew}']::uuid[])$q$,'n=0'],
 ['the existing acknowledgement was untouched','',$q$select count(*) from hr_document_assignments where version_id='{v2}' and employee_id='{ew}' and acknowledged_at is not null$q$,'n=1'],

 -- ===== inactive people and suspended members lose access =====
 ['an assigned person becomes inactive','',$q$update employees set active=false where id='{ew2}' and tenant_id='{t}'$q$,'ok'],
 ['inactive person cannot list documents','w2',$q$select employee_hr_documents('{t}','{ew2}')$q$,'err:NOT_AUTHORISED'],
 ['inactive person cannot open files','w2',$q$select count(*) from storage.objects where bucket_id='hr-documents'$q$,'n=0'],
 ['inactive person cannot acknowledge','w2',$q$select acknowledge_hr_document('{t}','{a:{v2}:{ew2}}','{v2}')$q$,'err:NOT_AUTHORISED'],
 ['a membership is suspended','',$q$update tenant_memberships set status='suspended' where tenant_id='{t}' and user_id='{m}'$q$,'ok'],
 ['suspended member cannot list documents','m',$q$select employee_hr_documents('{t}','{em}')$q$,'err:NOT_AUTHORISED'],
 ['suspended member cannot open files','m',$q$select count(*) from storage.objects where bucket_id='hr-documents'$q$,'n=0'],
 ['suspended member cannot acknowledge','m',$q$select acknowledge_hr_document('{t}','{a:{v2}:{em}}','{v2}')$q$,'err:NOT_AUTHORISED'],

 -- ===== contracts: one person, their own stored contract, never in bulk =====
 ['a contract cannot go to two people','u',$q$select issue_hr_document('{t}','{q3}','{d2}','{v3}','contract','Contract of employment','2026','',  '{f1}',null,null,array['{ew}','{er}']::uuid[],0)$q$,'err:HRDOC_CONTRACT_ONE'],
 ['someone else''s stored contract is refused','u',$q$select issue_hr_document('{t}','{q3}','{d2}','{v3}','contract','Contract of employment','2026','','{f2}',null,null,array['{ew}']::uuid[],0)$q$,'err:HRDOC_CONTRACT_FILE'],
 ['a payslip is not a contract','u',$q$select issue_hr_document('{t}','{q3}','{d2}','{v3}','contract','Contract of employment','2026','','{f3}',null,null,array['{ew}']::uuid[],0)$q$,'err:HRDOC_CONTRACT_FILE'],
 ['a contract needs a stored contract','u',$q$select issue_hr_document('{t}','{q3}','{d2}','{v3}','contract','Contract of employment','2026','',null,null,null,array['{ew}']::uuid[],0)$q$,'err:HRDOC_CONTRACT_FILE'],
 ['a policy cannot use a stored contract','u',$q$select issue_hr_document('{t}','{q9}','{d4}','{v6}','policy','Sneaky','v1','','{f1}',null,null,array['{ew}','{er}']::uuid[],0)$q$,'err:HRDOC_INVALID'],
 ['owner issues the contract to its person','u',$q$select issue_hr_document('{t}','{q3}','{d2}','{v3}','contract','Contract of employment','2026','','{f1}','{fut}',null,array['{ew}']::uuid[],0)$q$,'ok'],
 ['the same stored contract cannot be issued twice','u',$q$select issue_hr_document('{t}','{q9}','{d5}','{v6}','contract','Contract again','2026','','{f1}',null,null,array['{ew}']::uuid[],0)$q$,'err:HRDOC_CONTRACT_USED'],
 ['nobody can be added to a contract','u',$q$select add_hr_document_recipients('{t}','{v3}',array['{er}']::uuid[])$q$,'err:HRDOC_CONTRACT_ONE'],
 ['a contract version cannot go to a different person','u',$q$select issue_hr_document('{t}','{q4}','{d2}','{v4}','contract','Contract of employment','2026 rev','','{f2}',null,null,array['{er}']::uuid[],1)$q$,'err:HRDOC_CONTRACT_ONE'],
 ['existing contracts and payslips are untouched','',$q$select count(*) from employee_documents where tenant_id='{t}' and voided_at is null and file_name in('c1.pdf','c2.pdf','p.pdf','c4.pdf')$q$,'n=4'],
 ['employee acknowledges their contract','w',$q$select acknowledge_hr_document('{t}','{a:{v3}:{ew}}','{v3}')$q$,'ok'],
 ['the contract is not in anyone else''s list','r',$q$select count(*) from jsonb_array_elements(employee_hr_documents('{t}','{er}')->'items') x where x->>'kind'='contract'$q$,'n=0'],
 ['owner issues a revised contract','u',$q$select issue_hr_document('{t}','{q4}','{d2}','{v4}','contract','Contract of employment','2026 rev','','{f4}',null,null,array['{ew}']::uuid[],1)$q$,'ok'],
 ['the stored contract is then withdrawn','u',$q$select void_employee_document('{t}','{f4}','test')$q$,'ok'],
 ['a withdrawn contract cannot be acknowledged','w',$q$select acknowledge_hr_document('{t}','{a:{v4}:{ew}}','{v4}')$q$,'err:HRDOC_WITHDRAWN'],
 ['and has no file to open','w',$q$select count(*) from jsonb_array_elements(employee_hr_documents('{t}','{ew}')->'items') x where x->>'path' is null$q$,'n=1'],

 -- ===== the other business is separate =====
 ['other owner uploads their own policy','o',$q$insert into storage.objects(bucket_id,name,metadata) values('hr-documents','{t2}/{d3}/{v5}.pdf',{pdf})$q$,'ok'],
 ['other owner issues it','o',$q$select issue_hr_document('{t2}','{q5}','{d3}','{v5}','handbook','Other handbook','1','h.pdf',null,null,null,array['{ex}']::uuid[],0)$q$,'ok'],
 ['other owner cannot add a version to this business''s document','o',$q$select issue_hr_document('{t2}','{q9}','{d1}','{v6}','policy','Doc policy','v9','p.pdf',null,null,null,array['{ex}']::uuid[],2)$q$,'err:NOT_AUTHORISED'],
 ['other owner cannot add people to this business''s version','o',$q$select add_hr_document_recipients('{t2}','{v2}',array['{ex}']::uuid[])$q$,'err:NOT_AUTHORISED'],
 ['other owner sees only their own register','o',$q$select jsonb_array_length(hr_document_register('{t2}')->'assignments')$q$,'n=1'],
 ['this register holds nothing from the other business','u',$q$select count(*) from (select hr_document_register('{t}')::text j) s where j like '%Other%'$q$,'n=0'],
 ['owner opens only this business''s files','u',$q$select count(*) from storage.objects where bucket_id='hr-documents'$q$,'n=2']
 ];
begin
 ids := ids || jsonb_build_object('fut', (current_date + 20)::text, 'fut2', (current_date + 200)::text, 'past', (current_date - 2)::text);
 foreach spec slice 1 in array specs loop
  q := replace(spec[3], '{pdf}', pdf);
  for k in select jsonb_object_keys(ids) loop q := replace(q, '{' || k || '}', ids->>k); end loop;
  begin
   execute 'reset role';
   perform set_config('request.jwt.claims','',true);
   for sr in select a.version_id, a.employee_id, a.id from hr_document_assignments a where a.tenant_id in ((ids->>'t')::uuid, (ids->>'t2')::uuid) loop
    q := replace(q, '{a:' || sr.version_id || ':' || sr.employee_id || '}', sr.id::text);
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
