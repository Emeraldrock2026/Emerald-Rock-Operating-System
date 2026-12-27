"""Our Space (company updates, events, recognition) and Knowledge Forums, checked in private local PostgreSQL only.
Made-up businesses and people; nothing here connects to the app's database or any outside service."""
import pathlib,sys
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import Checks,fresh,must,ROOT
MIG=[str(f.relative_to(ROOT)) for f in sorted((ROOT/'drizzle/migrations').glob('*.sql')) if int(f.name[:4])>115 and 'our_space' not in f.name]
applied=sorted((ROOT/'drizzle/migrations').glob('*our_space*.sql'))
FEATURE=str(applied[0].relative_to(ROOT)) if applied else 'docs/our-space/proposed/our_space.sql'
ROLLBACK='docs/our-space/rollback/our_space_rollback.sql'
FINGER="""select md5(string_agg(x, ';' order by x)) from (
 select 'trg:'||tgrelid::regclass||':'||tgname||':'||tgenabled::text||':'||tgtype::text x from pg_trigger where not tgisinternal
 union all select 'fn:'||p.oid::regprocedure||':'||md5(p.prosrc)||':'||coalesce(p.proacl::text,'') from pg_proc p where p.pronamespace='public'::regnamespace
 union all select 'pol:'||polrelid::regclass||':'||polname||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'') from pg_policy
 union all select 'tbl:'||c.oid::regclass||':'||c.relrowsecurity::text||':'||coalesce(c.relacl::text,'') from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r'
 union all select 'col:'||attrelid::regclass||':'||attname||':'||atttypid::regtype||':'||attnotnull::text from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relnamespace='public'::regnamespace and c.relkind='r' and attnum>0 and not attisdropped
 union all select 'con:'||conrelid::regclass||':'||conname||':'||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace) s"""
u=lambda n:f'10000000-0000-0000-0000-0000007d{n:04d}'
OWNER,ADMIN2,RM,ANNA,BEN,NOPERSON,INVITED,OWNER_B,PLAT=[u(i) for i in range(1,10)]
db=fresh('erc_our_space',*MIG); c=Checks(db)
people=[(OWNER,'founder','owner_admin'),(ADMIN2,'admin2','owner_admin'),(RM,'rm','resource_manager'),(ANNA,'anna','employee'),(BEN,'ben','employee')]
allu=people+[(NOPERSON,'noperson','employee'),(INVITED,'invited','employee'),(OWNER_B,'ownerb','owner_admin'),(PLAT,'plat','')]
must(db,"insert into auth.users(id,email) values "+",".join(f"('{i}','{n}@zz-os.test')" for i,n,_ in allu)+f" on conflict do nothing; insert into platform_admins(user_id,email) values('{PLAT}','plat@zz-os.test') on conflict do nothing")
A=must(db,"insert into tenants(business_name,display_name,project_prefix) values('ZZ Space A Ltd','ZZ Space A','ZSA') returning id")
B=must(db,"insert into tenants(business_name,display_name,project_prefix) values('ZZ Space B Ltd','ZZ Space B','ZSB') returning id")
must(db,f"""insert into tenant_memberships(tenant_id,user_id,email,role,status) values {",".join(f"('{A}','{i}','{n}@zz-os.test','{r}','active')" for i,n,r in people)},
 ('{A}','{NOPERSON}','noperson@zz-os.test','employee','active'),('{A}','{INVITED}','invited@zz-os.test','employee','invited'),('{B}','{OWNER_B}','ownerb@zz-os.test','owner_admin','active');
insert into employees(tenant_id,full_name,job_title,user_id) values {",".join(f"('{A}','ZZ {n.title()}','Planner','{i}')" for i,n,_ in people)},('{A}','ZZ Invited','Planner','{INVITED}'),('{B}','ZZ Ownerb','Director','{OWNER_B}');
update tenants set owner_user_id='{OWNER}' where id='{A}'; update tenants set owner_user_id='{OWNER_B}' where id='{B}';""")
emp=lambda i,t=A:must(db,f"select id from employees where tenant_id='{t}' and user_id='{i}'")
E={k:emp(v) for k,v in dict(founder=OWNER,anna=ANNA,ben=BEN,rm=RM).items()}; EB=emp(OWNER_B,B)
before=must(db,FINGER); audit0=must(db,"select count(*) from audit_log")
must(db,file=str(ROOT/FEATURE),one=True)
T="('space_posts','space_events','forum_topics','forum_replies')"
c.check('the change adds four tables, five functions, sixteen access rules and five triggers, and nothing else','',
 f"select (select count(*) from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname in {T})||'/'||(select count(*) from pg_proc where pronamespace='public'::regnamespace and proname in ('space_founder','space_colleagues','space_stamp','forum_reply_tally','space_can_publish'))||'/'||(select count(*) from pg_policy where polrelid::regclass::text in {T})||'/'||(select count(*) from pg_trigger where not tgisinternal and tgrelid::regclass::text in {T})",'4/5/16/5')
