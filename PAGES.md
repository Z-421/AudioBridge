# Publish the receiver once

This archive does not activate a website. The extension targets https://z-421.github.io/AudioBridge/ and defaults to local mode until you select **Use GitHub Pages** for a session.

1. Create a repository named `AudioBridge` under `Z-421`. For a receiver-only release upload only `docs/index.html` and `docs/.nojekyll` under `docs/` on `main`. Keep the rest private if desired. The receiver page will be public.
2. In Settings → Pages choose Deploy from a branch → main → /docs → Save.
3. Open https://z-421.github.io/AudioBridge/ in Safari. Confirm the final URL matches exactly and shows **Listen on this device**. Do not send an invitation to an unexpected page. For a different account or repository, update the URL in Chrome/sender.js and reload the extension first.
4. Load Chrome/ on the Mac. Open a supported stream and click AudioBridge. Check **Use GitHub Pages** before scanning. Scan the refreshed QR in Safari. Tap **Prepare reply**, then **Copy reply**. Paste on the Mac, compare all 12 characters and confirm. Tap **Play audio**.
5. For a new session scan a fresh invitation. If the site is unavailable, leave Pages unchecked and use the local instructions in START.html.

The host serves the receiver code and sees page requests. It does not receive URL fragments in HTTP requests. Trust the publisher and other content on that origin. Keep QR codes and replies private. Never publish live invitations. The page needs internet access to load. No audio relay is included.

After editing receiver sources run `python3 src/build.py` and publish the rebuilt docs/index.html. Do not edit the generated bundle directly.
