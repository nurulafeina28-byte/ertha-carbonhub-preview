# Ertha Sphere on a real database (staging): step-by-step

This sets up a **separate test copy** of Ertha Sphere on a real Supabase database with real sign-in. The current preview keeps working as it is.
Never paste passwords or keys into chat, email or the repository. They go only into Supabase and Render settings.

## Part A. Supabase project
1. supabase.com > New project: name `ertha-sphere-staging`, region **Southeast Asia (Singapore)**, plan **Free**. Save the generated database password somewhere safe.

## Part B. Create the tables and security rules (one paste)
1. In the project: left menu **SQL Editor** > **New query**.
2. Open `supabase-setup.sql` (attached in the chat, or in the repository at `deploy/staging/supabase-setup.sql`), copy **all** of it, paste, click **Run**.
3. Expect "Success. No rows returned". If you see an error, nothing was changed: send me the error text (it contains no secrets).

## Part C. Lock the side doors
1. **Project Settings > Data API**: remove `public` from **Exposed schemas** (the app never uses that door).
2. **Authentication > Sign In / Providers > Email**: keep Email on; turn **Allow new users to sign up** OFF (people join by invitation only); keep **Confirm email** ON.
3. **Storage**: check that a bucket called `evidence` exists and is **not** public.

## Part D. Your first administrator
1. **Authentication > Users > Add user > Create new user**: your own email and a strong password; tick **Auto Confirm User**.
2. Copy that user's **UID** (click the user).
3. SQL Editor > New query: `insert into platform_roles(user_id, role) values ('PASTE-UID-HERE', 'super_admin');` > Run.

## Part E. The Render service (separate from the preview)
1. Render > **New > Blueprint** > your repository `ertha-carbonhub-preview`. Branch: the one Claude names. **Blueprint Path: `render-staging.yaml`**.
2. Render asks for these settings. Where to find each in Supabase:
   - `DATABASE_URL`: top bar **Connect** > **Session pooler** connection string (it contains `pooler.supabase.com`), with your database password filled in.
   - `DATABASE_SSL_CA_PEM`: **Database > Settings > SSL configuration > Download certificate**, open the file in Notepad, copy all the text.
   - `SUPABASE_URL`: **Project Settings > Data API** (or API) > Project URL.
   - `SUPABASE_ANON_KEY`: **Project Settings > API Keys** > the public **anon** (or publishable) key.
   - `SUPABASE_SERVICE_ROLE_KEY`: same page, the **service_role** (secret) key. Only Render gets this one.
   - `APP_URL`: `https://ertha-sphere-staging.onrender.com` (Render shows the exact address).
3. Click **Apply** and wait for the build (about 5 to 10 minutes).
4. Back in Supabase: **Authentication > URL Configuration**: Site URL = the Render address; add Redirect URLs `<address>/accept-invite` and `<address>/reset-password`.

## Part F. Checks (together with Claude)
- Sign in as your administrator; create a test client organisation; invite a test user; check the email arrives.
- Two different organisations must not see each other's records, evidence or reports.
- Only after these pass do we call it "verified on real Supabase", and load your company data.
