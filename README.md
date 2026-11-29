# Big Minds

Big Minds is a static, multipage mentorship platform with five areas and six freely accessible stages.

The areas are Programming and Web Development, Graphic Design, Financial Literacy, Public Speaking and Entrepreneurship. Each module follows Discover, Watch, Learn, Practise, Reflect and Explore Further.

## Architecture

HTML entry points stay at the root. js/mentorshipData.js supplies lesson text and media references. js/moduleApp.js renders the shared module template, activities, reflections and stage progress. js/learningStudent.js provides shared static area cards. The Curiosity Quiz, Pathway Explorer, surveys, certificates and currency selector retain their existing entry points.

Public teaching material loads directly from content/. Firebase Authentication and Realtime Database support participant persistence and the coordinator planning/evaluation dashboard. Public learning content requires no account or database lookup. Firebase connection failures leave local student work available.

## Directory

- Root HTML pages, styles.css, learning.css, favicon.svg and manifest.json
- sw.js — same-origin application shell caching
- js/ — data, rendering, student sessions and Firebase integration
- content/ — reviewed teaching files grouped by mentorship area
- docs/ — inventory, contributor guide, setup and verification
- tests/ — static/browser and Firebase permissions checks
- scripts/coordinator.cjs — optional trusted operator tool for admin claims
- database.rules.json and firebase.json — participant access configuration
- vercel.json and .vercelignore — static hosting and deployment exclusions

## Preview and deploy

Serve the repository with a static HTTP server, for example python -m http.server 8000, and open http://localhost:8000. No build or npm install is needed for the public site.

Vercel uses the repository root as its static output with no build command. Deploy the reviewed changes to the existing project. Media paths and byte-range requests are served as static assets. The service worker caches the application shell only and bypasses all content/ files and Range requests.

The optional npm dependencies support trusted coordinator administration. They are excluded from the deployed site. Teaching files are public once deployed. Local session screenshots, event access graphics and source ZIP archives are preserved in ignored folders and excluded from deployment.

## Maintaining content

Add a reviewed file under content/<area>/<kind>/, update its entry in js/mentorshipData.js, verify the module, and deploy. See docs/content-guide.md for the field conventions and docs/content-inventory.md for the actual inventory.

PowerPoint files download. PDFs can be opened or previewed on demand. Videos use native controls and load only when requested. Entrepreneurship includes the local Problem & Stakeholders MP4 and its YouTube source. Keep media reasonably sized, and check repository and host limits before adding large files.

## Configuration and checks

See docs/operations.md for Firebase Authentication, coordinator access and RTDB rules. See docs/testing.md for verified behaviours and remaining limits. The CMS and server-side upload system are postponed.