c.check('every new table has row rules switched on','',f"select count(*) from pg_class where relnamespace='public'::regnamespace and relname in {T} and relrowsecurity",'4')
c.check('signed-out visitors hold no rights on the new tables or functions','',f"select count(*) from (select has_table_privilege('anon','public.'||t,'select') x from unnest(array['space_posts','space_events','forum_topics','forum_replies']) t union all select has_function_privilege('anon',f,'execute') from unnest(array['public.space_founder(uuid)','public.space_colleagues(uuid)','public.space_can_publish(uuid,text)','public.space_stamp()','public.forum_reply_tally()']) f) s where x",'0')
c.check('every existing rule, table and function is untouched','',FINGER.replace(") s",f") s where x !~ '(space_posts|space_events|forum_topics|forum_replies|space_founder|space_colleagues|space_stamp|forum_reply_tally|space_can_publish)'"),before)

# ---- founder's note
post=lambda t,kind,title='ZZ title',extra_c='',extra_v='',who=None: f"insert into space_posts(tenant_id,kind,title,body,author_user_id{extra_c}) values('{t}','{kind}','{title}','ZZ body','{who or '00000000-0000-0000-0000-000000000000'}'{extra_v}) returning author_name"
c.check('the recorded owner publishes the founder note, signed with their own person record',OWNER,post(A,'founder_note',who=OWNER),'ZZ Founder')
c.check('another Owner/Admin cannot publish a founder note',ADMIN2,post(A,'founder_note',who=ADMIN2),'err:row-level security')
c.check('nor by claiming to be the founder',ADMIN2,post(A,'founder_note',who=OWNER),'err:row-level security')
c.check('a Resource Manager cannot',RM,post(A,'founder_note',who=RM),'err:row-level security')
c.check('an employee cannot',ANNA,post(A,'founder_note',who=ANNA),'err:row-level security')
c.check("another business's owner cannot publish one here",OWNER_B,post(A,'founder_note',who=OWNER_B),'err:')
c.check('a platform administrator with no membership cannot',PLAT,post(A,'founder_note',who=PLAT),'err:')
c.check('signed-out visitors cannot','anon',post(A,'founder_note'),'err:permission denied')
c.check("the other business's owner is the founder there, not here",OWNER_B,f"select space_founder('{B}')::text||space_founder('{A}')::text",'truefalse')
c.check('founder status is answered true or false, never empty',PLAT,f"select space_founder('{A}') is not null",'t')
c.check("another Owner/Admin cannot edit the founder's note",ADMIN2,"update space_posts set body='ZZ hack' where kind='founder_note' returning 1",'')
c.check("nor remove it",ADMIN2,"delete from space_posts where kind='founder_note' returning 1",'')
c.check('the founder edits it, and it is marked as edited',OWNER,"update space_posts set body='ZZ new words' where kind='founder_note' returning version||':'||(edited_at is not null)",'2:true')
must(db,f"update tenant_memberships set role='employee' where tenant_id='{A}' and user_id='{OWNER}'")
c.check('an owner who is no longer an Owner/Admin loses the founder voice',OWNER,post(A,'founder_note',who=OWNER),'err:row-level security')
must(db,f"update tenant_memberships set role='owner_admin' where tenant_id='{A}' and user_id='{OWNER}'")

# ---- news, achievements, project and community updates
for kind in ('news','achievement','project','community'):
    c.check(f'an Owner/Admin publishes a {kind} update',ADMIN2,post(A,kind,who=ADMIN2),'ZZ Admin2')
