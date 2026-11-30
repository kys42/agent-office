# Agent Office homepage

From the repository root, run `npm ci`, then `node website/build.mjs`. Serve `.local/pages` with a static HTTP server. The English front page lives at the root, Korean at `ko/`, and the sample office at `demo/`. A push to main affecting the site or the browser app rebuilds GitHub Pages.

Edit the bilingual text in `copy.mjs` and the current download URLs in `release.mjs`. When publishing new binaries, verify the release assets and update both repository READMEs too.

The tour joins the two screen recordings of the synthetic office in `docs/images/{en,ko}`. The desktop composition, cards and office floor show the product. The cover is editorial artwork generated for Agent Office with the built-in image generator. Art direction: a late-night isometric pixel studio, three coding mascots, warm maple desks and amber lamps against a charcoal background. The small provider sprites come from `public/sprites`. Bricolage Grotesque and Newsreader are served locally with the SIL Open Font Licenses included in `assets/`.
