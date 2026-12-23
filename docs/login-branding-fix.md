# Published-login branding correction — 23 December 2026

## Change
Replaced the hardcoded “Test environment” constant with neutral “Emerald Rock OS” branding in the sign-in/access panel, platform administration and workspace footer. Kept the existing active business display name and the existing `isDemo`-only “Demo business” badge. Non-demo businesses gain no Live/Production label. Authentication, permissions, business selection, flags, environments and prior PWR work are unchanged.

## Browser evidence
The saved check `tests/browser/login-branding/check.py` passed at 1280×1800 and 390×844. Each width exercised the actual local app's login form with fictional credentials, a synthetic successful sign-in into a non-demo workspace, a demo workspace and platform administration. Both workspaces named “Fictional Rock Consulting”; only the demo workspace displayed “Demo business”. All three affected layouts displayed neutral branding, with no Test environment label. Screenshots were inspected for the desktop login.

Interception was installed before the first navigation. Only local app pages/code were forwarded; authentication, data and storage requests were mocked or refused and server-function calls blocked. External fonts were blocked (expected resource errors). No real account, customer record, financial record or upload was used. No communications, purchases or publication occurred.

## Backend and preview limits
Source in `src/integrations/supabase/client.ts` chooses the configured Lovable Cloud URL from build/server settings, not the preview/published hostname. Existing architecture documentation and project configuration describe one shared Lovable Cloud instance for preview and publication. Source alone cannot independently verify the settings or running bundle of a past published deployment; neither the published app nor real backend was contacted for these checks.

No reliably detected preview label existed in the three edited layouts; the removed label was unconditional. Existing preview-session detection/storage was left untouched. Neutral branding is not evidence of a separate backend or isolated data.

## Repeatable checks
- `PYTHONDONTWRITEBYTECODE=1 python3 tests/browser/login-branding/check.py`
- `PYTHONDONTWRITEBYTECODE=1 python3 tests/browser/login-branding/check.py 390`
- `bun run test --maxWorkers=2`

All 945 regression tests passed across 87 test files. The platform build log reports build OK for the change. The publication remains unchanged until a separately authorised publication.
