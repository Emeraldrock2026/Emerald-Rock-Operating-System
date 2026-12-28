"""Runs tests/db/access_acceptance.sql on a private throwaway database built from every current migration.
Fictitious tenants only; the script's own transaction is rolled back and nothing reaches the app's database."""
import re, sys
from pg import ROOT, fresh, psql
m = [str(f.relative_to(ROOT)) for f in sorted((ROOT / 'drizzle/migrations').glob('*.sql')) if int(f.name[:4]) > 115]
db = fresh('erc_access_full', *m)
r = psql(db, file=str(ROOT / 'tests/db/access_acceptance.sql'), one=True)
out = (r.stderr or '') + (r.stdout or '')
res = re.search(r'RESULT passes=(\d+) fails=(\{.*\})', out)
if not res: sys.exit('access_acceptance did not finish:\n' + out[-3000:])
print(res.group(0))
sys.exit(0 if res.group(2) == '{}' else 1)
