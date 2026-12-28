"""Compare the legacy access acceptance transaction before/after Plan, privately.
Historical expectations remain visible; no expected permission is loosened.
"""
from pg import ROOT,fresh,psql
import re
m=[str(f.relative_to(ROOT)) for f in sorted((ROOT/'drizzle/migrations').glob('*.sql')) if int(f.name[:4])>115]
sql=(ROOT/'tests/db/access_acceptance.sql').read_text()
# Legacy scalar array concatenation otherwise masks the actual failed labels.
sql=re.sub(r"fails\s*:=\s*fails\s*\|\|\s*('(?:[^']|'')*')",r'fails := array_append(fails, \1)',sql)
def run(name,migrations):
 db=fresh(name,*migrations);r=psql(db,sql=sql,one=True)
 result=re.search(r'RESULT passes=(\d+) fails=(\{.*\})',r.stderr)
 assert result,r.stderr
 print(name,result.group(0));return int(result[1]),result[2]
a=run('erc_access_before_plan',[p for p in m if 'plan_programmes' not in p and 'plan_proposal_snapshot' not in p and 'leave_days_native' not in p and 'leave_review_guards' not in p])
b=run('erc_access_after_plan',m)
assert b[1]==a[1],(a,b)
assert b[0]==a[0]+8,(a,b)
print('PASS: Plan and leave add eight access checks and no new failure; five historical expectations still fail unchanged.')
