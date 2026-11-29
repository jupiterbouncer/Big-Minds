# Architecture and change assessment

## Audited working tree

The original Git baseline is a static vanilla HTML/CSS/JavaScript site. The working tree also contained unpushed CMS changes from the previous direction, plus newly supplied content. Seven root pages share layout/session helpers, five mentorship definitions, and the six-stage module controller. Tailwind CDN styling supplements styles.css; Chart.js supports evaluation charts; html2canvas and jsPDF support certificates.

Firebase compat SDKs provide Authentication and Realtime Database. The coordinator dashboard uses a separate Auth session, admin claims and RTDB rules. Current learner records are owner-bound while historical data stays available to coordinators. The public teaching content is static.

## Changes and file ownership

| Files | Result |
| --- | --- |
| Root HTML entry points | Existing URLs retained; student pages load static mentorship data; CMS dashboard panel removed. |
| js/mentorshipData.js | Primary teaching configuration; real media mapped using stable area and activity identifiers. |
| js/moduleApp.js | Shared six-stage renderer, original exercises and explicit completion; static media playback and downloads. |
| js/learningStudent.js, learning.css | Shared area cards and responsive layout retained from earlier frontend improvements. |
| js/firebaseSync.js, js/planner.js, js/surveysAndBadges.js, js/app.js, js/layout.js | Retain authenticated persistence, private administration, safe rendering and existing learner session behaviours. |
| content/ | Area-based teaching files; exact source bytes preserved. Inventory details are in content-inventory.md. |
| sw.js | Versioned shell cache; excludes media and range requests. |
| vercel.json, .vercelignore | Static root deployment with tools and local archives excluded. |
| database.rules.json, firebase.json | Authenticated participant ownership and coordinator access; RTDB deployment only. |
| scripts/coordinator.cjs, package files | Optional local operator tool for granting admin claims; no website build dependency. |
| README.md, docs/ | Static architecture, contributor process, inventory, security setup and test results. |
| tests/ | Static student/media and retained data-security regression checks. |

The previous content APIs, server helper, CMS editors, seed importer, Firestore/Storage rules, build script and CMS-only tests were confirmed specific to the postponed design. They were archived locally before cleanup. Shared UI code, Firebase security improvements and historical data mechanisms remain in use.

The local backup is in the system temporary directory as big-minds-cms-postponed-b2f8c52e-f58c-4dfa-8b9f-5504cc2098ed.zip. It is outside the repository and deployment.

## Hosting and source privacy

Session screenshots include participant identifiers. These source files and event access graphics remain locally under ignored content/shared archive folders. The source design ZIP is preserved locally under content/graphic-design/source-archive. Reviewed extracted teaching examples are deployable. Ignoring these folders prevents new Git additions and Vercel deployment; it cannot retract any previously published copies.

Entrepreneurship serves the supplied MP4 on demand. Five other planned Watch entries remain pending. The content inventory reports whether any PDFs accompany the supplied slide decks.

## Suggested commit

Integrate static mentorship resources and retire postponed CMS delivery
