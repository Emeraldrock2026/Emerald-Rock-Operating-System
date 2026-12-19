-- Tender planning: a [Date] or [Time] placeholder blocks a final copy only when it is in printed text (migration 0073).
-- Pure checks on made-up content; the final RESULT exception rolls back. Last run 19/12/2026: 7 passed, 0 failed.
do $$
declare k jsonb; passes int:=0; fails text:='';
begin
 k:='{"kind":"proposal","title":"T","author_name":"D","scope":"Start on [Date]","terms":"Sign by [Time]","issue_date":"2026-12-19","valid_days":14,"vat":"excluded","vat_note":"[Time]","tender":{"payment_terms":"14 days","project_summary":"S","commencement":"2027-01-04","completion":"2027-02-12","return_date":"2027-02-05","return_time":"12:00","fee_basis":"estimate","stages":[{"included":true,"label":"Stage 0","title":"A","qty":400,"rate":7500},{"included":false,"label":"Stage 1","title":"B","actions":"Issue on [Date]","qty":0,"rate":0}],"extras":[{"included":false,"text":"Report by [Date]"}],"client_info":[],"exclusions":[{"included":false,"text":"After [Time]"}]}}'::jsonb;
 if (proposal_problems(proposal_clean(k))='{}') then passes:=passes+1; else fails:=fails||'left-out text blocked;'; end if;
 if (proposal_problems(proposal_clean(jsonb_set(k,'{tender,extras,0,included}','true')))=array['placeholder']) then passes:=passes+1; else fails:=fails||'included extra;'; end if;
 if (proposal_problems(proposal_clean(jsonb_set(k,'{tender,exclusions,0,included}','true')))=array['placeholder']) then passes:=passes+1; else fails:=fails||'included exclusion;'; end if;
 if (proposal_problems(proposal_clean(jsonb_set(k,'{tender,stages,0,resource}','"[Date]"')))=array['placeholder']) then passes:=passes+1; else fails:=fails||'included stage resource;'; end if;
 if (proposal_problems(proposal_clean(jsonb_set(k,'{tender,key_reviews}','"Review – [Date]"')))=array['placeholder']) then passes:=passes+1; else fails:=fails||'key reviews;'; end if;
 if (proposal_problems(proposal_clean(k||'{"title":"Tender [date]"}'))=array['placeholder'] and proposal_problems(proposal_clean(k||'{"attention":"[Time]"}'))=array['placeholder']) then passes:=passes+1; else fails:=fails||'title or contact;'; end if;
 if (proposal_problems(proposal_clean(k||'{"vat":"none"}'))=array['placeholder']) then passes:=passes+1; else fails:=fails||'printed VAT reason;'; end if;
 raise exception 'RESULT passes=% fails=%',passes,fails;
end $$;
