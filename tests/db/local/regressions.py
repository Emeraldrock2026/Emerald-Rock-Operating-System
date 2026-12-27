"""Selected legacy acceptance checks against private old/proposed schemas.
The legacy SQL tests finish by raising RESULT to roll back. For the new leave policy only, add imported-calendar coverage
inside their synthetic transaction before they request leave. Do not edit their original files or reach the shared database.
Some legacy tests predate current permissions; report their failures honestly, comparing old and proposed schemas.
"""
import pathlib,re,sys
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from pg import fresh,psql,ROOT,must
base=fresh('erc_legacy_old');new=fresh('erc_legacy_new','drizzle/migrations/0116_leave_policy_half_days.sql','drizzle/migrations/0117_river_owner_controls.sql')
checks=['my_space_acceptance.sql','line_managers_acceptance.sql','sickness_absence_acceptance.sql']
fail=False
for f in checks:
 text=(ROOT/'tests/db'/f).read_text()
 # Every test resets the synthetic JWT/role before privileged fixture operations. At each statement-loop step, after that reset
 # and before impersonation, ensure only these isolated fixture tenants have dated holiday coverage. ON CONFLICT changes nothing.
 needle="   if spec[2] = '' then perform set_config('request.jwt.claims','',true);"
 injection="   perform set_config('request.jwt.claims','',true);\n   insert into public.tenant_calendar_settings(tenant_id,holiday_region,holidays_from,holidays_to) select id,'england-and-wales','2020-01-01','2030-12-31' from public.tenants on conflict(tenant_id) do nothing;\n"
 for db in [base,new]:
  tmp=pathlib.Path('/tmp/pgt')/f
  tmp.write_text((text.replace(needle,injection+needle) if needle in text else text.replace("   if spec[2] = '' then null;",injection+"   if spec[2] = '' then null;")) if db==new else text)
  r=psql(db,file=str(tmp),one=True);m=re.search(r'RESULT passes=(\d+) fails=(.*)',r.stderr)
  if not m:print(f,db,'HARNESS ERROR',r.stderr[-300:]);fail=True
  else:
   print(f,db,'passes='+m[1],'fails='+m[2]);fail=fail or m[2]!='{}'
sys.exit(1 if fail else 0)
