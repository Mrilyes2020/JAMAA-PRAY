# JAMAA project guidance

- Keep all application UI in Arabic and RTL. Label public example data.
- Store prayer times as timestamptz and present the Africa/Algiers local times.
- Put business authorization and attendance transitions in the database. Keep individual attendance out of Realtime payloads and admin views.
- Use npm and preserve the lockfile. Keep private keys and real data outside Git.
- Use separate Supabase test data. Document hosted setup changes and record actual test results.
