# Donnerfaust: Cloudflare Pages

Deploy this existing Git repository as a separate Pages project. Keep the existing Worker operational until the new site is tested.

Dashboard settings:
- Project name: donnerfaust (availability determined by Cloudflare)
- Production branch: main
- Framework preset: None
- Root directory: pages
- Build command: bash build.sh
- Build output directory: dist
- Disable preview builds (the configuration intentionally does not bind the production database to preview).

The Pages Wrangler configuration uses the existing D1 database in production. Add ADMIN_PASSWORD as a production runtime secret in the Pages dashboard. If ADMIN_EMAIL was customized on the old Worker, set the same value on Pages. Never commit passwords or secrets. Redeploy after setting these.

Verify /api/version, /api/health, /api/content, /interactive/mafivera, /community, the Master login and manager approval workflow on the new host before any redirect of the old Worker. No redirect is enabled in this commit. Existing cookies are host-specific: sign in again on the new address. Keep the old Worker secret and database unchanged.
