# ŌN Kitchens — landing page

Marketing landing page for ŌN Kitchens, prepared for AWS Amplify Hosting.

The page itself is a [Claude Design](https://claude.ai/design) export. It is **not**
plain HTML: it renders through a small React runtime (`support.js`), with 39 `sc-if`
conditionals and 126 `{{ }}` bindings resolved at load time. That shapes everything
below.

## Layout

```
amplify.yml                        Amplify build spec (baseDirectory: dist)
customHttp.yml                     Amplify response headers — security + caching
scripts/build.mjs                  Assembles dist/. Node stdlib only, no dependencies
site/                              Files added on top of the design export
  404.html                           custom not-found page, brand-matched
  favicon.svg
  lp2.html                          static redirect stub: sends /lp2 to /
  robots.txt
templates/
  thank-you.html                   post-submission page; reviews injected at build
variants/
  shortened.mjs                    the shortened/redesigned page — ships at / — see below
                                   (one file per page, named from PAGES in build.mjs)
vendor/                            Pinned libraries, served from our own origin
  react-18.3.1.production.min.js
  react-dom-18.3.1.production.min.js
  leaflet-1.9.4/
palette-and-photography-decisions/ The Claude Design export — treat as read-only
  project/
    ON Kitchens Landing.dc.html      the page
    _ds/…/styles.css                 design-system tokens and component classes
    support.js                       Claude Design React runtime
    map.html                         Leaflet map, iframed twice by the page
    assets/                          21 WebP images used by the page
    uploads/                         23 MB of design-tool source material, unused
dist/                              Build output (gitignored)
  index.html  ghost-kitchen.html  catering-health-permit.html
  fda-food-facility-registration.html  lp.html  lp2.html  thank-you.html
  404.html  map.html  assets/  _ds/  vendor/  …
```

## Build and preview

```bash
node scripts/build.mjs
npx http-server dist -p 8080 -c-1 --ext html
```

`--ext html` makes the dev server resolve `/thank-you` to `thank-you.html` the way
Amplify does; without it that URL 404s locally while working fine in production.

No dependencies to install. `scripts/build.mjs` copies the export into `dist/`,
renames the entry file to `index.html`, applies the head fixes described below,
points `map.html` at the vendored Leaflet, and leaves `uploads/` out. Output is
1.8 MB, down from the 25 MB repo.

## Why there is a build step

The export cannot be published as-is:

- **There is no `index.html`.** The entry point is
  `palette-and-photography-decisions/project/ON Kitchens Landing.dc.html` — two
  directories deep, with spaces in the filename. Amplify serves `index.html` from
  the publish root.
- **The design-system stylesheet loads but never applies.** `_ds/…/styles.css` sits
  inside `<x-dc><helmet>`. `support.js`'s `boot()` removes the whole `<x-dc>`
  subtree and React re-inserts the `<link>` into `<head>`, where the browser fetches
  it and populates `link.sheet` (98 rules) but never adds it to
  `document.styleSheets` — so none of its rules take effect. In that state the page
  renders with all 33 `.btn`, 58 `.blueprint` wrappers and 8 `.field`/`.input`
  completely unstyled, and with `--font-heading`,
  `--font-body`, `--shadow-lg`, `--color-neutral-*`, `--space-*` and `--radius-*`
  undefined, which drops every heading to Times New Roman. The build emits the same
  `<link>` in the real `<head>`, where it is parsed normally.
- **The head was missing `<title>`, `lang` and a favicon.** The build adds them.

Keeping this in the build rather than editing the export means re-exporting from
Claude Design will not clobber any of it. `scripts/build.mjs` asserts on the exact
markup it rewrites, so if a future export changes shape the build fails loudly
instead of publishing a silently broken page.

## The thank-you page

A completed lead form sends the visitor to `/thank-you` instead of swapping in the
export's inline success state. The page runs: logo, then a centred confirmation
addressed to the lead by name with a panel echoing back the phone number they typed,
then the video (click-to-play, so the Vimeo player is only fetched when asked for),
then every review from the landing page — the six Google screenshots and all twelve
testimonials, including the six normally hidden behind "show more" — and finally five
photographs of the premises.

**Clean URL.** Built as a flat `dist/thank-you.html`, not `thank-you/index.html`.
Amplify resolves an extensionless request by looking for `<path>.html` first and
serving it at the clean URL with a 200; only when that file is missing does it 404,
redirect to `<path>/`, and serve the directory index. The flat file therefore lands
on `/thank-you` exactly, with no redirect hop, no trailing slash, and no console
rule to maintain.

**How the name and phone get there.** `sessionStorage`, not the query string. A
phone number in the URL would end up in browser history, in the `Referer` header of
every outbound link, and in any analytics that logs page paths. The page reads the
entry, renders it with `textContent` so a name can never inject markup, formats
10-digit US numbers as `(310) 555-1234` and shows anything else exactly as typed,
then clears the entry. A refresh or a direct visit to `/thank-you` therefore falls
back to generic copy rather than resurfacing someone's details — and the page still
reads correctly for a visitor who arrives with no data at all, including in private
mode where `sessionStorage` throws.

**Reviews are extracted from the design export at build time**, not copied by hand,
so the page cannot drift from the landing page it mirrors. The build asserts on
exactly 12 testimonials and 6 screenshots and fails if a re-export changes either
count.

The page is `noindex, follow` — a post-conversion page has nothing to gain from
indexing and would compete with the landing page in search.

## The blueprint corner decoration is stripped

The design system draws "+" crosshair registration marks just outside each corner of
every `.blueprint` box — `<i class="corner tl|tr|bl|br">` elements that the stylesheet
turns into an 11x11 box offset -6px with crossing 1px `::before`/`::after` rules. They
are removed at build time: 232 elements out of the landing page, the corresponding
`.blueprint > .corner` rules out of the design-system stylesheet, and none are emitted
by `templates/` or `site/`.

`.blueprint` itself is untouched, so every card, section and button keeps its plain
1px border. The marks were `position: absolute`, so removing them cannot shift
anything — verified by measuring 150 bounding boxes at 1440 / 768 / 390 px before and
after: page height, document width, text content and every box identical.

Doing this in the build rather than in the export means a re-export from Claude Design
cannot bring the decoration back. `stripCornerMarkup()` throws if a corner element
survives in a shape its pattern does not recognise.

## Desktop width

The export pins all 18 content wrappers to a flat `max-width: 1240px`. On a 1920px
monitor that left 340px of dead space either side — 35% of the screen, 52% at 2560px
— while the hero photograph behind it ran edge to edge, so the page read as a narrow
column floating on a wide background.

`CONTENT_MAX` in `scripts/build.mjs` replaces it:

```js
const CONTENT_MAX = 'clamp(1240px, 90vw, 1760px)';
```

| viewport | content before | after | dead margin per side |
| --- | --- | --- | --- |
| ≤1366 | 1240 | **1240 (unchanged)** | unchanged |
| 1440 | 1240 | 1296 | 100px → 72px |
| 1600 | 1240 | 1440 | 180px → 80px |
| 1920 | 1240 | 1728 | **340px → 96px** |
| 2560 | 1240 | 1760 | 660px → 400px |

`clamp` pins to the original 1240px at 1378px viewport and below, so every laptop,
tablet and phone layout is untouched — 390px and 768px measure byte-for-byte
identical to the previous build — and there is no snap while resizing. Readability is
unaffected because every paragraph and heading already carries its own `ch` cap in
the export (60ch, 46ch, 24ch and so on); only grids, images and the nav grow.

**One wrapper is deliberately excluded: the testimonial grid.** Its tracks are
`auto-fit` over a 280px minimum, so a wider container fits five columns — and the
section holds 6 quotes, or 12 once "show more" is open. Five columns leaves a single
orphan on the last row in both cases, where three divides both evenly. No `auto-fit`
minimum can hold three columns at both 1096px and 1616px of usable width (three at
1096 needs a minimum of 344px or less; only-three at 1616 needs more than 380px), so
that container keeps the width the design was drawn at and centres.

The closing lead form was 760px inside a 1096px panel, sitting hard left with 291px
of empty panel to its right. Widening the page would have made that worse, so
`margin-inline: auto` centres it in the same pass — block-centred, text still
left-aligned.

## Scroll motion and section differentiation

The page read flat for measurable reasons: **46 `.blueprint` boxes** all rendering as
plain 1px rectangles, essentially **one ground colour** across the light region, only
**4 of 15 sections dark** — with five consecutive light ones in the stretch where
visitors decide whether to keep going — and a scroll experience that was **8 identical
whole-section fades**. The how-it-works strip had no `data-rev` at all.

**`data-rev-item`** adds per-item reveal. It hides via a `[data-hide]` attribute
rather than an inline style, which is the opposite of `[data-rev]` and deliberate: the
final state is the *default*, so if the script never runs, or the visitor has reduced
motion, or Stop motion is on, the content is simply already in place. The stagger delay
is written by the script from the item's rank **among hidden siblings**, not
`:nth-child` — a group straddling the fold has its first items left visible, and a
positional delay would leave a hole in the cascade.

Applied to: the four how-it-works steps (amber datum rail drawn left to right, marker
planted after it), the four pain cards (plus a ghosted numeral via
`::before { content: attr(data-num) }`), and the five benefit rows.

**The benefits sheet is now a dark band.** Its colours come from redefining two tokens
on the section — every inline `color-mix(… var(--color-text) …)` inside then resolves
light-on-dark, recolouring 16 references without rewriting one. `--color-accent-700` is
remapped because `#7A5216` is **2.7:1 on `#141414` and fails AA**; `#D9AB56` is 8.7:1.
`--color-bg` is deliberately *not* redefined — the section never uses it but
`.btn-primary` reads it for its label, and the CTA must match every other CTA.

The section also gains the eyebrow it never had, repairing the numbered spine that read
`01 · Why operators call us` → `03 · The kitchens` with 02 missing.

### Two pre-existing bugs this fixed

**High contrast made every dark section invisible.** The accessibility panel's rescue
rule keys off `[style*="#141414"]`, but the DC runtime parses every style attribute
into a React style object and re-serialises it, so the served DOM says
`background: rgb(20, 20, 20)` and that selector matched **nothing** — verified, zero
elements. The blanket `color: #000000 !important` therefore landed unopposed: measured
**1.02:1 black-on-black** on the hero, the film section and the final CTA. Every dark
element now carries `data-band="dark"` and the rescue keys off that. Measured after:
21:1.

**Both Vimeo players were fetched on every visit, on every device.** The two
`<iframe src="player.vimeo.com/…">` tags live in the raw `<x-dc>` template, so the HTML
parser started loading them before `boot()` removed that subtree — `display:none` hides
an iframe, it does not stop it fetching. So the export's "phones get a poster" never
saved the bytes, and neither did the click-to-play modal nobody had opened.
`loading="lazy"` suppresses both template copies while the iframes React actually mounts
still load. Vimeo documents per visit: **2 → 1** where the video plays, **2 → 0** where
it does not. FCP improved 468ms → 336ms as a side effect.

### Hero video on phones

The export gated the video off below 760px. It now plays, gated on `navigator.connection`
instead — skipped under Save-Data or a 2g estimate, read once so a mid-session estimate
change cannot swap the iframe in and out, and initialised to "no video" so nothing is
fetched before the check runs. **`navigator.connection` does not exist on Safari/iOS**,
so iPhones always get the video; there is no platform API to do better.

## Readability and the mobile type scale

The page reads as crowded on a phone and its muted text was below WCAG AA. Both are
measured, both are fixed in `READABILITY_CSS` and `improveReadability()` in the build.

**Contrast.** Composited over `#FAF8F5`, the export's muted tiers measured 4.01:1
(`--color-text 55%`, x2), 4.42:1 (58%, x12), 4.72:1 (60%, x3) and 5.05:1 (62%, x2)
against a 4.5:1 requirement — 19 declarations, all of them `color:`. They now collapse
onto one 70% tier at 6.66:1. Nothing distinguishes 4.01 from 5.05 to a reader, and the
hierarchy that carries meaning is the one above it: 70 < 72 < 78 < 80 < 86 < 100. The
four `8%` uses are `border-bottom` hairlines and are deliberately untouched. The same
three failing values appear in `templates/thank-you.html` and got the same floor.

**Type on phones.** The export ships **one media query for the whole site**
(`prefers-reduced-motion`); everything else is `clamp()` and `auto-fit`, which scales
layout but not type. So a phone rendered the desktop scale verbatim — 13px x67
(uppercase labels tracked at 0.14em), 15px x56 — and every `clamp()` floor tuned as a
desktop minimum became a phone's fixed value. Below 760px, the export's own `isPhone`
breakpoint, 13px goes to 14px, 15px to 16px, body leading from 1.50 to 1.6, and the
eyebrow's `line-height: 12px` under a 13px font — a leading *smaller than the type*,
which collided with itself the moment the label wrapped, as the hero eyebrow does at
every phone width — to 1.35. Section padding pins to its 48px floor on a phone (6vw is
23px at 390) while the cards inside are padded 24px, so a section break read barely
stronger than a card edge; it goes to 68px. Desktop keeps its sizes and its 86px
rhythm; only the contrast floor crosses the breakpoint.

**How the rules target.** They key off the inline styles the design already writes,
because the export sets every dimension inline and there is no class to hang them on.
That is safe for **lengths** but not for **colours**: the DC runtime parses each style
attribute into a React style object and re-serialises it through CSSOM, which rewrites
`#141414` to `rgb(20, 20, 20)` — the reason the export's own `[style*="#141414"]`
rescue rule matched nothing — while leaving lengths and `clamp()` expressions
byte-identical. Verified in the built page: `[style*="font-size: 15px"]` matches 38
elements on a phone, `[style*="#141414"]` matches 0. If a re-export ever changes that,
the fallback is the pattern used everywhere else here — count-asserted `data-` hooks
added by the build.

### The hero's dead space

The hero is `min-height: clamp(600px, 82vh, 880px)` with `align-items: end`, holding a
block padded `clamp(88px, 11vh, 150px)` on top. It bottom-aligns ~510px of content
inside a box sized to the viewport, so the leftover stacked on top of the padding:

| viewport | header to eyebrow, before | after |
|---|---|---|
| 390 x 844 | 138px | 34px |
| 360 x 800 | 88px | 32px |
| 430 x 932 | 210px | 37px |
| 768 x 1024 | 330px | 41px |

Both levers were needed — dropping only the padding hands the space straight back to
the grid. Carried to 900px rather than 760px because a portrait tablet had the worst of
it.

### Reviews open with three, not six

The section rendered 6 of 12 and hid the rest behind a "See more reviews" button that
already existed, driven by state that already existed. Three of the visible six moved
into that hidden grid: no new state, no new markup, nothing deleted, and the control's
label already covered both directions. On a phone the grid is one column, so this took
three full cards of near-identical praise out of the scroll. The 4.9 aggregate and the
screenshot marquee, both above it, still carry the proof.

This was the only progressive-disclosure headroom left. The page renders **1,095
words** — a normal length; the 1,800-word figure that a template count suggests
includes every collapsed FAQ answer, all five kitchen tab panels and all twelve
reviews. FAQ is an accordion, the kitchens are tabbed and reviews are now trimmed; the
pain cards, the benefits band and "Who it's for" are the sections doing the
persuading, so they stay open.

### The primary button, one step down its own ramp

`#FAF8F5` on `--color-accent` `#B07A1C` measured **3.51:1** against AA's 4.5:1, on
all 13 amber buttons — every "Schedule a Tour", the sticky bar, the skip link. No new
colour was needed: `--color-accent-600` `#96661A` is 4.70:1 and was already the
button's own hover value, so the whole ramp shifts one step inside the palette the
design system ships.

| state | before | after | label contrast |
|---|---|---|---|
| rest | `--color-accent` `#B07A1C` | `--color-accent-600` `#96661A` | 3.51 -> **4.70** |
| hover | `-600` | `-700` `#7A5216` | **6.50** |
| active | `-700` | `-800` `#5C3D12` | **9.29** |
| border | `--color-accent` | `-600` | |

Nothing else amber changes — the survey markers, the stars, the rail and the `-400`
eyebrows on the dark bands all still read `--color-accent`. The rules live in
`rewriteDesignSystemCss()` rather than the helmet block because the design-system
stylesheet is a `<link>` in `<head>` and the helmet `<style>` lands elsewhere in the
cascade: same specificity, so source order would decide, which is not something to
leave to chance for the page's primary call to action.

**This surfaced a bug the dark band had introduced.** `[data-band="dark"]` remaps
`--color-accent-700` to `#D9AB56` so the benefits sheet's numerals clear AA on
black — and `.btn-primary` reads that same token for a state. Inside a dark band the
button therefore resolved to `#D9AB56`: a **2.00:1** label, worse than the resting
state this change was made to fix. It was on `:active` before and would have moved to
`:hover`. One rule restores the token inside the button —
`[data-band="dark"] .btn-primary { --color-accent-700: #7A5216; }` — for the same
reason `--color-bg` is left alone on that band: the CTA must be identical on every
ground. Verified across all 13 buttons, 5 of them on dark bands: `-700` now resolves
to `#7A5216` everywhere.

The accessibility panel's high-contrast mode redefines `--color-accent` and
`--color-accent-700` at `:root` but not `-600`, which is now what the button paints
with, so `--color-accent-600: #5c4008` (9.58:1 on white) was added to that rule —
otherwise the page's main call to action would have been the one thing the mode
could not reach.

### A placeholder trap, closed before anything fell into it

Worth being precise about, because it is easy to misread as a live bug: **no input on
the site has a `placeholder` attribute**. Every field carries a visible label above
it, which is the better pattern, and nothing renders through the export's
`::placeholder` rule today.

But that rule is a single one for the whole site, and the closing form sits on the
`#141414` band with `background: color-mix(in srgb, #FAF8F5 8%, transparent)` — a
field resolving to `rgb(38, 38, 38)`. A 42%-black placeholder over that resolves to
`rgb(31, 31, 31)`: **1.06:1**, invisible. Adding one placeholder to the page's
primary conversion form would have produced exactly that, silently. The global value
is now 64% (5.12:1 over the light form's `--color-surface` field) and the dark form
has its own light variant keyed on the `data-form="end"` its inputs already carry.

### A guard for the font-swap window

`font-display: swap` renders the fallback first, and the fallback's "No construction."
measures 413px where Barlow Condensed measures far less. The hero is a grid, and a grid
item's automatic minimum size is its min-content width, so for the length of the swap
the **whole document scrolled sideways** — 451px wide at every viewport from 320 to
414. `min-width: 0` on the hero block plus `overflow-wrap: break-word` on the headline
fixes it; both are inert once the real font lands.

## Mobile navigation

There was none. The header's `<nav>` is wrapped in `<sc-if value="{{ isDesktop }}">` and
`isDesktop` is `matchMedia('(min-width: 1000px)')` — so **every viewport under 1000px
rendered no navigation at all**, phones and portrait tablets alike. Not a collapsed menu, no
hamburger: the five section links simply did not exist below that width.

`addMobileNav()` adds a button and a panel, wired through the runtime's own state machine
exactly as `moreReviews` is — state, handler, render values, `<sc-if>`. The links are
generated from one `NAV_LINKS` list so the two menus cannot drift apart.

Three decisions worth keeping:

**The button is unconditional markup hidden by a media query**, not an `<sc-if>` on a state
value. `isDesktop` starts optimistically `true` and is corrected in `componentDidMount`, so a
state-gated button would blink into existence on every phone load. Verified: across 40 frames
sampled from navigation onward, zero show both the hamburger and the desktop nav.

**The panel is `position: absolute` inside the sticky header**, not another line in its flex
row. The header is `position: sticky`, and a stuck sticky element still occupies its flow box
up-page — so growing it would push the whole document down by the panel's height while the
scroll position stayed put, and the content under the reader's thumb would jump. Verified: a
content element's box and the document height are identical before and after opening.

**The outside-click listener runs in the capture phase.** This one cost a debugging round. In
the bubble phase it fires *after* React has re-rendered, and the button's own click swaps its
hamburger icon for a close icon — so `ev.target` is the `<path>` that render just detached,
`closest()` on an orphaned node returns `null`, the "was this inside the header?" test fails,
and the menu closed in the same click that opened it. Running first means the DOM is still
intact and `this.state` is still the pre-click value: the opening click sees `navOpen` false
and bails, and a click on the button while open is inside `<header>` and bails too, leaving
React's own toggle to close it.

### The header row, and two of them

The header reads wordmark, then Schedule a Tour, then the menu at the right-hand end. The
wordmark carries `margin-right: auto` and the button `margin-left: auto`, so the free space
splits evenly either side of the CTA — measured at 36px each at 390px, 50px each at 430px —
and it sits in the middle rather than flush against the menu.

Adding the button had pushed the row past a small phone's width. It is `var(--edge)` +
wordmark 105 + gap 20 + button 48 + gap 20 + CTA 139 + `var(--edge)` = 372px, so **at 320
and 360 the CTA wrapped to a second line and the sticky header doubled from 69px to 116px**.
Tightening the gap to 12px, the CTA's side padding to 13px and the button to Apple's 44pt
minimum brings the row to about 342px, which fits from 360 up. Below 350px it still does not
fit, and there the CTA is the one to drop: the hero's own full-size Schedule a Tour sits
about 40px underneath it, and the bottom bar carries one from 77px of scroll — a 116px
sticky header costs more. All of it is measured against the previous build; desktop boxes at
1000 and 1440 are byte-identical.

**The site header is not the only `<header>`.** The benefits sheet has one for its
"Sheet 02" strip, so `header`, `header > div` and `closest('header')` all match two
elements. The CSS above was harmless by luck — that strip has no `<div>` child and no
primary button — but the outside-click test was not: it reads as "did this tap land in the
site header?", and a tap on that strip satisfied it and left the menu open. Everything
meaning "the site header" keys off a `data-siteheader` hook the build adds.

The menu also closes on Escape, on a link, and on a breakpoint change — the last so the
button's `aria-expanded` can never disagree with a panel the media query has hidden.

## The sticky CTA comes and stays

It was meant to appear past the hero and step aside for the closing form. Two things were
wrong with that.

**`#hero-sentinel` is named for the hero but sits below the partners strip and the
how-it-works list**, two sections further down. Measured on a 390x844 phone: the bar did not
appear until 13% of the page had scrolled.

**The step-aside fought the spacer.** The fixed bar needs a 76px spacer to clear the footer,
and that spacer was `<sc-if value="{{ showSticky }}">` — *inside the document*. So dropping
the bar shortened the page, which moved the scroll position, which moved `#tour` back across
its observer's 0.15 threshold, which put the bar and the spacer back. A feedback loop, worst
on a short viewport where 76px is a large share of the screen.

Sampling the bar at 41 scroll positions from top to bottom, before and after:

```
before  ......#################################..   2 transitions, document 15441 <-> 15517px
after   .########################################   1 transition,  document 15517px, fixed
```

`showSticky` is now just `s.scrolled`; `scrolled` keys off `<main>` with an 8px/-16px
hysteresis so the bar arrives within about 77px of scroll and cannot chatter at the boundary;
the `#tour` observer and its state are gone; and **the spacer is unconditional**, so the
document height is constant. The read stays `getBoundingClientRect()`-based, which is what the
export was reaching for with a sentinel — it does not assume the viewport is the scroller —
and the scroll handler is `requestAnimationFrame`-guarded now that it alone decides the bar.

A bar that never stands aside does sit over the bottom 77px of the closing form. Verified that
this traps nothing: all four inputs and the submit button clear the bar when scrolled to, and
the submit button is the topmost element at its own centre. Restoring the step-aside is one
term in `showSticky`.

## The chat widget

`scripts/chat-widget.mjs` holds a floating chat, injected into every landing page by
`addChatWidget()`. It is **a conversational lead form, not a chatbot**: a fixed sequence
of five questions, validated the way the page's own form validates them, submitted through
`window.__onSendLead` — the same seam the inline form and the lead modal on `/` use. Only the
`form` field differs: `'chat'`, joining `'mid-page'`, `'end-of-page'` and `'modal'`, so
chat leads are distinguishable inside one stream rather than living in a parallel one.

| # | The bot asks | Fills | Required | On a bad answer |
|---|---|---|---|---|
| 1 | We're ŌN Kitchens. Tell us what you cook and how much of it — we'll point you at the kitchen that fits. | `note` | yes | *Tell us a little about what you cook.* |
| 2 | Got it. What's your full name? | `fullName` | yes | *Please enter your full name.* |
| 3 | And the best number to reach you on? | `phone` | yes | *Please enter a phone number.* / *Please enter a 10-digit phone number.* |
| 4 | Your email? | `email` | yes | *Please enter your email.* / *That email address does not look right.* |
| 5 | Last one — your business name, if you have one. | `business` | no, with a **Skip** button | never validated, as in the form |

Rows 2 to 4 are the form's own messages, character for character, applied in the same order
by the same rules — a 10-digit floor after stripping non-digits, the same email regex. A
lead the form would accept and the chat would not, or the reverse, would be a bug.

**The one field the form does not have** is row 1. The site collects no message or
description, so rather than ask the opening question and throw the answer away,
`leadSenderScript()` gained an optional `note` key. It is additive: the two forms pass no
`note`, `JSON.stringify` drops undefined keys, and their bytes on the wire are unchanged —
asserted against the real shipped sender, not a re-implementation.

**The widget builds its own DOM and appends it to `<body>`.** This is the decision that
matters. Everything inside `<x-dc>` belongs to React, which re-renders the whole tree on
every scroll-threshold crossing, every media-query change and every five-second gallery
tick — reconciling a half-finished transcript back to nothing. `document.body` is outside
`#dc-root` and React never reaches it. Open state still lives in a `data-on-chat` attribute
on `<html>`, the pattern the mobile menu and the lead modal established.

The chat does not navigate to `/thank-you`; it closes in the panel with the same promise the
rest of the site makes — *One of our team will call you shortly* — and swaps the composer
for a **Back to the page** button. **No phone number appears**: it is commented out in 40
places across the repo and stays that way.

Panel 360px wide above the button on a desktop; below 760px a bottom sheet capped at 86dvh,
the same treatment the lead modal gets, and there the button hides so it cannot float over
its own transcript. Bubbles and panel are square like everything else; only the two floating
launchers are round. User bubbles take `--color-accent-700` `#7A5216` at 6.5:1, not the
brighter `--color-accent-600`, which measures 4.70:1 and leaves nothing in hand.

The button nudges every eight seconds until it has been opened once. That stops under
`prefers-reduced-motion` and under the accessibility panel's own **Stop motion** setting,
whose universal `animation: none !important` reaches it without any help.

## The accessibility launcher

It moved to the **bottom-left** and became **round**, freeing the bottom-right corner for
the chat. `moveAccessibilityLauncher()` rewrites two inline styles in the read-only export:
the container flips `right` to `left` and its `align-items` from `flex-end` to
`flex-start`, so the panel that grows above it anchors to the left edge instead of hanging
off the right one; and the button takes `border-radius: 50%`.

The radius has to be inline. The design system squares every control in a single line —
`.card, .btn, .input, .tag, .seg, .dialog { border-radius: 0 }` — and an inline style is
the only thing that beats it without an `!important`. The page is otherwise entirely square
by design, so rounding is a deliberate break, and a legible one: the two launchers are a
layer floating over the page, not part of its blueprint grammar. The panel stays square.

## The footer credit

`addFooterCredit()` adds one line as a new bottom row of the footer:

> Site developed by **Sabatier Group LLC** · AI Digital Marketing Solutions

with the company name linking to the studio's Instagram. It runs inside
`buildLandingPage()`, so `/` and `/lp` get it from one place; `/thank-you` carries the
same line as a `.credit` rule in its own template, since that page has no `<footer>` and
is styled with classes rather than the export's inline styles. `/404` does not carry it.

The export's footer is a grid — brand, the location, Contact — that simply stops. There is no copyright line, no legal row, nothing beneath it, so this is a
new row and it takes a hairline above it to read as one rather than as a fifth orphan
column. Nothing else in it is a new decision: `grid-column: 1 / -1` spans the grid the
footer already has, so the row inherits its width clamp and `--edge` padding instead of
duplicating them; the 13px/24px type, the hairline and the 70% muted tier are copied from
the smallest print already on the page; and the link carries no colour of its own,
inheriting `a { color: var(--color-accent-700) }` — the same `#7A5216` as the footer's
other link, which measures 6.5:1 on `#FAF8F5`.

Two details worth knowing:

**The accessibility launcher owns the rightmost 70px of the viewport** — it is fixed at
`right: 16px` and 54px wide. Without a reservation, one line of this sentence ran under
it at 320px and 360px (17px and 19px of overlap; measured per line box, not eyeballed).
The paragraph reserves that column with `padding-right: 70px` rather than tuning a
breakpoint, so it stays true whatever a font swap does to the wrap points; above a phone
the line has wrapped long before it and the padding costs nothing. It is the first footer
content long enough to reach that column — the existing "Schedule a tour" link never did.

**`data-tap="footer"`** reuses the rule the other footer link already relies on
(`display: inline-block`, `scripts/build.mjs`): against a 24px line box that makes the
link's own box 24px tall, which is what keeps "nothing under 24x24" true. The
`aria-label` repeats the visible text before naming the destination, so voice control
still matches what is on screen (WCAG 2.5.3) while a screen reader is told where the link
goes.

The pass runs after `widenDesktopLayout`, so its markup is never seen by the passes that
assert counts against the pristine export, and it anchors on `</footer>` — which occurs
exactly once, a fact `replaceExactly` proves on every build rather than assuming.

## The campaign landing pages

`/ghost-kitchen`, `/catering-health-permit` and `/fda-food-facility-registration` are `/`
itself, cloned for three searches it does not open by talking about: someone running
delivery brands, someone whose catering health permit is blocked on an approved kitchen,
and someone who needs an FDA-registered facility. The page already answers all three. Only
the hero and the two SEO tags differ, so each visitor arrives at a page written for what
they typed and then reads the page that already converts.

**They are three entries in `PAGES`, not three copies of anything.** That registry exists
for exactly this, and everything else rides `buildLandingPage()`: Google Tag Manager, the
favicon, the `/thank-you` redirect, the lead sender, the chat widget, the mobile nav, the
sticky CTA, the footer credit and the accessibility launcher. The proof is the diff — each
page differs from `index.html` by five things and nothing else:

```
<title>                       the page's own
<meta name="description">     the page's own
var PAGE = "…"                the slug it sends with every lead
the eyebrow span              copy, plus a wrap-safe line-height
the three <h1> spans          copy, accent on line three preserved
```

| page | slug | H1 |
| --- | --- | --- |
| `/` | `main` | A certified kitchen. / No construction. / **No waiting.** |
| `/ghost-kitchen` | `ghost-kitchen` | A delivery-ready kitchen. / Run your brands. / **No dining room.** |
| `/catering-health-permit` | `catering-health-permit` | A catering kitchen. / Health Dept. approved. / **Permit-ready today.** |
| `/fda-food-facility-registration` | `fda-food-facility-registration` | A registered facility. / FDA and organic. / **Ready to produce.** |

Bold is the third line, which the export paints in `--color-accent-400`. `heroOverride()`
keeps that span's style verbatim while swapping its text: a clone that lost the accent would
read as a different design rather than the same one.

**Routing.** Flat files, so Amplify serves `ghost-kitchen.html` at `/ghost-kitchen` with no
redirect hop and no trailing slash — the same mechanism `/lp` and `/thank-you` use. Nothing
to configure in the console.

**The eyebrow's line-height is raised from 12px to 18px on these pages and only these
pages.** The export sets `line-height: 12px` against `font-size: 13px`, which is fine for
the one line it was written for; every campaign eyebrow names the location, so all of them
wrap on a phone, and 13px glyphs on 12px leading collide. Raising it in the shared pipeline
would have pushed `/`'s own headline down six pixels on desktop, and `/` does not move.

**All three are indexable**, which is a decision and not the safe default. Four near-
identical pages compete with each other in search; the reason to accept that here is that
each targets a phrase the others do not rank for and carries its own `<title>` saying so.
If Google collapses them, the fix is self-referencing canonical tags and a sitemap — see
"Known gaps".

**Guards.** `heroOverride()` uses `replaceExactly`, so a re-export that changes the hero
fails the build with the anchor quoted rather than silently shipping the old headline; a
`hero` with other than three lines, or a `PAGES` entry with no `slug`, fails with a sentence
saying which. The meta descriptions are reader-facing text, so the existing copy sweep
applies to them too: an em dash or a closed location in one of them fails the build.

## /van-nuys

The page every Van Nuys ad points to, built from the developer brief of 9 Dec 2026. It is
a `PAGES` entry like the three campaign pages (`slug: 'van-nuys'`, so its leads arrive with
`page=van-nuys` and the full `pageUrl`), served at `/van-nuys` from a flat `van-nuys.html`
with no redirect, and it has its own variant, `variants/van-nuys.mjs`. That variant runs the
home page's variant first and then changes only what is specific to Van Nuys, so
`variants/shortened.mjs` is untouched and `/`, `/ghost-kitchen`, `/catering-health-permit`,
`/fda-food-facility-registration`, `/lp` and `/thank-you` build byte-for-byte as before.

What differs from the home page:

- **Head:** the brief's title and description, `<link rel="canonical">` to
  `https://onkitchensla.com/van-nuys`, and a `LocalBusiness` JSON-LD block (named
  "ON Kitchens – Van Nuys", spelled as the brief gives it).
- **One `<h1>`.** The template prints the headline three times (the static stand-in, the
  desktop headline and the phone headline). The desktop one stays `<h1>`; the other two are
  `<div>`s with the same look, the phone one with `role="heading" aria-level="1"` because the
  desktop `<h1>` is `display: none` on a phone.
- **Copy:** eyebrow, headline and sub-headline; the facts row shows the street address; a
  "kitchen in the Valley" section after the partner logos; "What is in the Van Nuys kitchen";
  "Who cooks here" (the brief's four lines); "Hourly or monthly" and "Permits and Health
  Department"; a location card with the address, "Get directions" (Google Maps) and "Call";
  the brief's FAQ; the footer address; the sticky bar. The last line of the location section
  links to `/`: "our 24/7 kitchen near USC, 1870 W Washington Blvd".
- **No unconfirmed claims.** "24/7" and "free gated parking" are true at USC and not yet
  confirmed for Van Nuys, so the hero badge, the "how it works" step, the sticky bar and the
  "Also included" list that state them are not on this page.

**The facts still to confirm live in one object**, `VAN_NUYS` at the top of
`variants/van-nuys.mjs`: hours, parking, `has247`, hourly price, monthly minimum, booking,
kitchen sizes, equipment, schema.org opening hours, and the photos. A field left `null` keeps
its row, badge or FAQ answer off the page; fill it in and rebuild, nothing else changes. The
photos are the site's existing kitchen photographs until real Van Nuys ones arrive (alt text
describes what is in them and says nothing about where they were taken).

**Guards.** `assertNoPlaceholders()` fails the build on any `TODO_` or `CONFIRM` string.
`assertVanNuys()` proves, after the copy pass, one `<h1>`, the canonical, a parseable
`LocalBusiness` JSON-LD, no "Central Los Angeles" in the copy and USC exactly once.
`STALE_LOCATIONS` still bans Van Nuys, Stagg St and the rest on every other page;
`LOCATION_PAGES` exempts this page for the identifiers it is about.

### /van-nuys: image delivery and the inlined stylesheet

PageSpeed work scoped to `/van-nuys` only; every other page builds byte-for-byte as before.
`optimizeDelivery()` at the end of `variants/van-nuys.mjs` points this page at NEW files that sit
next to the originals (the originals are untouched):

- **Hero (LCP):** `kitchen-hero-1600.webp` (same 1600x900 frame, WebP q75) everywhere, and on a
  portrait phone `kitchen-hero-m.webp`, the 1125x900 centre slice that `object-fit: cover` shows
  there anyway, at full resolution. Both images (the static stand-in and React's) are
  `<picture>`s with the same media query, and two `preload`s scoped to that media keep it at
  one high-priority fetch.
- **Gallery, video poster, review screenshots:** `srcset`/`sizes` over resized copies
  (`walk-in-480/740/960`, `prep-rail-*`, `delivery-line-*`, `prep-rail-opt-480/740`,
  `reviews/<name>-400/560`).
- **Partner logos:** `partners/<name>-192.webp` (2x their 96px maximum) with `width`/`height`.
- **Design-system stylesheet:** the render-blocking `<link>` in `<head>` is replaced by the same
  CSS inline. The second `<link>` inside `<helmet>` stays: React appends it after mount and it
  decides `--font-heading`/`--font-body` from then on, so removing it changed computed styles.

Variants are generated from the originals with Pillow (the script used is in the PR that added
them); re-run it if an original image changes.

## The /lp duplicate

`/lp` is the original landing page, kept at a secondary URL — see "The old `/lp2` address"
below for how it got there. Both `/` and `/lp` are built by the same `buildLandingPage()`
from the same design export through the same transforms, so anything fixed for the shared
pipeline — a bug, a performance change, an accessibility change — reaches both for free and
is never written twice.

**Everything that makes `/` diverge from `/lp` goes in `variants/shortened.mjs`**, and
nothing in that file can affect `/lp`. It exports one function:

```js
export function transform(html, { replaceExactly }) {
  // shortens, resequences and adds the lead modal + chat-driven CTAs — see below
}
```

It receives the **finished** HTML — after every shared transform, after the corner strip, the
grid guarding and the desktop widening — and returns what gets written. Running last is
deliberate twice over: an override reads as "the shared page, then my change", and edits there
cannot trip the count assertions the shared passes make against the pristine export (add a
wrapper and you would otherwise break `widenDesktopLayout`'s "exactly 18"). Use the
`replaceExactly` passed in for anything anchored to the export's markup — it throws on a
count mismatch instead of silently doing nothing.

**One guard.** The noindex meta on `/lp` is asserted on every build: a duplicate competing
with the original in search is the one way this can quietly cost something. (This used to be
paired with a byte-equality check between the two pages, retired along with `index.html`/
`lp2.html`'s roles: it only ever ran while the override was a no-op, and the shortening
transform never is one, so it never actually ran its comparison. The two build calls can
only diverge via the `robots`/`variant` values passed at their call sites in `main()` — both
visible side by side there.)

**Search.** `/lp` carries `<meta name="robots" content="noindex, nofollow">`. It is
deliberately *not* paired with a `Disallow` in `robots.txt` — blocking the crawl would stop
Google ever reading the noindex, which is the opposite of the intent — and not paired with a
canonical either, which Google treats as a contradictory signal alongside noindex.

**Routing.** `lp.html` is a flat file, so Amplify serves it at `/lp` the same way
`thank-you.html` is served at `/thank-you` — no console rule needed, and `customHttp.yml`'s
`**/*.html` cache rule already covers it. One thing worth knowing: `support.js` re-fetches
`location.href` at boot to re-read its own template, and that refetch is what recovers the
camelCase attributes — lose it and `noValidate` goes with it, and the browser's native
validation replaces the designed inline errors. Confirmed working at the extensionless
`/lp`: both forms still report `noValidate === true` and still show "Please enter a 10-digit
phone number." rather than a browser bubble.

**The old `/lp2` address still works.** `/` and `/lp` used to be `index.html` and `lp2.html`;
`site/lp2.html` is now a small static page, outside the design-export pipeline entirely, that
sends visitors on to `/` — a synchronous `<script>` in `<head>` (fires before the body even
renders), a `<meta http-equiv="refresh">` fallback for JS-off visitors, and a visible
"Continue →" link for the rest. It exists so nothing that already linked to `/lp2` breaks,
and carries its own noindex for the same reason `/lp` does.

### What / has that /lp doesn't

Measured against `/lp` at 390px: **15,674px → 11,282px, −28.0%**, on 867 rendered words
instead of 1,084. The hero (617px) and the reviews section (1,371px) come out
byte-identical — asserted, not assumed.

That figure was −31.6% (10,714px) before the lead form. Folding the photograph into the
form as a column rather than a full-bleed band above it gave most of the difference back:
the section carries a form and a picture in 885px on a phone, where the band alone used to
cost 932px. The trade is deliberate — a page 5% longer than the leanest version, with a
place to convert two-thirds earlier.

The diagnosis behind it was that the page's problem was not length but repetition:
`certified` ×7, `permitting` ×7, `24/7` ×5, `construction` ×4, `hood` ×4, `walk-in` ×4.
The middle said five things five times, so the eye never felt it was making progress.
Almost everything cut was already stated somewhere else; the counts are now 5 / 4 / 3 /
3 / 3 / 3.

Structurally: the pain section moves above "How it works", so the problem is established
before the process (the export had them the other way round); "Our mission" comes out;
the facility list folds into the kitchens section as four labelled lines instead of four
bordered cards; the export's duplicate mid-page lead form becomes a CTA strip and moves
up ahead of the film section, with a purpose-built one added later at the pivot (below); the FAQ drops from eight questions to four, with "What does it
cost?" moving from last to first; and the location map comes out of the markup, which
also drops two Leaflet iframes and their OpenStreetMap tile traffic.

The reviews section moves from roughly 70% of the scroll to fifth block on the page,
straight after the photograph below. On `/lp` six sections talk about the building before
anyone else vouches for it; here the order is *this is your problem* -> *this is you, in
the kitchen* -> *these are the 380 people who did exactly that*. The section itself is
moved, not rebuilt: it still measures 1,371px and its text is byte-identical to `/lp`'s,
which the build proves rather than assumes.

`assets/could-be-you.webp` — the photograph with **THIS COULD BE YOU**, **AND THIS COULD
BE YOUR KITCHEN** and **YOUR LOGO COULD BE HERE** burned into it — moves to the pivot,
where it is the left column of the lead form section. The page reads *here is your
problem* -> *here is the alternative, as a photograph rather than a claim, with the form
beside it* -> *here are the people who took it*.

It shipped full-bleed between the pain section and the reviews for a while, and that was
wrong twice over: 932px of photograph with nothing to do next, and a headline underneath
that read as unrelated to it. The picture is the argument for the form, so the two belong
in one frame, sized against each other. It carries `width`/`height` so the browser
reserves the space, and no heading of its own — the annotations are the headline.

**`object-fit: contain`, never `cover`.** The whole argument is text burned into the
frame's edges, so cropping eats it: at `cover` the first two words of each annotation were
gone. `contain` fits the whole picture and centres it, and the leftover is the section's
own `#141414`, so there is nothing to see where the image is not. Asserted, because a
future tweak to `cover` would look fine in a thumbnail and silently destroy the point.

For interactivity, three stacked lists — the pain cards, the audience rows and the
process steps — become horizontal scroll-snap tracks, and the five equipment tabs scroll
in one row instead of wrapping to three. All four rows carry the same two affordances: a
"Swipe for more" hint, and a mask that fades the row's right edge, which is the idiom the
partner marquee on this page already uses. All CSS: no new runtime state, so nothing to go
wrong when the DC runtime re-renders.

Every phone behaviour now begins and ends at one width. The four had drifted apart — tabs
at 620px, the type scale at 760px, the tracks at 900px, the nav at 1000px — so a tablet
between roughly 680 and 900 got phone carousels with cards sliced mid-word and no hint
that they scrolled. Tabs and tracks move to the site's own `isPhone` breakpoint, 760px,
where above it they fall back to the responsive `auto-fit` grids they already carry
inline. Swept 320 → 1280 in fifteen steps: no document overflow at any width, the header
on one line at every width, and tabs and tracks reporting the same mode as each other
everywhere.

**The scroll reveal does not run inside a track,** which was a real bug rather than a
polish item. The reveal hides everything below the fold and un-hides it when it crosses
the *viewport*; a card parked off the right edge of a track never crosses it. Measured on
a phone after scrolling the page end to end: two of the four pain cards and two of the
four process steps were still at `opacity: 0`, invisible for the whole visit, and then
slid up from 18px below on a 90ms stagger the moment a swipe brought them in — under the
reader's thumb. That is what "the section dances" was. Inside a track the swipe *is* the
reveal, so the entrance is dropped there; the section around it still fades in, and above
760px, where these are ordinary grids again, the reveal runs exactly as it does on `/lp`.
The tracks also drop from `scroll-snap-type: x mandatory` to `x proximity`, so a late
web-font swap can no longer yank a half-read track back to a snap point.

**Two conversion changes on top of that.** The 4.9 / 380+ rating now sits directly under
the hero CTA — it used to live at ~55% of the scroll inside the reviews section, where a
first-time visitor never reached it before deciding whether to keep reading. Its stars take
`--color-accent-400` `#D9AB56`, not the brand `#B07A1C`, which measures 2.0:1 on the hero's
dark band.

And every CTA now opens a lead modal instead of scrolling to the closing form. All nine
`a[href="#tour"]` are caught by one delegated listener — the sticky bar's CTA is the same
markup, so it needs no separate wiring — and open state lives in a `data-lp2-modal`
attribute on `<html>`, the one place the DC runtime's re-renders cannot reach. The modal
takes the same three steps the inline form takes (`sessionStorage`, `window.__onSendLead`,
redirect to `/thank-you`), so the lead lands in the same place with the same UTM capture;
only `form: 'modal'` differs, so modal leads can be told apart downstream. Validation is
copied verbatim from the runtime's `validate()`, same rules and same four messages.

On a phone the modal is a bottom sheet, not a takeover. It used to be `inset: 0` — edge
to edge, the page gone behind it — so the only way back was a 44px X in the corner and
nothing on screen said the site was still there. Capped at `86dvh` it leaves a band of the
dimmed page above it, which is both the signal that the page is still there and the tap
target that closes the form: the backdrop handler always closed on a click outside the
panel, there was simply no backdrop left to click.

Two things that had to be forced rather than declared, both cascade/runtime traps worth
knowing about: `noValidate` is set imperatively on every open, because `type="email"` with a
malformed address makes the browser refuse to fire `submit` at all — the handler never runs
and the reader gets a native bubble instead of the page's own message. And the panel does
not carry `.blueprint`: that class sets `position: relative`, which beat the panel's
`position: absolute` and left it in the flow at content height instead of filling the sheet.
The hairline is drawn directly instead.

The inline `#tour` form stays where it is. With scripting off, every CTA is still an anchor
to a working form.

Still missing, and only the client can supply them: a price (the page has no number
anywhere), the phone number (present in the code, commented out in 40 places) and a
risk-reversal line on the tour.

Every page submits to the same `/thank-you`, and which page a lead came from now travels
with it as the `page` field — see "The campaign landing pages" and the payload table below.

### The mid-page lead form

`/` carries a second real form, at `#tour-form`, between the pain section and the reviews.
Until it existed the only way to convert above the footer was a CTA that opened the modal,
which is a fine way in for someone who has decided and a worse one for someone merely
persuaded.

**The "this could be you" photograph is the section's left column**, not a band above it.
The picture is the argument for the form, so they share a frame and are sized against each
other — equal columns, top edges aligned. See the `could-be-you.webp` note above for why it
is `contain` and never `cover`.

**Below 760px the ask comes first and the photograph follows it**, via a single `order` on
the figure. Stacked, the picture costs a whole screenful before the reader reaches anything
they can act on; underneath, it reinforces an ask they have already read. Only the order
property moves, so the desktop layout cannot be affected — and the reordered element is a
non-focusable `<figure><img>`, with everything interactive staying inside `.lp2-mid-ask` in
DOM order, so nothing about focus sequence changes.

The copy is a question the reader is already asking, then the instruction:

> **Ready to see your kitchen?**
> Leave your details and we'll call you to schedule a tour.

Short on purpose. Two earlier drafts explained the offer here, and by this point the page has
already made that case three times, so anything past the ask is delay. It carries no promise
about call timing either, which is one less thing for someone to have to keep.

It sits at the pivot on purpose: the photograph creates the want, 380 reviews answer the
doubt, and the ask belongs between them rather than after both. On a phone that moves the
first place a visitor can leave their details from roughly 100% of the scroll to about
30%.

**This is not the form step 4 removed**, though it is worth reading that step's comment,
which argued a landing page needs one form and the middle needs a way in rather than a
second identical ask. Three things answer it: 550px on desktop instead of 1,142px, a
position between the want and the proof rather than ahead of both, and a headline that is
deliberately not the closing form's.

**It shares the modal's machinery rather than copying it.** `leadField()` / `leadFields()`
build both forms' markup, and one delegated `submit` handler in `LP2_MODAL_JS` validates
both — keyed by a `FORMS` map from form id to `{ prefix, tag }`. The file's own rule is
that a form rejecting input differently would be worse than not having it, so the
validator is shared rather than duplicated. Fields are prefixed `lp2-mid-` so nothing
collides; the honeypot comes with them.

Leads are tagged `mid-page`, the same value `/lp`'s own mid-page form sends, so nothing
downstream needed changing — `pageUrl` tells the two apart.

**Two competing controls stand down while it is on screen.** The sticky CTA bar covers the
bottom ~76px of a phone viewport, which is where the submit button sits while someone is
typing, and its own "Schedule a Tour" opens the modal — so a thumb aiming for BOOK MY TOUR
could throw a third form over the one being filled in. The chat launcher is the same
problem in miniature. Both are hidden by CSS under a `data-lp2-atform` flag on `<html>`;
the accessibility launcher stays, because hiding an accessibility affordance to tidy a
layout is the wrong trade.

Hidden with CSS, never unmounted: the export used to drop the bar when `#tour` was visible
and that caused a documented feedback loop, because the bar's in-flow spacer changed the
document height, which moved the scroll position, which re-crossed the threshold. The bar
is `position: fixed` and the spacer is untouched, so visibility costs no layout — asserted
by measuring the document height through the toggle.

The flag is set by a scroll listener that re-queries `#tour-form` each time, **not** by an
IntersectionObserver holding a reference to it. The variant's script runs before the DC
runtime mounts, so an observer would be watching the node inside `<x-dc>` — which React
then replaces, leaving it observing a detached element. That was measured failing before it
was fixed.

### One location

**Superseded on the four v2 pages (Dec 2026).** The business runs two kitchens again, and
task 1 of the developer brief of 9 Dec 2026 puts both in `#locations` on `/`,
`/ghost-kitchen`, `/catering-health-permit` and `/fda-food-facility-registration`: Van Nuys
(15136 Stagg St, Van Nuys, CA 91405, monthly or hourly rental) and USC (1870 W Washington
Blvd, Los Angeles, CA 90007, open 24/7/365, free gated parking), each with "Check
Availability", "Get directions" (Google Maps) and "Call". The section is rebuilt in step 20 of
`variants/shortened.mjs`; `LOCATION_PAGES` in `scripts/build.mjs` lets those pages name both
addresses and `assertTwoKitchens()` fails the build if a card goes missing. The rest of those
pages (hero, footer) still names USC / Central Los Angeles only, as the brief asks. `/lp` keeps
the one-location card described below, and `STALE_LOCATIONS` still applies to it.


The site advertised two facilities, Van Nuys and Washington Blvd, and the business now runs
one in **USC / Central Los Angeles**. That is not a find-and-replace: the second location
card, its map, its footer column and its tour button all come out, and every sentence that
said "two facilities", "both locations" or "at Van Nuys or Washington Blvd" is rewritten for
a single place.

**`singleLocation()` in `scripts/build.mjs`, not in the variant.** That is the part worth
remembering: `/lp` renders the read-only export verbatim, so a fix in `variants/shortened.mjs`
would have corrected `/` and left `/lp` advertising an address the business has left. Both
pages go through the shared pipeline.

Three things in the variant were hard-coupled to there being two and had to move with it:
step 7's `expected 2 maps` assertion, the `DEDUPE` entry quoting the second card's amenity
line, and a `grid-template-columns: 1fr 1fr` phone override that existed only to sit two
cards side by side — with one card it left a half-width orphan. The first two threw on the
next build, which is the safety net working; the third degraded silently and had to be found
by looking.

**No street address is shown**, and none is invented. The business gave a neighbourhood, so
the card names the area and stops: no `<address>` element, and the amenity line keeps only
what the page already claims site-wide. "Two loading docks" was a fact about a building they
no longer occupy, and it was trimmed in the shared pass precisely so `/lp` lost it too.

**The map is an area pin, and the geocoder is gone.** `map.html`'s `LOCS` collapses to one
entry at 34.0224, -118.2851 with a wider zoom. The Nominatim lookup existed to sharpen a
hardcoded guess against a real street address; given a neighbourhood it would "refine" the
pin to whatever single point OSM returns for it, which is a worse answer than a deliberate
one. Removing it also takes the site's only call to OSM's geocoding service, which **Known
gaps** flags as a commercial-use risk.

**`STALE_LOCATIONS` keeps it true.** No build may ship `Van Nuys`, `Washington Blvd`,
`Stagg St`, `91405`, `90007`, `Two facilities`, `loc=vannuys` or `loc=la` in reader-facing
text on any page; a re-export that reintroduces them fails the build naming the page. The
list is deliberately only identifiers of the places themselves — "Two loading docks" was on
it briefly and should not have been, since it also describes a facility feature in
`#kitchens` that has nothing to do with which building the kitchens are in.

**There is still no structured data.** No JSON-LD, no `LocalBusiness`, no Open Graph, no
`geo.*`, no canonical, no sitemap — so the only machine-readable location signals are
`<title>` and the meta description, both of which this change covers. For a business whose
customers search locally, a `LocalBusiness` schema is the obvious next thing; it is a new
feature rather than part of a location update, which is why it is not here.

## Lead webhook

Every validated submission from **all four lead paths** is POSTed to `LEAD_WEBHOOK_URL`.
The three form paths then send the visitor to `/thank-you`; the chat does not navigate,
so for chat leads **the webhook POST is the only record that the lead happened**. Unset,
nothing is sent and nothing errors — but see the warning below, because that state is
more dangerous than it looks.

**To turn it on:** Amplify console -> App settings -> Environment variables ->
`LEAD_WEBHOOK_URL` = your endpoint -> **Redeploy**. The value is baked in at build time,
so saving the variable alone changes nothing until a build runs. Confirm from the build
log, which prints the origin with the path redacted — catch-hook URLs carry their secret
in the path and build logs are not a private place. Locally:
`LEAD_WEBHOOK_URL=https://… node scripts/build.mjs`.

**An Amplify build without it now FAILS.** Amplify sets `AWS_APP_ID`/`AWS_BRANCH`; a local
build sets neither, so the check is strict in the one place that ships to real visitors and
permissive everywhere else. A failed deploy leaves the previous working site serving, which
is strictly better than a green deploy that discards every lead. The value is also validated
— it must be an absolute `https://` URL (http is allowed only for a loopback test receiver,
which in turn is rejected on Amplify), and it is trimmed, because a value pasted into the
console with a trailing space would otherwise be baked in verbatim and POST to a URL ending
in `%20`.

**The build log prints a fingerprint**, because a *wrong* URL loses leads as completely as a
missing one and is far harder to notice:

```
[build] lead webhook: hooks.zapier.com/…0wj1/  <- check this matches your Zap
```

Host plus the last four characters of the path: enough to confirm the right hook at a
glance, not enough to reconstruct the secret in a build log.

**Unset is otherwise a silent failure, and the build says so loudly.** Every lead is validated,
the visitor still reaches `/thank-you`, and Google Tag Manager still fires
`generate_lead` — so from outside nothing looks wrong while every lead is dropped on the
floor. The build prints an unmissable warning rather than failing, because local builds
and the very first Amplify build both legitimately run before the variable exists.

**Payload** — `application/x-www-form-urlencoded`, flat keys:

```
name=Sarah+Mitchell&phone=%28310%29+555-1234&email=sarah%40bakery.example
&business=Mitchell+Bakehouse&form=end-of-page&form_name=Form+2+%28bottom%29
&page=ghost-kitchen
&submittedAt=2026-09-02T20%3A50%3A33.402Z&pageUrl=https%3A%2F%2F…%3Futm_source%3Dgoogle
&utm_source=google&utm_medium=cpc&utm_campaign=kitchens_la&gclid=XYZ123
```

Which a receiver parses into named fields:

| field | notes |
| --- | --- |
| `name` `phone` `email` | always present. **`phone` is the raw human string**, `(310) 555-1234`, not digits. Normalise downstream. |
| `business` | optional on every path, never validated. Omitted when blank. |
| `preferred_location` | **`/` only** (the Request a Tour forms, which ask for name, phone and this, and no email or business name). Free text, optional, omitted when blank. |
| `form` | `mid-page`, `end-of-page`, `modal` or `chat`. Stable identifiers: filter and branch on these. |
| `form_name` | the same thing for a person reading the lead: `Form 1 (top)`, `Form 2 (bottom)`, `Button (popup)`, `Chat`. |
| `spam_suspected` | `honeypot` or `no-interaction`, **present only when something looked off**. The lead is delivered either way — filter on this key's existence in the Zap. |
| `page` | which landing page took the lead: `main`, `home-backup`, `ghost-kitchen`, `catering-health-permit`, `fda-food-facility-registration` or `lp`. Comes from the page's own `slug` in `PAGES`, not from the URL — see below. |
| `note` | **chat only**, neither HTML form has a message field. |
| `submittedAt` `pageUrl` `referrer` | `referrer` omitted on a direct visit. |
| `utm_source` … `gclid` `fbclid` | captured at landing, see below. **Absent ones are omitted**, not sent as the string `"null"`. |

Two fields for the same fact on purpose. `form` never changes, so anything downstream that
filters or branches on it keeps working; `form_name` is what someone reading a lead in an
inbox actually wants to see, and can be reworded any time without breaking a Zap.

**Campaign attribution is captured when the page loads, not when the form is submitted.**
Those look equivalent and are not: a visitor who arrives on `/?utm_source=facebook` and then
moves to `/lp`, or comes back through the browser's history, submits from a URL with no
campaign on it, and the lead would arrive with the attribution silently blank. Stored on the
first page of the visit it survives all of that, which is what "where they came from"
actually means. `pageUrl` still records where they really submitted from, so nothing is lost.

`sessionStorage`, not `localStorage`: this is one visit, not one browser. A campaign click
three weeks ago should not be credited with today's lead. A later landing that carries its
own campaign overwrites it, so the most recent real referral wins.

`form` distinguishes the four paths and `page` distinguishes the five pages. Every path
exists on every page except `/lp`, which predates the tour modal:

| | `/` and the three campaign pages | `/lp` |
| --- | --- | --- |
| inline forms | `mid-page`, `end-of-page` | `mid-page`, `end-of-page` |
| tour modal | `modal` | — |
| chat | `chat` | `chat` |

**`page`, not `pageUrl`, is the field to key on.** `pageUrl` is still sent and is still the
record of where the visitor really submitted from, campaign query string and all — but it is
a URL, so it changes if a page is renamed or moved behind a redirect, and it carries a
leading slash and no name at all for the home page. The slug is written down in `PAGES` next
to the URL it belongs to, reads the same in a spreadsheet as in the code, and survives both.

**A new field does not break an existing Zap**, but it will not appear in the Zap editor
until the catch hook sees a payload containing it. Re-sample the trigger in Zapier once
after this deploys and `page` becomes mappable.

**Delivery.** `navigator.sendBeacon` first — the browser takes ownership of the request,
so it completes even though the page navigates a moment later — with `fetch(keepalive)`
as fallback.

The body is **form-encoded rather than JSON**, and that reverses an earlier choice worth
explaining. `application/json` would make this a preflighted cross-origin request and
sendBeacon cannot preflight, so JSON was previously sent under a `text/plain` content
type, on the stated assumption that "Zapier, Make and n8n all parse a JSON body
regardless of the stated type". That assumption was never verified, and if it is wrong
for a given receiver **the failure is completely silent**: the response is opaque, so a
Zap storing the whole payload as one unusable blob looks exactly like success from here.
`application/x-www-form-urlencoded` is CORS-safelisted too, so it stays a simple request
and sendBeacon still works — and every webhook receiver parses it into named fields with
no interpretation required. The question is removed rather than answered.

### The chat's copy is guarded separately, and here is why

`removeCopyDashes()` proves no em dash survives in reader-facing text, and for months it
was wrong about one place. It asks `readerFacing()`, which strips `<script>` blocks before
looking — correct for every other page, where script content is machinery rather than
prose. **The chat widget is the exception.** Its whole transcript is string literals
injected as JavaScript, so it reads as machinery to the guard and as English to the
visitor. Three em dashes sat in the opening question, the last question and the
confirmation while every other line of copy on the site was swept clean.

Worse, two of them were written `\u2014` rather than as the literal character, so even a
manual search for `—` in that file missed them.

`assertChatCopy()` checks `scripts/chat-widget.mjs` directly, since the sweep structurally
cannot. It strips comments — those are for whoever maintains this — and rejects both
spellings in anything left. That file contains no `throw` and no `console`, so everything
outside a comment is text somebody reads on the page, which makes the rule exact rather
than heuristic. `v-chat` guards the other end, asserting no dash in the *rendered*
transcript.

The validator messages in `variants/shortened.mjs` sit inside a `<script>` for the same
reason and were checked at the same time: clean, no dashes.

### When a lead does not arrive: `?leaddebug=1`

Every way a lead can fail to reach the webhook is silent. Each silence is individually
right and together they meant a real lead could vanish with nobody — the site owner
included — able to find out where:

| what stops it | why it says nothing |
| --- | --- |
| the honeypot was filled | never tell a bot it was caught |
| no pointer, key or touch event was seen | same |
| `LEAD_WEBHOOK_URL` was unset at build | the build warns; the built page cannot |
| `sendBeacon` queued it and the browser dropped it | a queued beacon and a delivered one are indistinguishable from script |
| the `fetch` fallback threw | errors are swallowed so delivery never blocks the redirect |
| the receiver answered 4xx/5xx | an opaque cross-origin response cannot be read |

So the page can be asked to narrate instead. Load any landing page with **`?leaddebug=1`**,
submit the form, and read the trail:

```
/ghost-kitchen?leaddebug=1     ->  fill the form  ->  console, or __leadTrace()

  lead debug on
  submit          {"form":"mid-page","page":"ghost-kitchen"}
  payload built   {"fields":["name","phone","email","form","form_name","page",…],"bytes":228}
  sendBeacon      "accepted (queued — not proof of delivery)"
```

and when something stops it, the trail names which one:

```
  DROPPED: honeypot was filled
      the hidden "Company website" field had a value — usually browser autofill, not a bot
  DROPPED: no pointer, key or touch event was seen on this page before submit
  DROPPED: no webhook URL was baked into this page at build time
      LEAD_WEBHOOK_URL was unset when Amplify built it
```

The three form paths navigate to `/thank-you` about a second after submitting and take the
console with them, so the trail is also written to `sessionStorage` under `on-lead-trace` and
`window.__leadTrace()` reads it back — **on `/thank-you` as well**, which is where the visitor
actually ends up. `templates/thank-you.html` defines that reader; `buildThankYou()` asserts it
still spells the key the same way `TRACE_KEY` does, so the two cannot drift apart.

Off unless the URL asks for it: no console output, no storage write, no behaviour change, and
the built page is byte-identical outside `leadSenderScript()`. Deliberately not on by default
and deliberately not shown on the page — the honeypot and the interaction gate only work while
nobody knows they are there.

**What it still cannot tell you** is whether a request the browser said it sent actually
arrived. Nothing client-side can: the response is opaque. That half is
`scripts/test-webhook.sh`, run from your own machine against the real endpoint. Between the
two, every case above is distinguishable — the trail says whether the page tried, the script
says whether the endpoint accepts.

**One delivery, not two.** `sendBeacon` first, `fetch` only when it refuses. Sending by both
looks like sensible redundancy and is a bug: it puts the same lead in the receiver twice.

### Spam protection

The webhook URL ships in the page source. That is unavoidable for a static site posting
directly, so anything that can read the page can also post to the endpoint. Two guards,
both at `window.__onSendLead` — the one seam all four paths share:

- **An interaction gate.** Document-level `pointerdown` / `keydown` / `touchstart`
  listeners, registered in `<head>` so React's re-renders cannot orphan them. A lead that
  arrives with no trusted interaction ever having happened is dropped. A person cannot
  fill a form without interacting, so the false-positive risk is close to nil — the
  number that matters, since a dropped real lead costs far more than a spam one that gets
  through.
- **A honeypot** in the tour modal: a "Company website" field parked off-screen, out of
  the tab order and out of the accessibility tree. Off-screen rather than `display:none`,
  which the more careful bots test for. Only the modal has one — the two inline forms are
  React-rendered from the read-only export, and a field injected into them would be wiped
  on the next re-render.

**Neither drops a lead. Both flag it and deliver it anyway**, tagged `spam_suspected`, and
you filter in the Zap.

That is a deliberate reversal. Both gates used to `return` — the lead ceased to exist, with
no delivery, no record, and no way for anyone including the site owner to learn it had
happened. The honeypot is a field named `website`; browser autofill and password managers
fill fields named that routinely, and ignore `autocomplete="off"` while doing it. So a false
positive cost a real inquiry, invisibly, with no trail to even notice the pattern. Filtering
in the receiver costs one row to ignore instead of one lost customer — and you can *see*
what was filtered.

What has not changed: a flagged lead is still kept out of the `dataLayer`, so spam cannot
inflate the conversion count. Analytics drops it; delivery never does. Those were always two
separate concerns and only one of them needed the silence. The visitor and any bot still see
exactly the same thing either way — the caller redirects to `/thank-you` regardless — so the
gates still give nothing away.

**What this cannot do.** A bot that scrapes the URL from page source and posts straight
to the endpoint never loads the page, so no client-side check can see it. Keeping the URL
in the Amplify console rather than this repo removes the larger exposure — the repo is
public, and `hooks.zapier.com/hooks/catch/…` is a pattern bots harvest from public repos
— but it cannot remove that one. If it ever becomes a problem the backstop is a receiver-
side filter, with a tradeoff that is real: **the site can never learn that a lead was
filtered**, so a filter that misfires loses leads invisibly.

**Two limits worth knowing**, both inherent to posting from a static page rather than a
server, and neither fixable client-side:

- **The URL is public**, as above.
- **Delivery is fire-and-forget.** A cross-origin response is opaque, so the page cannot
  tell whether the lead was accepted, and nothing is retried. **The receiver must return
  2xx and must never reject a well-formed lead** — a rejection is a lead you will never
  learn about. If a lead must never be lost, put a small server in front: an Amplify
  function that holds the real endpoint plus a shared secret, with the page posting to
  that instead.

One more window, inherited from the export's UX and upstream of all of this: the two
inline forms wait 1.5s on a simulated "Sending…" before assembling the lead. A visitor who
closes the tab during that second and a half is lost before anything is sent. The modal
and the chat fire immediately.

## Analytics — Google Tag Manager

Container `GTM-MLKLN4VG`. Both snippets are placed exactly as Google specifies them:
the container `<script>` as high in `<head>` as this repo can reach, and the
`<noscript><iframe>` immediately after `<body>`.

**Every page is tagged, automatically, including ones that don't exist yet.** GTM is
not written into any producer. `tagEveryPage()` in `scripts/build.mjs` runs once, last,
over the finished `dist/`: it walks every `.html` file, injects both halves, and then
asserts exactly one container script and one `ns.html` iframe carrying `GTM_ID` — and
nothing else. `GTM_ID`, `gtmHead()` and `gtmNoscript()` exist in exactly one place in
the whole repo.

That inversion is the point. There are four ways an HTML file reaches `dist/` — the
landing pages in `PAGES`, the thank-you template, the map, and a verbatim copy of
`site/` that recurses into subdirectories — and tagging them one at a time meant every
new page was a chance to forget. Sweeping the output instead means a page added any of
those ways, or a way that does not exist yet, is tracked with nobody remembering to do
anything. Shipping an untagged page is not unlikely; it is impossible.

**Where it lands.** The head half goes directly after `<meta name="viewport">` —
line 6, with only the five lines the read-only export owns above it — falling back to
the charset meta and then to `<head>` itself for a page shaped differently. Never
above charset, which the spec wants inside the first 1024 bytes. The body half goes
immediately after the `<body>` tag. Each anchor must occur exactly once or the build
fails naming the page, the same contract as `replaceExactly()`.

Running last also keeps GTM out of the transform pipeline, so none of the counting
passes in `buildLandingPage()` ever sees markup it was not written against.

**The `<noscript>` survives React.** `<x-dc>` is `<body>`'s only child and
`support.js` mounts with `dc.replaceWith(hostEl)` — it swaps that one element and
never touches body-level siblings. A `<noscript>` inserted before it is a sibling of
`#dc-root`, outside React's tree, so it survives every re-render (and the runtime
re-renders on every scroll threshold, media-query change and gallery tick).

**Two pages opt out**, named in `UNTAGGED`. The sweep asserts they stay clean, so
tagging either by accident fails the build:

| Page | Why not |
| --- | --- |
| `/lp2` | A redirect stub. Its `<head>` runs `location.replace('/')` synchronously: a tag above that line starts a fetch the navigation tears down, one below it never runs, and the `<noscript>` path would fire only for JS-off visitors — recording a pageview of a URL nobody actually viewed. The destination `/` records the visit correctly. |
| `map.html` | Iframed, not visited: zero times on `/` (the variant removes the maps) and **twice** on `/lp`, both `loading="lazy"`. Tagging it would add two unpredictable pageviews per `/lp` session and wreck bounce rate and pages-per-session. If map interaction is ever worth measuring, `postMessage` to the parent's `dataLayer` rather than put a second container in the frame. |

`UNTAGGED` matches on the path relative to `dist/`, not the basename, so a future
`dist/campaign/map.html` is not silently excluded by a name it happens to share.

`assets/`, `_ds/` and `vendor/` are skipped: all three are verbatim copies, so HTML
inside them would be design-tool debris or library documentation, not a page anyone
visits — and `vendor/` must stay byte-identical to the CDN copies for the SRI
provenance above to hold.

### No long dashes in the copy

The spaced long dash is a tell. Whatever else it signals, it now reads to a lot of people as
text a machine wrote, which is the last thing a landing page for a real kitchen should look
like. There were 15 of them in the reader-facing text on `/`, and only about a third were
added by this build — the rest are the original design copy.

`COPY_DASHES` in `scripts/build.mjs` is a table of whole-sentence rewrites, applied by
`removeCopyDashes()` in one pass over every built page. It is a table and not a regex because
each one is a judgement call: a blind swap to a comma makes splices ("dock, everything a
production kitchen runs on"). A colon where the second half explains the first, a comma where
it is a plain coordination, a full stop where they were two independent clauses glued
together. One needed an extra word — *"Both are available. **Which one** makes sense usually
comes down to…"*, because "Which makes sense" alone is a fragment.

It runs as a final sweep, beside `tagEveryPage()`, for a concrete reason: most of these
sentences live in the read-only export and are quoted verbatim as `replaceExactly` anchors by
the variant's `TRIMS` and `DEDUPE` passes. Rewriting them any earlier breaks those anchors
and the build with them.

Then the assertion that makes it stick: **no long dash may remain in reader-facing text on
any page.** Script, style and comments are stripped; `alt` and `aria-label` stay in scope
because a screen reader reads them aloud. A re-export that brings in new dash-joined copy
fails the build with the offending sentence quoted, rather than quietly shipping it.

**Page titles are the one allowlisted exception.** `ŌN Kitchens — Commercial Kitchen Rental,
Los Angeles` is the standard shape for a browser tab and a search result and reads as neither
AI nor error; changing it would change how the site appears in search. The on-page eyebrow
that used the same construction went to a middot instead — `ŌN Kitchens · The Easy Upgrade` —
which is already this page's own separator (`01 · Why operators call us`).

### Adding a landing page

One entry in `PAGES` (`scripts/build.mjs`), and optionally a module in `variants/`:

```js
const PAGES = [
  { outFile: 'index.html', variant: 'shortened' },
  { outFile: LP_FILE, robots: 'noindex, nofollow' },
  { outFile: 'lp3.html', variant: 'spring-campaign', robots: 'noindex, nofollow',
    title: 'Spring campaign — ŌN Kitchens', description: '…' },
];
```

A flat `lp3.html` is served at `/lp3` with no redirect hop, the same way
`thank-you.html` is served at `/thank-you`. `variant` is the basename of a file in
`variants/`, imported on demand — no import line to add, and a name with no matching
module fails the build before anything is written.

Everything else rides `buildLandingPage()`: Google Tag Manager, the favicon, the
`/thank-you` redirect and lead sender, the chat widget, the mobile nav, the sticky
CTA, the footer credit and the accessibility launcher. Nothing outside the build
enumerates pages either — `amplify.yml` publishes `**/*`, `customHttp.yml`'s cache
rule is a `**/*.html` glob, `robots.txt` has no per-page rules, there is no sitemap,
and Amplify serves the new file at its clean URL before the console's `/<*>` →
`/404.html` rule applies. So there is nothing to remember and nothing else to update.

`robots` is worth a deliberate answer rather than a default: two indexable landing
pages sharing one `<title>` compete with each other in search, which is why `/lp`
carries `noindex, nofollow`. Whenever it contains `noindex` the build asserts the meta
actually made it into the output, so a new page cannot silently lose it.

### The `generate_lead` event

`window.__onSendLead` — the single seam all four lead paths call — pushes one event
before it attempts delivery:

```js
{ event: 'generate_lead', form: 'chat', page: '/' }
```

`form` is `mid-page`, `end-of-page`, `modal` or `chat`, so each path can be attributed
without any per-path code. The push comes *first* because the delivery path returns
early on a successful `sendBeacon`; it sits in its own `try/catch` so a tag failing can
never stop a lead reaching the webhook. It ships whether or not `LEAD_WEBHOOK_URL` is
configured — the webhook only controls the delivery half.

**No PII is pushed.** Only `event`, `form` and `page` — never the name, phone or email.
Everything in `dataLayer` is readable by every tag configured in the container, and the
thank-you page's whole `sessionStorage` design exists precisely so a future analytics
tool could never capture a phone number. Two consequences to carry into the GTM console:
keep the `/thank-you` tag to pageview + URL, and do **not** enable form-field or
DOM-scraping auto-events — that page's rendered `<h1>` and `#phone` do contain the
lead's details at runtime even though the URL does not.

**Honest limit on reliability.** The push is synchronous, so it always lands in the
array — but the two inline forms and the modal call `location.assign('/thank-you')`
immediately after, and GTM may not flush a tag before the navigation. For those three
paths the `/thank-you` pageview is the dependable conversion signal. The **chat never
navigates**, so for chat leads this event is both reliable and the only signal there is
— which is exactly where it earns its place.

**Before you build conversion tags on this:** `LEAD_WEBHOOK_URL` is unset, so every
lead the site takes is currently discarded. A conversion tag on `/thank-you` or on
`generate_lead` will report conversions for leads that never reached anyone. See
**Lead webhook** above.

## Vendored libraries

`support.js` fetches React and ReactDOM from `unpkg.com` at load, and `map.html`
fetches Leaflet the same way. unpkg carries no uptime SLA, and if it stalls the page
renders blank — the entire page is React-rendered. All four files are committed
under `vendor/` and served from our own origin instead.

They are byte-identical to the CDN copies: each one's SHA-384 was checked against
the SRI hashes already pinned inside `support.js` and `map.html`. `support.js`
short-circuits its own CDN fetch when `window.React` and `window.ReactDOM` are
already set, so pre-loading them in `<head>` is all it takes.

To revert, delete `vendor/` and drop the injected tags in `scripts/build.mjs`.

**GTM is the one third-party script that cannot be vendored.** `gtm.js` is generated
per container and per publish, so it has to come from Google's origin. The exposure is
much smaller than unpkg's was, though: the injected tag is `async`, so if
googletagmanager.com stalls or is blocked the page renders exactly as it does without
it — the failure mode is no analytics, never no page. That is verified, not assumed:
this sandbox has no route to googletagmanager.com, so the whole regression battery
below ran with `gtm.js` unreachable.

## Performance

Measured on the built `dist/`, before and after this pass:

| | before | after |
| --- | --- | --- |
| First paint | 212 ms | **44 ms** |
| First contentful paint | 836 ms | **468 ms** |
| DOMContentLoaded | 374 ms | **142 ms** |
| Load event | 378 ms | **146 ms** |

Three changes did it:

- **Scripts deferred.** React, ReactDOM and `support.js` were synchronous in `<head>`,
  so the parser stopped on ~210 KB before it reached `<body>` and could not discover
  a single image. They are `defer` now: still in order, still before
  `DOMContentLoaded`, and `support.js` boots either way because it checks
  `document.readyState`. Deferring means its own `hideRawTemplate()` no longer runs
  during head parsing, so an inline `x-dc{display:none}` closes that window instead —
  verified with no flash of the raw template even at 8x CPU throttling.
- **Fonts unchained.** The design system loaded Google Fonts through an `@import` on
  line 2 of its stylesheet, which cannot start until that sheet has been fetched and
  parsed: html -> styles.css -> css2 -> woff2, four hops before text renders in the
  right face. The build lifts it into a `<link>` in `<head>` with `preconnect` to both
  font origins, so it starts in parallel with the stylesheet.
- **Hero preloaded.** `<link rel="preload" as="image" fetchpriority="high">` on the
  hero, the LCP element.

### What GTM cost, measured

The container snippet added later is not in tension with the first of those. That win
came from moving ~210 KB of blocking *external* fetches out of the parser's way; the
snippet is a few hundred bytes of *inline* script whose only job is to create
`window.dataLayer` and inject `gtm.js` with `async`, so no network fetch blocks the
parser. Median of 7 runs at 390 px, the same build served with and without the snippet:

| | without | with |
| --- | --- | --- |
| First paint | 64 ms | **52 ms** |
| First contentful paint | 122 ms | **108 ms** |
| DOMContentLoaded | 110 ms | **97 ms** |
| Load event | 134 ms | 330 ms |

The first three are unchanged within noise. **The load event is not a regression, and
the reason matters:** without the snippet, `load` fires at ~134 ms with 7 resources
finished and **zero of the page's 17 images loaded** — the runtime is still fetching
`location.href` and React has not rendered yet, so `load` fires on a page that is
visually empty. The `async` `gtm.js` holds the load event open just long enough that
React's render lands inside it, and `load` then fires at ~330 ms with **all 17 images
and the hero video complete**. The larger number is measuring a finished page; the
smaller one was measuring an empty one.

That also means the 146 ms in the table above was never a like-for-like figure. It is
left as recorded — it is what that pass measured — but read it as "the load event",
not "the page was ready".

Verified against a stub served instantly, a request aborted instantly, and the real
host unreachable: all three land at the same ~330 ms, so nothing here depends on
googletagmanager.com being fast, or reachable at all.

Two things deliberately *not* done:

- **Images were not re-encoded.** They look oversized — most are about twice their
  displayed width — but that is exactly right for the 2x displays that phones and
  modern laptops have. Shrinking them would trade 1 MB for a blurry page.
- **The runtime's `fetch(location.href)` was not disabled.** Setting
  `window.__resources` skips that second request for the page's own HTML, and the
  page still *looks* identical — but the refetch is what recovers camelCase
  attributes the HTML parser lowercases. Without it `noValidate` is lost, native
  browser validation pre-empts the designed inline errors, and `onSubmit` never runs.
  Tested and reverted. `customHttp.yml` already makes HTML revalidate, so in
  production that request is a 304, not a second 152 KB download.

## Responsiveness

Audited at 320 / 360 / 390 / 414 / 430 / 768 / 820 / 1024 / 1280 / 1440 / 1920 /
2560 px across all three pages: no horizontal overflow, no broken images, no JS
errors, no 4xx.

Getting there fixed a real bug. The export builds its layout from
`repeat(auto-fit, minmax(<N>px, 1fr))` tracks, and 19 of the 20 used a bare pixel
minimum. A bare minimum is a floor the track cannot go below, so at 320 px — where
the content box is 280 px after `--edge` padding — every track of 300, 320 or 330 px
pushed the document 30 px wider than the viewport and the whole page scrolled
sideways in four separate sections. The build rewrites them to
`minmax(min(100%, <N>px), 1fr)`, the guarded form the export already used in its one
remaining place. It is a no-op wherever the container is at least `<N>` wide, so
every tablet and desktop layout is unchanged — confirmed by measuring 150 bounding
boxes at 390 / 768 / 1440 against an unguarded build: identical.

Two links were under the 24x24 px of WCAG 2.2 SC 2.5.8 — the header logo (105x20)
and the footer "Schedule a tour" (101x18). This was recorded here as needing a
design decision, on the assumption that padding would shift the layout. Re-measured,
it doesn't: the header row's height is set by the 52px CTA inside a 68px
`min-height`, so `padding-block: 2px` takes the logo to 24px and moves nothing; and
the footer link is an inline `<a>` in a `<p>` whose line box is already 24px, so
`display: inline-block` makes the link fill the box it already sits in — where
padding would have grown it. Both carry a `data-tap` hook added by the build.
Confirmed by snapshotting every box in the header and footer with the two rules on
and off: exactly two boxes differ, and they are the two links.

## Connecting the app in the Amplify console

1. **Host a web app** → connect this repository and the branch you want to deploy.
2. Amplify will detect `amplify.yml` at the root. Confirm the build settings show
   `baseDirectory: dist`; no framework preset is needed.
3. **App settings → Rewrites and redirects.** Amplify has no repo-side redirects
   file (unlike Netlify's `_redirects`), so the 404 rule has to be added here to
   serve `site/404.html`:

   | Source | Target | Type |
   | --- | --- | --- |
   | `/<*>` | `/404.html` | `404 (Redirect)` |

   Or paste as JSON in the console's editor:

   ```json
   [
     {
       "source": "/<*>",
       "target": "/404.html",
       "status": "404",
       "condition": null
     }
   ]
   ```

   Do **not** add the SPA rule (`/<*>` → `/index.html`, `404-200`). This is a
   single-page static site, not a client-side router, and that rule would return
   the landing page with a 200 for every mistyped URL.
4. `customHttp.yml` is picked up automatically from the repo root. It sets HSTS,
   `nosniff`, `Referrer-Policy`, a `Permissions-Policy`, and cache lifetimes.
   `X-Frame-Options` is `SAMEORIGIN` rather than `DENY` on purpose — the page
   iframes `map.html` from this same origin for the location map, and `DENY`
   would blank both.
5. `/lp`, `/ghost-kitchen`, `/catering-health-permit` and
   `/fda-food-facility-registration` need no rules of their own — Amplify resolves
   `<path>.html` before `<path>/index.html`, which is the same mechanism that serves
   `/thank-you`. Neither does `/lp2`: it's `site/lp2.html`, a static redirect to `/`,
   served the same flat way.
6. Attach the custom domain, then add the `Sitemap:` line to `site/robots.txt` and
   consider adding `og:`/`twitter:` tags and a `<link rel="canonical">` to
   `scripts/build.mjs` — those need the final domain, so they were left out.

Nothing here provisions AWS resources or sets environment variables.

## The Clarity round: 30 days, 608 sessions

Seven problems came out of the Microsoft Clarity export. What each turned out to be, and
what changed. Event names and params, GTM wiring, field ids and names, `FORM_NAMES` and the
webhook payload are untouched by all of it.

**A placeholder shipped to production.** `/TODO_MAPS_URL/` was real: step 20 of
`variants/shortened.mjs` added a "Get directions" button with `href="TODO_MAPS_URL"`, a card-wide
click handler that `window.open()`ed `data-maps-url="TODO_MAPS_URL"` (a relative URL, so a 404
on any tap of the card), and an `<address>` that rendered the literal text `TODO_ADDRESS`. The
business has not given a street address or a Maps link (see "One location"), so all three are
gone; the card keeps the neighbourhood, the hours and "Check Availability".
`assertNoPlaceholders()` in `scripts/build.mjs` now fails the build if any `TODO_` string
reaches `dist/`. When a real Maps link exists, add a plain `<a href="https://www.google.com/maps/...">`
and strip that address from the `STALE_LOCATIONS` check first (USC is zip 90007, which it bans).

**"Maximum call stack size exceeded" is not in this repo's code.** Every inline script, all
three MutationObservers, `support.js`, `rewriteRuntime()` and the chat widget were read for
self-triggering code and there is none; our own `dataLayer.push` and `clarity()` calls sit in
try/catch, so an overflow there cannot reach Clarity. The error reaches Clarity with its real message
rather than the masked "Script error.", which points to same-origin code: most likely an inline script from a GTM
Custom HTML tag, a second Clarity install, or an in-app browser (Facebook and Instagram, which
`fbclid` suggests). Two passive Clarity custom tags now say which: `js_overflow_src` (file, line
and top function names of the first call-stack RangeError) and `lp2_track_err` (our own
`dataLayer.push` threw). No dataLayer event is added. To find the cause: read the error's source
file in Clarity, segment it by browser, and in GTM look for Custom HTML tags that wrap or
re-push `dataLayer`, tags on "All Custom Events" that push again, and Clarity loading twice.

**`lead_form_error` is validation, not delivery.** It fires only from the client validators
(hero, mid-page and popup in `LP2_MODAL_JS_V2`; the closing form in the export's own `validate()`).
Delivery is fire-and-forget with an opaque response, so a webhook failure can never be shown.
Email is required (commit `5d91b07`, a deliberate decision), so a blank or malformed email and a
phone under 10 digits are the likely drivers. The error was 13px brown text, the field showed
nothing, a corrected field kept its message and the focus jump could leave it under the keyboard.
Now: red text (6.17:1 on light, 9.27:1 on the dark band), a red border on the field, the message
clears when the field is edited, the first bad field is centred, a 7-9 digit phone is told to add
its area code, offline submits say so and show the phone number instead of redirecting to
`/thank-you` as if the lead had been sent, and a button left on "Sending…" by a bfcache Back is
restored. The offline notice appears once and a second tap sends the lead anyway, because
`navigator.onLine` is a hint and some in-app browsers report false while connected. The suspected bare-`noValidate` bug (React reading `noValidate=""` as false) was tested
and does not happen: all three forms have `noValidate` true after mount and after scroll.

**The popup was never slow to open.** An attribute on `<html>` toggles it in one frame. Around
it: the X is now sticky (it scrolled away on short phones), the sheet fades in over 160ms with
the individual `translate` property (the panel's centring `transform` is kept, and the panel
stays inside the viewport so the +300ms `modal_open` check is unaffected), the dialog takes focus
on touch (no keyboard), and the header CTA is 44px tall on phones. The 40% CTA-to-form figure is
probably distorted by measurement: "Check Availability" is also the submit label on the hero, mid,
popup and closing forms, so a text-keyed smart event counts form submits as CTA clicks, and
`window.clarity` does not exist until deferred GTM injects Clarity, so the `clarity('event')`
call on the first tap is lost. A queue stub (`window.clarity = window.clarity || function () {
(clarity.q = clarity.q || []).push(arguments) }`) would fix the second, but was **not** shipped:
if the GTM Clarity tag guards on `window.clarity` already being a function it would stop Clarity
loading altogether, and that container is not visible from here. Check the tag first.

**Dead clicks.** The static hero stand-in (`position: fixed`, z-index 999999, about 82% of the first
screen) holds the page until React mounts, 1.5s or more on a throttled phone, and every tap on it
was dead. It now carries a "Call (844) 435-1633" link (`data-phone-loc="hero"`, so the existing
`phone_click` tracks it). The hero rating, a `<div>` that read as a link, is now `<a href="#reviews">`.
Phone links in the hero, forms and popup get a 44px hit area from a pseudo-element, with no layout
change. Left alone on purpose: the popup backdrop (taps are ignored because 12 of 14 popup opens
closed accidentally), the swipe tracks (v2 dropped their hint deliberately) and the partner and
review marquees (unproven, and stopping them would remove the passive social proof on phones).

**Scroll depth.** Measured at 390px the page is about 12,100px in 14 sections; the 39.5% average ends
just inside "How it works". The biggest blocks are Kitchens (1,650px), Reviews (1,400px), the
mid-page form (1,010px) and the benefits sheet (1,000px). The CSS-only candidates (tighter spec-list
rows, a shorter "Who it's for" photo) are worth roughly 150px by estimate, which is not worth the
visual risk, so none shipped; what would move the number is a content decision
(shorter Kitchens list, fewer testimonials above the fold), not layout. Images, fonts and scripts
were already optimised, and the hero Vimeo loop stays as it is.

**Video.** The click-to-play section drew 2 plays because it sat 70% down the page. It is now right
after the reviews (about 37%), has a phones-only "Watch the kitchen video" link under the hero form,
and a poster that reads as a video (full opacity, ringed 92px circle). A caption on the poster was
tried and dropped: its text differed from the button's aria-label (WCAG 2.5.3). The section, `#film`,
"Play the video", the aria-label and `openVideo` are unchanged. The move is its own commit.

## Known gaps, not addressed here

These are behaviours of the design prototype, left alone deliberately:

- **The lead pipeline is wired but not yet switched on.** All four paths POST to
  `LEAD_WEBHOOK_URL`, verified end to end against a local receiver — but the variable
  is set in the Amplify console, not in this repo, so until someone adds it and
  redeploys **every lead is still discarded**, and Google Tag Manager still reports a
  `generate_lead` conversion for each one. The build now says so in an unmissable
  warning. This is the single most important outstanding step; see **Lead webhook**.
- **Delivery is unverified against the real endpoint.** The payload shape and every
  path were proven against a local receiver, but the sandbox this was built in has no
  network route to `hooks.zapier.com`, so nobody has yet confirmed the live Zap parses
  it into named fields. `scripts/test-webhook.sh` sends a byte-identical test payload
  for exactly that purpose.
- **Every phone number on the site is commented out.** `(844) 435-1255` appears 40 times
  across the repo — 10 `PHONE CTA` blocks and 4 inline fragments per landing page, plus the
  export — and **all 40 are inside HTML comments**. There is no clickable `tel:` link on any
  built page, so the outbound call the forms and the chat both promise is the only channel
  the visitor has. (An earlier version of this line claimed 14 links were "still live". They
  are not; 14 was the total count of `tel:` hrefs, every one of them commented out.)
- **Maps use OpenStreetMap's public infrastructure** — `tile.openstreetmap.org` for
  tiles and `nominatim.openstreetmap.org` for geocoding. OSM's usage policies
  discourage commercial production traffic against both; a paid tile provider is
  worth budgeting for.
- **The hero video is a Vimeo embed** (`vimeo.com/703398003`). Worth confirming the
  video and its licensing are right for production.
- **No Content-Security-Policy.** The design styles every element with inline
  `style` attributes and ships its logic in an inline script, so any workable policy
  needs `'unsafe-inline'` for both `script-src` and `style-src`. `customHttp.yml`
  carries an accurate origin list in a comment if you want to enable one anyway — it
  now includes googletagmanager.com, though note that any tag added in the GTM console
  can introduce a new origin without touching this repo, so an enforced policy would
  need re-checking after every container publish.
- **The GTM container is unaudited from here.** This repo controls where the container
  loads, not what it does. Anything added in the console runs on the page with full
  DOM access and no deploy, no diff and no review. Keep the list of people with publish
  rights short, and prefer GTM's built-in tag templates over Custom HTML tags.
- **Four indexable pages share ~95% of their content, with nothing telling Google how
  they relate.** `/` and the three campaign pages differ only in their hero and their two
  SEO tags; each targets a phrase the others do not rank for, which is the case for keeping
  all four indexable, but there are no self-referencing `<link rel="canonical">` tags and no
  sitemap, so Google is free to pick one and ignore the rest. Both need the production
  domain, which is why they are not here yet — add them when it is attached. See
  **The campaign landing pages**.
- **Cache lifetimes are short** (one day for images, revalidate for HTML) because no
  filename carries a content hash. Fingerprint the assets and these can go to a
  year.

## Verified

Against the built `dist/`, in headless Chromium at 390 / 768 / 1440 px:

- All 25 local references resolve; 34 images load, 0 broken; no 4xx or 5xx.
- Design-system stylesheet applied, `--font-heading` resolving, `.btn-primary` at
  `#B07A1C`.
- No requests to `unpkg.com`. Leaflet 1.9.4 initialises from `vendor/`.
- No template leakage — zero `x-dc`, `sc-if` or `{{ }}` left in the DOM.
- No horizontal overflow at any breakpoint. No duplicate IDs. All 10 in-page anchor
  targets exist.
- Interactivity: 5 equipment tabs, 8 FAQ accordions, form validation and submit
  states, sticky CTA, reviews expand, accessibility panel (text size / contrast /
  underline links / stop motion), in-place video player.
- Thank-you flow: both forms redirect to `/thank-you` with no trailing slash; hero
  centred; the headline carries the submitted name and the panel the formatted phone;
  click-to-play swaps in the Vimeo player; 6 screenshots, 12 testimonials and 5 photos
  render with no broken images; a refresh, a direct visit and a private-mode visit all
  fall back to generic copy with the panel hidden; the back button returns to the
  landing page.
- Corner removal: 0 `.corner` nodes on every page, `.blueprint` border intact, and
  150 bounding boxes byte-identical to the previous build at all three widths.
- Contrast, measured on computed styles over the composited background after a full
  scroll: **0 text nodes below AA** at 390 and 1440, on the landing page and the
  thank-you page — including every button state on both grounds.
- Every interactive element on the page is at least 24x24 at 390px, the 48x48 menu button
  included.
- Mobile menu: present below 1000px and absent at 1000px and above; opens and closes by
  button, link, Escape and outside click — including a tap on the benefits sheet's own
  `<header>`; `aria-expanded` tracks; five links at 52px each, every target resolving; no
  layout shift on open; no horizontal overflow open or closed at 320 / 390 / 768 / 999.
- Header row on one line at 320 / 360 / 390 / 430 (69px, down from 116px at the first two),
  and every box in the header byte-identical to the previous build at 1000 and 1440.
- Sticky CTA: one transition across the whole page, constant document height, and the closing
  form fully usable underneath it.
- `/` and `/lp` are built from one export through one pipeline: with `variants/shortened.mjs`
  swapped for a pass-through, `index.html` came out byte-for-byte identical to `lp.html`
  apart from the robots meta, so nothing on `/` can reach `/lp`. The runtime's
  `location.href` refetch works at the extensionless URL, so both forms keep `noValidate`
  and the designed inline validation; the menu, tabs, FAQ, reviews toggle and sticky CTA
  behave the same on both; both submit to the shared `/thank-you`.
- `/` and `/lp` swapped roles (see "The /lp duplicate" above) with a full sequence-diff
  against a pre-swap build: the only difference anywhere in either page's bytes is one
  corrected doc-comment string, confirming the content moved without changing. `/lp2` was
  driven with a real browser, JS on and off: both land on `/`, the visible fallback link
  resolves, and the noindex meta is present.
- `/` swept at 320 / 360 / 390 / 414 / 430 / 480 / 560 / 620 / 680 / 760 / 761 /
  820 / 900 / 1000 / 1280: no document overflow at any width, the header on one line (69px)
  at every width, and tabs and tracks in the same mode as each other everywhere — phone
  carousels to 760, grids from 761. Nothing is sliced by the viewport edge without both an
  edge fade and a "Swipe for more" hint. `/lp` swept clean the same way.
- The equipment tabs, 787px of buttons in a 390px box, now carry that fade and hint; before
  this, 397px of the row — half the categories — was off screen with no signal at all.
- No track child is left hidden: after reading the page end to end at 390px, 0 of the 13
  cards across the three tracks are at `opacity: 0` and none carries a transform (it was
  4 of 13, permanently). Sampled 97 frames across the reveal window: 0px of movement in
  every card, where two of them used to travel 18px.
- The lead modal on a phone is a bottom sheet: 60 assertions across 320 / 390 / 430 / 760 /
  1024 / 1440 — the sheet never exceeds 86dvh, always sits on the bottom edge, always leaves
  a strip of dimmed page above it, that strip is the backdrop and closes on tap, and X,
  Escape and focus return all still work.
- The reviews section is moved, not rebuilt: 35,335 bytes byte-identical to `/lp`'s, still
  1,371px tall, now sixth on the page instead of eleventh — the lead form section, which
  contains the photograph, sits directly before it.
- The footer credit: 90 assertions across `/`, `/lp2` (now `/lp`) and `/thank-you` at
  390 and 1440 —
  the exact sentence from the rendered text, only the company name inside the anchor, the
  Instagram href, `target="_blank"` with `rel="noopener"`, an `aria-label` containing the
  visible text, a target of at least 24x24, 6.5:1 on the link and 6.66:1 on the sentence,
  nothing covering it, and it being the last paragraph in the page's own flow.
- No line of the credit overlaps either floating launcher at 320 / 360 / 390 / 430 / 620 /
  768 / 1024 / 1440, chat open and closed, measured per line box against each button's
  rectangle. The credit reserves the band vertically rather than a column on one side —
  the launchers now sit in both corners, and reserving both would have left 154px of
  measure at 320px.
- The chat: **108 assertions** driving the whole conversation end to end on both pages at
  390 and 1440 — every question in order, every validation branch (empty note, a
  1-character name, a formatted 9-digit phone, `dana@example`), the Skip path, exactly one
  `__onSendLead` call with exactly the six expected keys, `form: 'chat'`, the closing
  message by first name, no `tel:` anywhere, and no navigation.
- **98 more** on the fixed layer: no overlaps between the two launchers, the sticky bar and
  every line box of the footer credit at eight widths, chat open and closed; the panel
  always fully on screen; a pressable close control at every width; the phone sheet capped
  under 86dvh with the page still visible above it; document height constant through open
  and close, so the sticky-CTA feedback loop cannot restart.
- **The transcript survives React.** Two answers in, then a scroll past the threshold, both
  media-query crossings and a full five-second gallery tick: the message count is unchanged,
  the panel is still open, the widget is still outside `#dc-root`, and the conversation
  completes normally afterwards.
- The forms are untouched by the `note` addition: driving the **real shipped sender** (built
  with a webhook URL) a form lead puts `name,phone,email,business,form,submittedAt,pageUrl,
  referrer,utm` on the wire and no `note`; a chat lead adds exactly that one key. Both
  capture UTM identically.
- The launcher is bottom-left and 50% round at 320 / 390 / 768 / 1440; its panel opens fully
  on screen at every one, keeps its five controls, and still closes on Escape.
- The nudge runs by default, stops permanently once the chat has been opened, and is off
  under both `prefers-reduced-motion` and the accessibility panel's Stop motion setting.
- Performance measured as a 5-run median against the previous build rather than a single
  sample: first paint 52 -> 56ms, FCP 368 -> 372ms, DCL 105 -> 107ms, and a steady 60fps
  through a scripted scroll burst.
- Mobile type: nothing under 14px below 760px, nothing tighter than 1.35 leading except
  `.btn` (1.2, deliberate), section padding 68px; at 761px and above the scale is
  byte-identical to before.
- No horizontal overflow at 320-2560 **with the webfonts blocked as well as loaded** —
  the swap-window case above.
- **GTM: 59 assertions**, all with `googletagmanager.com` genuinely unreachable from the
  test sandbox — which makes that the right test rather than a limitation. The battery
  **discovers pages by walking `dist/`** rather than naming them, because the whole point
  of the sweep is that a page added later is tagged. For each one found: exactly one
  container script, in `<head>`, carrying `GTM-MLKLN4VG`; exactly one `ns.html`
  `<noscript>`, and it is still `<body>`'s **first element child after React has mounted**,
  so the runtime never displaces it; `window.dataLayer` present and carrying the snippet's
  own `gtm.start`. `gtm.js` is actually requested and actually fails, with no page or
  console error, no broken image, and the page rendering normally. `map.html` has no
  `dataLayer` and no `<noscript>`; `lp2.html` has no GTM markup at all.
- **A page that did not exist when the tests were written.** Dropping a bare
  `site/__probe.html` into the repo and rebuilding: the sweep tagged it, the battery
  discovered it unprompted, and all eight per-page assertions passed against it in a real
  browser with a live `dataLayer` — including a nested `site/__probe/deep.html` with no
  viewport meta, which exercised the charset fallback anchor. This is the guarantee the
  design exists for, tested rather than argued.
- **The mid-page lead form: 20 + 25 + 6 assertions.** Position asserted structurally — one
  `#tour-form`, directly after `div.lp2-could` and directly before `section#reviews`, at
  320 / 390 / 1440; two columns on desktop, one on a phone; no horizontal overflow; nothing
  under 24x24; 16px inputs so iOS does not zoom on focus. `/lp` and the four non-landing
  pages come out **byte-identical**, so the change is `/`-only by proof rather than intent.
- **Validation parity with the other three forms**, case by case: all-empty, a 1-character
  name, a 9-digit phone and `dana@example` each produce the same four messages, move focus
  to the first bad field, and do not navigate. Valid input reaches `/thank-you` and is
  greeted by name. The honeypot drops the lead with no POST and still redirects.
- **The competing controls stand down.** The sticky bar and the chat launcher are visible
  away from the form, hidden (opacity 0, `pointer-events: none`) while it is on screen, and
  back afterwards — and the **document height is constant through the toggle**, which is
  what the old `!tourVisible` feedback loop failed at. The submit button is fully on screen
  and topmost when scrolled to. Hit-tested across every scroll position that keeps it
  visible: 5 of 6 fully clear, worst case 16% of its width clipped at the very bottom of the
  viewport, down from 32% before the chat launcher was included.
- **The lead webhook, all four paths, against a real receiver.** Built with a live URL
  and driven with genuine browser input — real clicks, real keystrokes — the end-of-page
  form and the modal and a full chat conversation on `/`, and the mid-page form on `/lp`.
  Each produced exactly one POST, `application/x-www-form-urlencoded`, parsed into
  separate named fields: the right `form` tag on each, `note` only from the chat,
  `business` omitted when blank, and `utm_source` / `utm_medium` / `utm_campaign` /
  `gclid` captured from the landing URL while the absent ones were omitted rather than
  sent as the string `"null"`. **21 assertions.**
- **The spam gate, including the half that matters more.** A lead dispatched with no
  interaction is dropped: nothing reaches the receiver and no `generate_lead` is pushed.
  The honeypot filled → same, and the page still redirects to `/thank-you` so a bot is
  never told. The honeypot is off-screen, out of the tab order (12 tab presses never
  land on it), out of the accessibility tree, and deliberately not `display:none`. Then
  the important half: **no false positives** — all four paths, driven by genuine input,
  still deliver. **13 assertions.**
- **Unset stays safe:** no request is attempted, nothing errors, no live URL is baked
  into the shipping build, and the four non-landing pages are byte-identical.
- **The tagging refactor changed nothing else, proved by diff.** `dist/` was snapshotted
  before the change and compared file by file after: the container script and `<noscript>`
  land byte-for-byte where they already were on all four pages. The only differences in the
  entire tree are the `googletagmanager` `preconnect` moving from line 17/18 up to line 6
  beside the script it warms, and `/thank-you` and `/404` gaining that preconnect, which
  they did not have before.
- **Five negative tests**, each failing the build with a legible message: an `UNTAGGED` page
  that carries GTM; a page with no `<body>`; a page with two `<body>` tags; a page that
  already carries a container before the sweep runs (which would double every pageview);
  and a `PAGES` entry naming a variant module that does not exist.
- **The lead event, driven end to end.** A full chat conversation pushes exactly one
  `generate_lead` with exactly the keys `{event, form, page}` and `form: 'chat'`, and the
  page never navigates. A modal submission pushes `form: 'modal'` **before**
  `location.assign` lands, captured from inside the sender. With a real webhook receiver
  running, both the push and the `sendBeacon` fire for both paths — the tag does not
  swallow the lead and the beacon does not skip the tag — and the beacon's payload code is
  byte-identical to the previous build's, diffed against it.
- **No PII in `dataLayer`**, asserted by submitting a lead with a distinctive name, phone,
  email, business and note, serializing the entire array and confirming none of the five
  appears — including the phone in reformatted, digits-only form.
- **The `<noscript>` costs nothing in layout**: document height, `#dc-root`, `<h1>` and
  `<footer>` positions are identical to the previous build to the pixel on both pages at
  390 and 1440, and the element's own box measures 0x0.
