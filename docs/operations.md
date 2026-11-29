# Firebase and deployment setup

The static curriculum uses repository files. Firebase Authentication and Realtime Database continue to support the existing student and administrative data.

## Required configuration

Enable Anonymous and Email/Password providers in Firebase Authentication for project big-minds-3e686. Add big-minds.vercel.app to authorised domains. Keep the existing Realtime Database and confirm js/firebaseConfig.js matches it.

Coordinators sign in using an Email/Password account with a server-issued admin claim. Public students can use the lessons without signing in. Anonymous identity is created when cloud persistence is needed.

Create a coordinator in Authentication → Users and copy its UID. In a trusted local shell, install the optional operator dependencies with npm ci. Set FIREBASE_PROJECT_ID and GOOGLE_APPLICATION_CREDENTIALS to a locally secured administrator service-account JSON path, then run:

    node scripts/coordinator.cjs grant FIREBASE_AUTH_UID

The operator credential requires Firebase Authentication user-update permission. Keep it outside the repository. Coordinator credentials are never deployed as website secrets.

## Database rules

Back up the existing RTDB data and rules. Review the supplied database.rules.json against other applications sharing the database, then deploy:

    firebase deploy --only database --project big-minds-3e686

Coordinate the new rules and site deployment. Older public clients write to historical paths that these rules protect.

Historical records under service_project_plan/participants remain accessible to authorised coordinators. New participantSessions records have an immutable authUid. A copied participant label cannot claim another learner's record. Clearing browser storage loses anonymous ownership; use the new-participant action between students on shared devices.

The planner's client passkey has been replaced with Firebase Email/Password and server-enforced admin claims. Historical data is retained. Cloud saves show errors when unavailable, with student work retained locally.

## Static Vercel deployment

Use the existing project, repository root, no framework preset and no build command. vercel.json selects static output. .vercelignore excludes tools, tests, local credentials and private source archives.

The current static design requires no Firestore, Firebase Storage bucket, content API or Vercel service-account environment variables. If these were configured for the postponed CMS, their retirement is a separate account administration decision. This change does not delete cloud resources or records.

After deployment verify all seven entry points, published teaching file downloads, the service-worker update and a participant save. The new service worker only caches the application shell, so media streaming and byte ranges stay under static hosting.

## Verification limits

Local static/browser checks are recorded in testing.md. Deployed Firebase permissions and production caching must be verified during cutover. No remote push or deployment is included in this working-tree change.
