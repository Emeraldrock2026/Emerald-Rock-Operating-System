"""Established access suites on a private copy of the current schema (all migrations). Files are run unedited, except that the
made-up businesses get dated bank-holiday coverage (as regressions.py does) so leave requests are priced. Nothing reaches the app's database."""
import pathlib, re, sys
from pg import ROOT, fresh, psql, must
m = [str(f.relative_to(ROOT)) for f in sorted((ROOT / 'drizzle/migrations').glob('*.sql')) if int(f.name[:4]) > 115]
fresh('erc_access_now', *m)
checks = sys.argv[1:] or ['access_acceptance.sql', 'project_access_acceptance.sql', 'finance_acceptance.sql', 'opportunities_acceptance.sql', 'line_managers_acceptance.sql',
  'my_space_acceptance.sql', 'hr_documents_acceptance.sql', 'performance_acceptance.sql', 'sickness_absence_acceptance.sql', 'member_invitations_acceptance.sql', 'timesheets_acceptance.sql']
inj = "   perform set_config('request.jwt.claims','',true);\n   insert into public.tenant_calendar_settings(tenant_id,holiday_region,holidays_from,holidays_to) select id,'england-and-wales','2020-01-01','2030-12-31' from public.tenants on conflict(tenant_id) do nothing;\n"
bad = False
for f in checks:
    text = (ROOT / 'tests/db' / f).read_text()
    for needle in ("   if spec[2] = '' then perform set_config('request.jwt.claims','',true);", "   if spec[2] = '' then null;"):
        if needle in text: text = text.replace(needle, inj + needle); break
    must('postgres', 'drop database if exists erc_access_run with (force)'); must('postgres', 'create database erc_access_run template erc_access_now')
    tmp = pathlib.Path('/tmp/pgt') / f; tmp.write_text(text)
    r = psql('erc_access_run', file=str(tmp), one=True); out = (r.stderr or '') + (r.stdout or '')
    res = re.search(r'RESULT passes=(\d+) fails=(.*)', out)
    if res: print(f, 'passes=' + res[1], 'fails=' + res[2][:700]); bad = bad or res[2].strip() != '{}'
    else: print(f, 'DID NOT FINISH', out.strip()[-400:].replace('\n', ' ')); bad = True
r = psql('erc_access_now', file=str(ROOT / 'tests/db/library_guidance_access.sql'))
print('library_guidance_access.sql', (r.stdout + r.stderr).count('|t'), 'true,', (r.stdout + r.stderr).count('|f'), 'false')
sys.exit(1 if bad else 0)
