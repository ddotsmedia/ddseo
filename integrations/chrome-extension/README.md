# DDSEO page check (Chrome extension, Manifest V3)

One click on any page checks: title and description length, H1 and heading order, question headings, canonical, noindex, language and `dir` (Arabic aware), hreflang, JSON-LD types, social tags, image alt text, and which AI crawlers (GPTBot, ClaudeBot, PerplexityBot, Google-Extended, ...) the site's robots.txt blocks. **Open in DDSEO** opens the free DDSEO check for the site.

Privacy: permissions are only `activeTab` and `scripting`. The extension reads the open tab when you click its icon, shows the result in the popup, stores nothing and makes no network request of its own (it reads `/robots.txt` of the page's own site from inside that tab). Nothing is sent to DDSEO until you press **Open in DDSEO**, and that only opens a normal web page with the host name in the address.

Install while unpublished: Chrome > Extensions > Developer mode > Load unpacked > pick this folder. Package for the store: `zip -r ddseo-page-check.zip . -x README.md` (the zip does not need to be published; see docs/BLOCKERS.md).

Logic lives in `evaluate.js` (pure, tested in tests/extension); `popup.js` only collects facts from the tab.