c.check('a Resource Manager publishes news',RM,post(A,'news','ZZ rm news',who=RM),'ZZ Rm')
c.check('an employee cannot publish news',ANNA,post(A,'news',who=ANNA),'err:row-level security')
c.check('naming someone else as author is ignored: the real author is recorded',RM,post(A,'news','ZZ spoof',who=ADMIN2)+"||':'||(author_user_id='"+RM+"')",'ZZ Rm:true')
c.check('… (tidied away)',RM,"delete from space_posts where title='ZZ spoof' returning 1",'1')
c.check('an unknown kind is refused',ADMIN2,post(A,'advert',who=ADMIN2),'err:')
c.check('an empty title is refused',ADMIN2,post(A,'news','   ',who=ADMIN2),'err:')
c.check('a manager edits another manager\'s news',ADMIN2,"update space_posts set title='ZZ rm news edited' where title='ZZ rm news' returning author_name",'ZZ Rm')
c.check('an employee\'s edit of news changes nothing',ANNA,"update space_posts set title='ZZ hack' where kind='news' returning 1",'')
c.check('an update cannot be turned into a founder note',ADMIN2,"update space_posts set kind='founder_note' where title='ZZ rm news edited'",'err:')
c.check('nor moved to another business',ADMIN2,f"update space_posts set tenant_id='{B}' where title='ZZ rm news edited'",'err:')
c.check('the author and date cannot be rewritten',ADMIN2,f"update space_posts set author_name='ZZ Fake', author_user_id='{ADMIN2}', created_at='2020-01-01' where title='ZZ rm news edited' returning author_name||':'||(created_at>'2026-01-01')",'ZZ Rm:true')
c.check('an employee cannot remove news',ANNA,"delete from space_posts where kind='news' returning 1",'')
c.check('a manager removes news',RM,"delete from space_posts where title='ZZ rm news edited' returning 1",'1')

# ---- recognition
rec=lambda who,e,t=A,title='ZZ thanks': post(t,'recognition',title,',recognised_employee_id',f",'{e}'",who)
c.check('an employee recognises a colleague; the name comes from the database',ANNA,rec(ANNA,E['ben'])+"||'>'||recognised_name",'ZZ Anna>ZZ Ben')
c.check('nobody can recognise themselves',ANNA,rec(ANNA,E['anna']),'err:SPACE_SELF_RECOGNITION')
c.check("a person from another business cannot be recognised here",ANNA,rec(ANNA,EB),'err:')
c.check('recognition needs a person',ANNA,post(A,'recognition',who=ANNA),'err:')
c.check('news cannot name a recognised person',ADMIN2,post(A,'news','ZZ x',',recognised_employee_id',f",'{E['ben']}'",ADMIN2),'err:')
c.check('a colleague cannot edit someone else\'s recognition',BEN,"update space_posts set body='ZZ hack' where kind='recognition' returning 1",'')
c.check('a manager cannot reword someone else\'s recognition',ADMIN2,"update space_posts set body='ZZ hack' where kind='recognition' returning 1",'')
c.check('the author edits their own',ANNA,"update space_posts set body='ZZ kinder' where kind='recognition' returning version",'2')
c.check('the recognised person cannot be swapped',ANNA,f"update space_posts set recognised_employee_id='{E['rm']}' where kind='recognition'",'err:SPACE_IMMUTABLE')
c.check('a colleague cannot remove it',BEN,"delete from space_posts where kind='recognition' returning 1",'')
c.check('a manager can remove recognition (moderation)',RM,"delete from space_posts where kind='recognition' returning 1",'1')
c.check('an author removes their own recognition',BEN,f"with n as ({rec(BEN,E['anna'],title='ZZ mine')}) select count(*) from n",'1')
c.check('… and it is gone',BEN,"delete from space_posts where title='ZZ mine' returning 1",'1')
c.check('a member with no person record cannot post under a blank name',NOPERSON,rec(NOPERSON,E['ben']),'err:SPACE_NO_PERSON')
c.check('an invited person who has not joined cannot post',INVITED,rec(INVITED,E['ben']),'err:row-level security')
c.check('colleague names for recognition are for staff of the business',ANNA,f"select count(*) from space_colleagues('{A}')",'6')
c.check('… names only, no other details',ANNA,f"select string_agg(a.attname,',' order by a.attnum) from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_proc p on p.prorettype=c.reltype where p.proname='space_colleagues' and a.attnum>0",'')
c.check("another business's owner gets no names",OWNER_B,f"select count(*) from space_colleagues('{A}')",'0')
c.check('a platform administrator gets no names',PLAT,f"select count(*) from space_colleagues('{A}')",'0')
c.check('signed-out visitors cannot ask','anon',f"select count(*) from space_colleagues('{A}')",'err:permission denied')

