# Ward 208 Duty Manager

## Before replacing the old version

Export each open roster as CSV before a refresh. The original app held shift edits in memory. Export the Staff Directory separately and store these files privately. Keep original CSV files unmodified so leading zeros in IDs survive. Never commit staff exports or passwords. The old source had personal records embedded in lib/initialHospitalData.ts. Restrict access to old deployments and repository history and review prior exposure with hospital IT. Rotate any Gemini key previously bundled in the app.

## Connect your existing project

1. Use an approved Supabase project. Test with fictional data first. In SQL Editor run setup.sql once. It creates four w208_ tables and two functions in public. It does not replace existing tables.
2. In Authentication → Users create a confirmed email/password account for the first administrator. Copy its UUID. Run the following separately in SQL Editor with the actual UUID.

```sql
insert into public.w208_members(id,name,role)
values ('REPLACE-WITH-UID','Ward Supervisor','admin');
```

3. Use your project's Connect panel to obtain its URL and publishable key. In Vercel → your project → Settings → Environment Variables add both values for Production. Use a separate test database for previews. Never enter a service_role or secret key.

```
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

4. Unzip and put the contents at the root of the existing GitHub project alongside package.json. Replace old files including lib/initialHospitalData.ts. Remove obsolete components/AdminUserManager.tsx, LoginModal.tsx and LoginPage.tsx and unused public/assets/aistudio files after checking them. Retain your .git folder. Commit on a branch, verify the preview and merge to deploy. Vite builds with npm run build into dist. Use Node 22.12+ or 24. Redeploy after changing environment variables. For local use put the two settings in .env.local and run npm ci then npm run dev.
5. Sign in. Under User Control, grant access using the verified Auth UID and name of each additional account created in Supabase. Choose staff for routine users. Admin gives full directory, requests and access management rights. Manage passwords in Supabase. Keep public signup disabled for a private ward project. Only enabled members can read ward data.
6. On the same domain and browser used previously, choose Load previous staff before the first save, or use Staff Directory → Import with the original CSV. Check names and IDs. Select the correct month and year before importing each schedule. Review before saving. Directory import replaces the directory. Roster import replaces the selected month. Save draft stores the ward, directory, rules, planning records and assignments together. Print preferences and custom print inputs remain browser-local.

## Daily use and checks

- Test with two separate browser windows and fictional users. Save a draft, sign out and sign back in. Check that the draft reloads and is invisible to staff. Refreshing the page requires signing in again. Save before signing out.
- Save & publish releases only the selected month. All enabled staff see names and shift codes for the whole published ward. Publishing again replaces that month's snapshot. Refresh inside the staff page for updates. Published months remain visible until replaced or removed by the database owner.
- Staff submit private duty or swap requests. Admins review them in User Control. Approval records a decision only. Confirm swaps with both staff, edit the roster and republish manually. There is no automatic peer exchange, scheduled release or background sync.
- Use User Control to suspend login access. Marking a directory entry inactive or editing a Ward Settings designation does not change authentication. Test that a suspended account cannot fetch new records. Already displayed information can remain visible until sign-out.
- If another admin saved first, export your edits and reload before reconciling. A stale save cannot overwrite the current draft. Avoid large attachments in the shared draft.
- Use the local generator for confidential data. Optional Gemini generation sends inputs to Google and requires a user-supplied temporary key. Never enter patient details.
- Local verification used TypeScript, Vite and PostgreSQL policy tests with simulated Auth identities. Run node check.mjs in a disposable copy after npm install --no-save @electric-sql/pglite to repeat the database tests. Live authentication, email delivery, Vercel deployment and existing data must be verified in your environment.
