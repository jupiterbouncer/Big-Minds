# Static content contributor guide

1. Review the resource for educational relevance and permission to publish. Session screenshots with participant identities belong in the ignored local archive.
2. Place the file in content/<area>/slides, videos, worksheets or examples as appropriate. Create folders only when needed. Prefer descriptive lowercase filenames and preserve existing referenced paths.
3. Edit the matching area in js/mentorshipData.js. Preserve its slug, legacy ID, badge mapping, quiz IDs and stage identifiers.
4. For a presentation or PDF, add an entry to learn.resources with title, format, description, url and status set to ready. A pending entry has an empty URL. Copy the existing resource metadata conventions for optional previews and download names.
5. For a video, add an entry to watch.videos with a stable id, title, description, duration, type local and repository-relative url. Use embed only for a reviewed supported provider URL. Use pending for unavailable material.
6. Open module.html?area=<slug> and check Watch or Learn. Verify the download filename, PDF preview where provided, narrow-screen layout and error feedback.
7. Review the Git diff, then deploy the content and configuration together.

Files in content/ are served directly and remain outside the service-worker cache. Avoid autoplay, large initial downloads and invented placeholder URLs. A future CMS can supply the same module data, but routine contributions currently use this file-based process.