# ---- reading updates
c.check('every active member reads the updates',BEN,"select count(*) from space_posts",'5')
c.check('a member without a person record can still read',NOPERSON,"select count(*) from space_posts",'5')
c.check('an invited person reads nothing',INVITED,"select count(*) from space_posts",'0')
c.check("another business's owner reads nothing",OWNER_B,"select count(*) from space_posts",'0')
c.check('a platform administrator reads nothing',PLAT,"select count(*) from space_posts",'0')
c.check('signed-out visitors read nothing','anon',"select count(*) from space_posts",'err:permission denied')

# ---- events
ev=lambda t,who,title='ZZ Away Day',d='2027-03-12': f"insert into space_events(tenant_id,title,starts_on,author_user_id) values('{t}','{title}','{d}','{who}') returning author_name"
c.check('an Owner/Admin adds an event',ADMIN2,ev(A,ADMIN2),'ZZ Admin2')
c.check('a Resource Manager adds an event',RM,ev(A,RM,'ZZ CPD Talk','2027-02-01'),'ZZ Rm')
c.check('an employee cannot add events',ANNA,ev(A,ANNA),'err:row-level security')
c.check("another business's owner cannot add one here",OWNER_B,ev(A,OWNER_B),'err:')
c.check('an event cannot end before it starts',ADMIN2,"update space_events set ends_on='2027-03-01' where title='ZZ Away Day'",'err:')
c.check('a manager edits an event',RM,"update space_events set location='ZZ Leeds' where title='ZZ Away Day' returning version",'2')
c.check("an employee's edit changes nothing",ANNA,"update space_events set title='ZZ hack' returning 1",'')
c.check('an employee cannot remove an event',ANNA,"delete from space_events returning 1",'')
c.check('staff read events',BEN,"select count(*) from space_events",'2')
c.check("another business reads none",OWNER_B,"select count(*) from space_events",'0')
c.check('a manager removes an event',ADMIN2,"delete from space_events where title='ZZ CPD Talk' returning 1",'1')

