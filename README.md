# Taylorville Golf Simulator League (TGSL)

## Website

- [Cloudflare Pages app](https://taylorville-sgl.pages.dev/taylorville-sgl./app.html)
- [Original GitHub Pages app](https://hunsley1.github.io/taylorville-sgl./app.html)

Both hosts read the same Supabase league data. The production branch for both is `main`; normal changes to that branch automatically deploy to Cloudflare Pages. The old `cloudflare-test` branch is retained only as a test snapshot.

## Automatic updates

Supabase Cron evaluates the TGSL schedule every minute and dispatches existing GitHub Actions workflows as needed. When an active season has an unfinalized week with both tournament IDs, the target cadence is:

- Golf score import: every two minutes.
- Par 3 and gross skins imports: every five minutes, staggered.
- Tournament discovery: every ten minutes while a week is open.

Livestream status is checked every minute around a livestream booking or when a verified broadcast is active, and every five minutes otherwise. A bounded YouTube discovery-search budget protects the API quota; detection of a previously unknown stream can take longer. Both websites read the verified status directly from Supabase and refresh the visible status approximately every 20 seconds. A booking is not proof that YouTube is broadcasting. Expired or unconfirmed status never displays the live player.

No website rebuild is required to update scores or livestream status. Existing GitHub schedules remain a fallback.

## Maintainer notes

The database setup is documented in `tgsl-fast-live-status.sql` and `tgsl-fast-scheduler.sql`. Do not rerun already-applied migrations blindly. The repository-scoped GitHub Actions dispatch credential is managed in Supabase Vault. Rotate it before expiration; never put credentials in code or commit history.

To troubleshoot, check the Supabase Cron run history, GitHub Actions workflow results, and the latest verified status timestamp in the Watch Live page. Scheduled checks and workflow start times are targets rather than service guarantees.
