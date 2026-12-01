# Agent Branch Office homepage

From the repository root, run `npm ci`, then `node website/build.mjs`. Serve `.local/pages` with a static HTTP server. The English front page lives at the root, Korean at `ko/`, and the sample office at `demo/`. A push to main affecting the site or the browser app rebuilds GitHub Pages.

Edit the bilingual text in `copy.mjs` and the current download URLs in `release.mjs`. When publishing new binaries, verify the release assets and update both repository READMEs too.

The tour joins the two screen recordings of the synthetic office in `docs/images/{en,ko}`. The desktop composition, cards and office floor show the product. The cover is editorial artwork generated for Agent Branch Office with the built-in image generator. Art direction: a late-night isometric pixel studio, three coding mascots, warm maple desks and amber lamps against a charcoal background. The small provider sprites come from `public/sprites`. Bricolage Grotesque and Newsreader are served locally with the SIL Open Font Licenses included in `assets/`.

## Desktop exhibits and film

The four mode posters, popup chat and terminal manager use the app's renderer and synthetic data. The live playground mounts the same DeskDock with sample sessions on demand and unloads it when closed. The popup conversations and terminal screens on the landing page are captures. The built-in terminal is an opt-in macOS/Linux desktop feature.

To refresh the images, serve the ordinary Vite app on loopback with `npx vite --host 127.0.0.1 --port 4872`. Run these from the repository root with Playwright Chromium and Pillow installed.

```sh
npx tsx website/capture-showcase.mjs http://127.0.0.1:4872
python3 website/prepare-showcase.py
node website/build.mjs
```

Serve the static build locally at its project prefix. With FFmpeg on PATH, `node website/film.mjs http://127.0.0.1:4797/agent-branch-office` renders the English and Korean 28-second highlights from the live sample dock and localized captures. Rebuild to copy the videos. Run `node website/check.mjs http://127.0.0.1:4797/agent-branch-office/` to exercise the published layout, mode switcher, flag movement, conversation navigation, lightbox and film. Set `SHOWCASE_CHROME=1` for installed Chrome or `SHOWCASE_WEBKIT=1` for the WebKit smoke.

The desktop wallpaper is original editorial artwork made with the built-in image generator. The responsive derivatives live in `assets/showcase/alpine-728.webp` and `assets/showcase/alpine-1536.webp`. The generation prompt follows.

> Ultrawide 3:1 landscape desktop wallpaper for the Agent Branch Office pixel-art desktop mode showcase. Immaculate hand-pixeled late-evening alpine lake, deep petrol teal water, blue spruce silhouettes concentrated on the far sides, overlapping indigo mountain ridges, peach and apricot band of sunset glowing behind a small pale moon. Deliberately visible square pixel clusters, limited palette, minimal dithering, subtle reflected light, lovingly detailed 1990s adventure-game background. Broad quiet dark foreground and open sky with room for the website to overlay real interface cutouts. Landscape only. No letters, UI, borders, buildings, desks, figures or logos. Edge-to-edge wide composition.

The desktop stage keeps one sample workspace mounted while visitors change dock modes or open the live playground. Its editor, release checklist, note and sample conversation run in browser memory. The native project dock uses the sample office renderer. The popup exhibit places the product capture directly above its pet, which opens and closes the card.

The four original desktop icons were made with the built-in image generator and optimized as `assets/showcase/icon-{computer,folder,notes,terminal}.webp`. The prompt follows.

> Create one production-quality transparent PNG sprite atlas for an original pixel-art computer desktop. A single straight horizontal row of EXACTLY FOUR distinct isolated icons, each centered in its own equal-width cell with generous transparent gutters: (1) warm ivory 1980s compact computer with teal CRT glass, coral power LED and small keyboard; (2) a saturated blue open manila file folder with a cream sheet peeking out; (3) an ivory lined notepad with two copper binder rings, a mint corner and a little coral pencil; (4) a charcoal terminal monitor with a clean mint >_ prompt. Each icon has a strong silhouette at 48 pixels, straight front three-quarter angle, crisp stepped pixel edges, tasteful warm highlights, small dark outline. All four are the same optical scale. No shadows on the canvas, no floor, no backdrop, no words, no label, no badges, no text other than the fourth icon's >_. Wide horizontal 4:1 composition, true transparent background. Retro workstation accessories for the Agent Branch Office pixel desktop, elegant and tactile.

## Branch office launch kit

The browser article and fourteen teammates on the front page are original staged examples. The pets use the shipped 32-pixel, four-frame animation sheets under `public/sprites`. The launch kit is bilingual. Browse `press/` on the built site or see [post drafts and asset sizes](../docs/marketing/launch-kit.md).

Run `node website/press-capture.mjs <local-site-url-with-trailing-slash>` with headless Playwright and FFmpeg. It writes the finished wide and portrait stills to `website/assets/press` and two silent 12-second high-quality source clips plus edit plans to `.local/press`. For each language, export the upload copy from the source at 1080 × 1350, H.264 and 12 fps. For example:

```sh
ffmpeg -i .local/press/shift-source-en.mp4 -an -c:v libx264 -crf 19 -pix_fmt yuv420p -movflags +faststart website/assets/press/shift-en.mp4
```

The four cuts begin at 0, 2, 6 and 9 seconds. The camera uses a separate portrait composition to keep the featured pet, the branch and the conversation readable on a phone.