# ---- Knowledge Forums
topic=lambda t,who,title='ZZ Float paths',cat='planning': f"insert into forum_topics(tenant_id,category,title,body,author_user_id,reply_count,last_activity_at) values('{t}','{cat}','{title}','ZZ how do you check them?','{who}',99,'2030-01-01') returning author_name||':'||reply_count||':'||(last_activity_at<'2029-01-01')"
c.check('an employee starts a discussion; counts and activity are set by the database',ANNA,topic(A,ANNA),'ZZ Anna:0:true')
c.check('naming someone else as author is ignored here too',ANNA,topic(A,BEN,'ZZ spoof'),'ZZ Anna:0:true')
c.check('… (tidied away)',ANNA,"delete from forum_topics where title='ZZ spoof' returning 1",'1')
c.check('only the five categories exist',ANNA,topic(A,ANNA,cat='gossip'),'err:')
c.check("another business's owner cannot start one here",OWNER_B,topic(A,OWNER_B),'err:')
c.check('a platform administrator cannot',PLAT,topic(A,PLAT),'err:')
c.check('signed-out visitors cannot','anon',topic(A,ANNA),'err:permission denied')
TP=must(db,"select id from forum_topics where title='ZZ Float paths'")
reply=lambda t,who,tp=None,body='ZZ reply': f"insert into forum_replies(tenant_id,topic_id,body,author_user_id) values('{t}','{tp or TP}','{body}','{who}') returning author_name"
c.check('a colleague replies',BEN,reply(A,BEN),'ZZ Ben')
c.check('a manager replies',RM,reply(A,RM,body='ZZ second'),'ZZ Rm')
c.check('the discussion shows two replies and the latest activity',ANNA,f"select reply_count||':'||(last_activity_at>=created_at) from forum_topics where id='{TP}'",'2:true')
c.check('a reply written as someone else is recorded under the real author',BEN,reply(A,ANNA,body='ZZ spoof'),'ZZ Ben')
c.check('… (tidied away)',BEN,"delete from forum_replies where body='ZZ spoof' returning 1",'1')
c.check("another business cannot reply into this discussion",OWNER_B,reply(B,OWNER_B),'err:')
c.check('an invited person cannot reply',INVITED,reply(A,INVITED),'err:row-level security')
c.check('the author edits their discussion; replies are not reset',ANNA,f"update forum_topics set body='ZZ clearer question', reply_count=0, last_activity_at='2020-01-01' where id='{TP}' returning reply_count||':'||(edited_at is not null)||':'||(last_activity_at>'2026-01-01')",'2:true:true')
c.check("a colleague's edit changes nothing",BEN,f"update forum_topics set body='ZZ hack' where id='{TP}' returning 1",'')
c.check("a manager cannot reword someone's discussion",ADMIN2,f"update forum_topics set body='ZZ hack' where id='{TP}' returning 1",'')
c.check('search finds words in the text without case',BEN,"select count(*) from forum_topics where search_text like '%clearer%'",'1')
c.check('the author edits their reply',BEN,"update forum_replies set body='ZZ better' where body='ZZ reply' returning version",'2')
c.check("a colleague cannot edit someone's reply",ANNA,"update forum_replies set body='ZZ hack' where body='ZZ second' returning 1",'')
c.check('a reply cannot be moved to another discussion',BEN,"update forum_replies set topic_id=gen_random_uuid() where body='ZZ better'",'err:')
c.check('a colleague cannot remove a reply',ANNA,"delete from forum_replies where body='ZZ second' returning 1",'')
c.check('a manager removes a reply (moderation)',ADMIN2,"delete from forum_replies where body='ZZ better' returning 1",'1')
c.check('the reply count follows',ANNA,f"select reply_count from forum_topics where id='{TP}'",'1')
c.check('an author removes their own reply',RM,"delete from forum_replies where body='ZZ second' returning 1",'1')
c.check('staff read discussions and replies',NOPERSON,"select (select count(*) from forum_topics)||'/'||(select count(*) from forum_replies)",'1/0')
c.check("another business reads none",OWNER_B,"select (select count(*) from forum_topics)||'/'||(select count(*) from forum_replies)",'0/0')
c.check('a platform administrator reads none',PLAT,"select count(*) from forum_topics",'0')
c.check('signed-out visitors read none','anon',"select count(*) from forum_topics",'err:permission denied')
c.check('a colleague cannot remove the discussion',BEN,f"delete from forum_topics where id='{TP}' returning 1",'')
c.check('a second reply, then a manager removes the whole discussion with its replies',RM,f"with r as ({reply(A,RM)}), d as (delete from forum_topics where id='{TP}' returning 1) select count(*) from d",'1')
c.check('nothing is left behind','',"select (select count(*) from forum_topics)||'/'||(select count(*) from forum_replies)",'0/0')
c.check('an author removes their own discussion',ANNA,f"with n as ({topic(A,ANNA,'ZZ mine')}) select count(*) from n",'1')
c.check('… and it is gone',ANNA,"delete from forum_topics where title='ZZ mine' returning 1",'1')
must(db,f"update tenants set status='suspended' where id='{A}'")
c.check('a suspended business shows nothing',ANNA,"select (select count(*) from space_posts)||'/'||(select count(*) from space_events)",'0/0')
must(db,f"update tenants set status='active' where id='{A}'")

# ---- the other business is separate, and the rest of the app is unaffected
c.check('the other business has its own founder note',OWNER_B,post(B,'founder_note',who=OWNER_B),'ZZ Ownerb')
c.check('each business reads only its own',OWNER_B,"select count(*) from space_posts",'1')
c.check('none of this is written to the history log','',"select count(*) from audit_log a where to_jsonb(a)::text ~ '(space_posts|space_events|forum_topics|forum_replies|ZZ body|ZZ reply)'",'0')
c.check('no role or access changed','',f"select string_agg(role::text,',' order by email) from tenant_memberships where tenant_id='{A}'",'owner_admin,employee,employee,owner_admin,employee,employee,resource_manager')
must(db,f"update tenants set status='suspended' where id='{A}'")
c.check('permanent deletion of a business still works with all of this saved',PLAT,f"select (platform_delete_business('{A}','ZZ Space A')->>'rows')::int > 0",'t')
c.check('… and the other business keeps its note','',"select count(*) from space_posts",'1')
must(db,file=str(ROOT/ROLLBACK),one=True)
c.check('after rollback the database structure is exactly as before the change','',FINGER,before)
c.done('our space')
