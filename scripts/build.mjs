#!/usr/bin/env node
/**
 * Assembles the deployable site into dist/.
 *
 * The Claude Design export under palette-and-photography-decisions/ is treated as
 * read-only source: re-exporting from Claude Design overwrites that directory, so
 * every deploy-time fixup lives here instead of being patched into the design file.
 *
 * Run locally with:  node scripts/build.mjs && npx http-server dist -p 8080 -c-1
 */

import { CHAT_STEPS, CHAT_CSS, CHAT_JS } from './chat-widget.mjs';
import { cp, mkdir, rm, readFile, writeFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'palette-and-photography-decisions', 'project');
const OUT = join(ROOT, 'dist');

/** Entry point of the design export. Becomes dist/index.html. */
const ENTRY = 'ON Kitchens Landing.dc.html';

/** Copied verbatim from the export. `uploads/` is deliberately absent: 23 MB of
 *  design-tool source material that nothing on the page references. */
const PASS_THROUGH = ['assets', '_ds', 'support.js', 'map.html'];

/** Pinned library versions, vendored under vendor/ so the page has no runtime
 *  dependency on a third-party CDN. Each file was verified byte-identical to the
 *  CDN copy against the SRI hashes pinned in support.js and map.html. */
const REACT = 'vendor/react-18.3.1.production.min.js';
const REACT_DOM = 'vendor/react-dom-18.3.1.production.min.js';
const LEAFLET_CSS = 'vendor/leaflet-1.9.4/leaflet.css';
const LEAFLET_JS = 'vendor/leaflet-1.9.4/leaflet.js';

/** Venue photography reused on the thank-you page. Two of these are decorative in
 *  the landing page and carry an empty alt there; as gallery content they need real
 *  descriptions, so alt text is written here rather than scraped. `flour-hands` is a
 *  wide banner crop and `could-be-you` an annotated marketing graphic — neither is a
 *  photograph of the premises, so both are left out. */
const VENUE_PHOTOS = [
  ['kitchen-hero.webp', 'Commercial exhaust hood over a stainless line, with combi oven and prep table'],
  ['prep-rail.webp', 'Refrigerated prep rail with stocked pans, mixing bowls and cut citrus on the cutting board'],
  ['prep-overhead.webp', 'Two cooks portioning bowls and packing delivery containers across a stainless prep table'],
  ['walk-in.webp', 'Walk-in cooler stocked with produce crates, dairy and pans on wire shelving'],
  ['delivery-line.webp', 'Packed delivery containers lined up on a stainless table with kraft bags ready for pickup'],
];

/** Clean URL for the post-submission page.
 *
 *  Emitted as a flat thank-you.html, NOT thank-you/index.html. Amplify resolves an
 *  extensionless request by looking for `<path>.html` first and serving it at the
 *  clean URL with a 200; only when that is missing does it 404, redirect to
 *  `<path>/`, and serve `<path>/index.html`. The flat file therefore lands on
 *  /thank-you exactly, with no redirect hop and no trailing slash. */
const THANK_YOU_PATH = '/thank-you';
/** /lp: the original page, kept at a secondary URL so nothing that already linked to it
 *  breaks. Flat file, so Amplify serves it at /lp the same way thank-you.html is served
 *  at /thank-you — see the note on THANK_YOU_FILE. */
const LP_FILE = 'lp.html';
const THANK_YOU_FILE = 'thank-you.html';

/** Every landing page the build produces, in one place, so adding one is a line here
 *  rather than a copy-pasted call in main(). Each entry may carry:
 *
 *    outFile      required — the filename under dist/. A flat `lp3.html` is served by
 *                 Amplify at /lp3 with no redirect hop; see the note on THANK_YOU_PATH.
 *    variant      the basename of a module in variants/, imported on demand, whose
 *                 transform() runs last and is where this page diverges from the export.
 *    robots       a <meta name="robots"> value. Worth a deliberate answer: two indexable
 *                 landing pages that share a <title> compete with each other in search,
 *                 which is why /lp carries 'noindex, nofollow'. Asserted below whenever
 *                 it contains noindex, so a new page cannot silently lose it.
 *    title        \
 *    description  / override the shared PAGE_TITLE / PAGE_DESCRIPTION. A page written
 *                 for a different campaign almost certainly wants its own.
 *    slug         required — the name this page sends with every lead it takes, in the
 *                 webhook's `page` field. Not derived from outFile: a filename is a
 *                 deployment detail and this is what someone reads in a spreadsheet of
 *                 leads, so it is written down deliberately. See leadSenderScript().
 *    hero         { eyebrow, lines: [a, b, c] } replacing the export's own eyebrow and
 *                 three-line headline, and nothing else in the hero. This plus title and
 *                 description is the entire difference between the campaign pages below
 *                 and the page they were cloned from. See heroOverride().
 *
 *  Nothing else is needed to add a page. Google Tag Manager, the favicon, the
 *  /thank-you redirect and lead sender, the chat widget, the mobile nav, the sticky
 *  CTA, the footer credit and the accessibility launcher all ride buildLandingPage();
 *  amplify.yml publishes every file under dist/, customHttp.yml's cache rule is an
 *  HTML glob, robots.txt has no per-page rules and there is no sitemap.
 *
 *    tour         true on / only: the "Request a Tour" version of the page (button copy,
 *                 form title, name + phone + optional preferred location, the "our team
 *                 will call you" line). See step 27 in variants/shortened.mjs. */

// /: the shortened, redesigned page. Page-specific overrides live in
// variants/shortened.mjs, applied last — see buildLandingPage()'s own doc comment.
//
// hero here is the raw export's own original eyebrow/headline (see
// heroOverride()'s own anchor text below) — spelled out explicitly, rather
// than left as the old no-op `hero: null`, only so v2 has real hero data to
// read once it's turned on. heroOverride() replaces the anchor with these
// exact same words, so this is a no-op for what visitors see. sub/subShort
// are new: the v2 hero form's supporting line, adapted from PAGE_DESCRIPTION
// (the site's own existing, already-approved default copy) rather than
// written fresh.
//
// A named object rather than an inline entry because two entries build from it: / itself
// and /home-backup, the page / was before it became the Request a Tour version.
const HOME_PAGE = {
    outFile: 'index.html',
    slug: 'main',
    variant: 'shortened',
    v2: true,
    hero: {
      // Matches the other three shortened-variant pages' own eyebrow exactly
      // (all one location since the consolidation LOCATION_COPY's sweep exists
      // for) rather than the raw export's own, older "· Los Angeles" default.
      eyebrow: 'Commercial kitchen rental · USC / Central Los Angeles',
      lines: ['A certified kitchen.', 'No construction.', 'No waiting.'],
      // Adapted from PAGE_DESCRIPTION below (a literal, not a reference: PAGES
      // is evaluated before that const's own declaration line runs) -- rewritten
      // without its long dash (fine in a <meta description>, not in reader-
      // facing copy, where the sitewide guard applies) and without Van Nuys
      // (the business's old second location; LOCATION_COPY's own sweep exists
      // to catch this same fact going stale elsewhere, so this just starts
      // correct instead of relying on that sweep to fix it after the fact).
      sub:
        'Private, fully certified commercial kitchen space in Central Los Angeles, ' +
        'already built and already equipped. You bring the menu. We handle zoning, ' +
        'permitting and the city.',
      subShort: 'Private, certified kitchen space, built and equipped.',
    },
};

const PAGES = [
  // The Request a Tour version (approved brief "Request a Tour page test", Dec 2026).
  { ...HOME_PAGE, tour: true },

  // /home-backup: / exactly as it was before the Request a Tour change, kept so the
  // previous version can be restored or compared. noindex so it never competes with /
  // in search, and its own slug so a lead taken on it is told apart in the sheet.
  {
    ...HOME_PAGE,
    outFile: 'home-backup.html',
    slug: 'home-backup',
    robots: 'noindex, nofollow',
  },

  // The three below are / itself, cloned for a different search. Same variant, same
  // sections, same photographs, same reviews, same four forms, same thank-you page —
  // the visitor arrives at a page written for what they typed and then reads the page
  // that already converts. Only the hero and the two SEO tags differ, which is why they
  // are three registry entries and not three copies of anything.
  //
  // All three are indexable. That is a deliberate answer and not the safe default: four
  // near-identical pages compete with each other, and the reason to accept that here is
  // that each one targets a phrase the others do not rank for and carries its own title
  // saying so. If Google ever collapses them, the fix is canonical tags and a sitemap,
  // neither of which this site has yet.
  {
    outFile: 'ghost-kitchen.html',
    slug: 'ghost-kitchen',
    variant: 'shortened',
    // Phase 1 of the conversion update (popup fix, Hero lead form, phone rollout,
    // email-optional, CTA copy, honeypot removal, funnel events, performance) is
    // gated on this page only. Every other PAGES entry leaves v2 undefined, which
    // is falsy, so buildLandingPage()/shortened.mjs's `if (v2)` branches never run
    // for them — their output stays byte-for-byte what it is today. Flip this on
    // the other shortened-variant entries below only once Phase 1 is approved.
    v2: true,
    title: 'Ghost Kitchen & Virtual Restaurant Space For Rent In LA | ŌN Kitchens',
    // The en dash in 200–600 is the same character the page's own "Private kitchen
    // space, 200–600 sq ft." headline uses. It is a range, which is what an en dash is
    // for; the copy guard below is about em dashes joining clauses.
    description:
      'Run delivery brands from a certified kitchen. Private 200–600 sq ft space, ' +
      '24/7 access, no build-out. USC / Central Los Angeles.',
    // Rewritten descriptive-style for the v2 Hero (conversion update, section 2):
    // what we rent and where, not a slogan. Keeps this page's ghost-kitchen /
    // delivery topic. Unaffected by v2 — hero has always been per-page.
    hero: {
      eyebrow: 'Commercial kitchen rental · USC / Central Los Angeles',
      lines: ['Ghost Kitchen Space for Rent', 'in Central Los Angeles.', 'Built for Delivery Brands.'],
      // The hand-abbreviated 2-line mobile headline this page has always had
      // (see the v2 hero-form work in variants/shortened.mjs) — unchanged,
      // just now sourced from here instead of hardcoded at every call site.
      mobileLines: ['Ghost Kitchen Space in Central LA.', 'Built for Delivery Brands.'],
      sub:
        'Certified and ready to cook. Private kitchens, 200&ndash;600 sq ft or by the ' +
        'hour, with 24/7 access. Permitting and Health Department approval, handled.',
      subShort: 'Certified, ready-to-cook kitchens with 24/7 access.',
    },
  },
  {
    outFile: 'catering-health-permit.html',
    slug: 'catering-health-permit',
    variant: 'shortened',
    v2: true,
    title: 'Approved Kitchen For Your LA Catering Health Permit | ŌN Kitchens',
    description:
      'A catering health permit needs an approved commercial kitchen. Ours is ' +
      'inspected, equipped and ready: private space, monthly or hourly, in Central ' +
      'Los Angeles.',
    hero: {
      eyebrow: 'Commercial kitchen rental · USC / Central Los Angeles',
      lines: ['A catering kitchen.', 'Health Dept. approved.', 'Permit-ready today.'],
      // No hand-abbreviated mobileLines for this page (see variants/shortened.mjs:
      // v2 hero-form section for why that isn't mechanical) — mobile reuses these
      // same three lines at the mobile headline's own smaller size instead of a
      // shorter invented one.
      sub:
        'Inspected and equipped for your catering health permit. Private kitchen ' +
        'space, monthly or hourly, with 24/7 access, in Central Los Angeles.',
      subShort: 'Inspected kitchens, permit-ready today.',
    },
  },
  {
    outFile: 'fda-food-facility-registration.html',
    slug: 'fda-food-facility-registration',
    variant: 'shortened',
    v2: true,
    title: 'FDA-Registered & Organic-Ready Commercial Kitchen | ŌN Kitchens',
    description:
      'Need an FDA-registered or organic-certified facility to produce from? Private, ' +
      'inspected commercial kitchen space in Los Angeles. Monthly or hourly, ' +
      '24/7 access.',
    hero: {
      eyebrow: 'Commercial kitchen rental · USC / Central Los Angeles',
      lines: ['A registered facility.', 'FDA and organic.', 'Ready to produce.'],
      sub:
        'Private, inspected kitchen space for FDA-registered or organic-certified ' +
        'production. Monthly or hourly, with 24/7 access, in Central Los Angeles.',
      subShort: 'FDA-ready kitchens, 24/7 access.',
    },
  },

  // /van-nuys: where every Van Nuys ad points. The home page's design, header, forms,
  // chat, reviews and footer, with the copy, the location card, the FAQ and the head
  // (canonical, LocalBusiness JSON-LD, one <h1>) rewritten for the Van Nuys kitchen by
  // its own variant, which runs the shortened variant first and then changes only what
  // is Van Nuys-specific. So the four pages above build byte-for-byte as before. The
  // values the business still has to confirm (hours, parking, price, equipment) live
  // in one object at the top of variants/van-nuys.mjs; see the README.
  {
    outFile: 'van-nuys.html',
    slug: 'van-nuys',
    variant: 'van-nuys',
    v2: true,
    title: 'Commercial Kitchen for Rent in Van Nuys | ŌN Kitchens',
    description:
      'Certified commercial kitchen at 15136 Stagg St, Van Nuys, in the San Fernando ' +
      'Valley. Monthly or hourly rental. Book a tour: (844) 435-1633.',
    hero: {
      eyebrow: 'Commercial kitchen rental · Van Nuys / San Fernando Valley',
      // One headline, "Commercial Kitchen for Rent in Van Nuys", set as the template's
      // three lines. The trailing spaces keep the words apart in the <h1>'s text
      // (the spans are display:block, which a crawler reading textContent ignores).
      lines: ['Commercial Kitchen ', 'for Rent ', 'in Van Nuys'],
      mobileLines: ['Commercial Kitchen for Rent ', 'in Van Nuys'],
      sub:
        'A certified commercial kitchen at 15136 Stagg St, Van Nuys, CA 91405. Rent it ' +
        'monthly or by the hour. We go through permitting and Health Department setup ' +
        'with you.',
      // The phone hero shows the street address in the facts row right below this line,
      // so the short sub-line carries the rental model instead of repeating it.
      subShort: 'A certified commercial kitchen. Rent it monthly or by the hour.',
    },
  },

  // /lp: the original page, kept at a secondary URL so nothing that already linked to
  // it breaks. Carries noindex so it doesn't compete with / in search.
  { outFile: LP_FILE, slug: 'lp', robots: 'noindex, nofollow' },
];

/** Google Tag Manager container. A plain constant, not an env var like
 *  LEAD_WEBHOOK_URL: a container ID is public by design — it ships in the page source
 *  where anyone can read it — so there is nothing to keep out of the repo, and a build
 *  that silently shipped without analytics because a variable was unset would be worse
 *  than one that always has them. */
const GTM_ID = 'GTM-MLKLN4VG';

/** The container snippet, verbatim from GTM's own install page. Placed by
 *  tagEveryPage() directly after the viewport meta, which is as high in <head> as the
 *  read-only export lets us reach.
 *
 *  It is inline and synchronous, which is deliberate and not in tension with the
 *  "scripts deferred" work in README's Performance section: that win came from moving
 *  ~210 KB of blocking EXTERNAL fetches out of the parser's way. This is a few hundred
 *  bytes of inline script whose only job is to create window.dataLayer and inject
 *  gtm.js with async — no network fetch blocks the parser, and if googletagmanager.com
 *  is slow or blocked the page renders exactly as it does without it. */
function gtmHead() {
  return (
    `<!-- Google Tag Manager -->\n` +
    `<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':\n` +
    `new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],\n` +
    `j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=\n` +
    `'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);\n` +
    `})(window,document,'script','dataLayer','${GTM_ID}');</script>\n` +
    `<!-- End Google Tag Manager -->`
  );
}

/** Same container snippet as gtmHead(), timing-gated for one page — see DEFER_GTM
 *  below tagEveryPage() for which page and why.
 *
 *  window.dataLayer and the gtm.start marker are still created immediately, exactly
 *  like the eager version: this site's own dataLayer.push() event tracking
 *  (chat_open, generate_lead, etc. — see variants/shortened.mjs) pushes onto that
 *  array long before GTM itself loads either way, the array just queues them, and
 *  GTM's own page-load timing stays accurate since gtm.start still reflects the
 *  real navigation. Only the actual gtm.js fetch is held back — the ~469KB and the
 *  long main-thread tasks PageSpeed measured competing with first paint.
 *
 *  First cut of this (see git history) also fired on the first idle moment after
 *  `load`. Measured TBT went UP after shipping that version — 510ms to 4,630ms
 *  mobile — because the LCP stand-in (variants/shortened.mjs) moved FCP much
 *  earlier without moving support.js's own boot cost, so `load` firing early just
 *  meant GTM's ~2.8s of script work now started while React was still hydrating
 *  instead of after it, and TBT is everything long-task between FCP and TTI —
 *  moving FCP earlier without moving that cost pulled more of it inside the
 *  window instead of outside it. The `load`+idle path is gone: the only triggers
 *  now are genuine visitor engagement (first scroll/tap/keypress, unchanged) or a
 *  flat 5.5s from navigation start, whichever comes first — long enough to almost
 *  never land on top of support.js's own boot window, short enough that a visitor
 *  who never interacts still gets tagged. Unlike the Vimeo facade elsewhere in
 *  this rollout, this keeps the unconditional timeout — GTM is conversion
 *  tracking, not decoration, so it has to fire even for a visitor who never
 *  scrolls. */
function gtmHeadDeferred() {
  return (
    `<!-- Google Tag Manager -->\n` +
    `<script>\n` +
    `window.dataLayer = window.dataLayer || [];\n` +
    `window.dataLayer.push({'gtm.start': new Date().getTime(), event: 'gtm.js'});\n` +
    `(function () {\n` +
    `  var loaded = false;\n` +
    `  function loadGtm() {\n` +
    `    if (loaded) return;\n` +
    `    loaded = true;\n` +
    `    var d = document, s = 'script', l = 'dataLayer', i = '${GTM_ID}';\n` +
    `    var f = d.getElementsByTagName(s)[0], j = d.createElement(s);\n` +
    `    var dl = l != 'dataLayer' ? '&l=' + l : '';\n` +
    `    j.async = true;\n` +
    `    j.src = 'https://www.googletagmanager.com/gtm.js?id=' + i + dl;\n` +
    `    f.parentNode.insertBefore(j, f);\n` +
    `    ['scroll', 'pointerdown', 'keydown'].forEach(function (t) { window.removeEventListener(t, loadGtm, true); });\n` +
    `  }\n` +
    `  ['scroll', 'pointerdown', 'keydown'].forEach(function (t) { window.addEventListener(t, loadGtm, { capture: true, passive: true }); });\n` +
    `  setTimeout(loadGtm, 5500);\n` +
    `})();\n` +
    `</script>\n` +
    `<!-- End Google Tag Manager -->`
  );
}

/** The no-JS fallback, for immediately after <body>.
 *
 *  Safe there on the landing pages specifically because <x-dc> is body's only child and
 *  support.js mounts React with dc.replaceWith(hostEl) — it swaps that one element and
 *  never touches body-level siblings. A <noscript> inserted before it is a sibling of
 *  #dc-root, outside React's tree, and survives every re-render. */
function gtmNoscript() {
  return (
    `<!-- Google Tag Manager (noscript) -->\n` +
    `<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${GTM_ID}"\n` +
    `height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>\n` +
    `<!-- End Google Tag Manager (noscript) -->`
  );
}

/** The web fonts the design system asks for. Declared here as a <link> in <head>
 *  and stripped from the stylesheet's @import — see the head comment in buildIndex(). */
const FONT_CSS =
  'https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;700' +
  '&family=Barlow+Condensed:wght@400;600&display=swap';

/**
 * Where a submitted lead is POSTed, read from the environment at build time and
 * baked into the page. Set it in the Amplify console under
 * App settings -> Environment variables as LEAD_WEBHOOK_URL, then redeploy.
 *
 * Unset (the default) the page behaves exactly as before: validate, store the name
 * and phone for the thank-you page, redirect. Nothing is sent and nothing errors.
 *
 * This is a static site, so the POST is made by the visitor's browser. Two things
 * follow from that and neither can be engineered away client-side:
 *   - The URL is visible in the page source. Anyone who views source can post
 *     fabricated leads to it, so the receiver needs its own spam handling.
 *   - The response is opaque. The browser cannot read a cross-origin reply without
 *     CORS headers, so delivery is fire-and-forget: a rejected lead is not retried
 *     and not reported.
 * A server-side relay (an Amplify function, or a receiver that accepts a shared
 * secret) is the fix for both; the README says so.
 */
// Trimmed: a value pasted into the Amplify console arrives with a trailing space or
// newline more often than anyone would like, and untrimmed it is baked into the page
// verbatim — POSTing to a URL ending in %20, which fails for a reason nobody can see.
const LEAD_WEBHOOK_URL = (process.env.LEAD_WEBHOOK_URL || '').trim();

/** True when this build is running on AWS Amplify, which sets these itself. A local
 *  build sets neither, which is how the check below can be strict in the one place that
 *  ships to real visitors and stay permissive everywhere else. */
const ON_AMPLIFY = Boolean(process.env.AWS_APP_ID || process.env.AWS_BRANCH);

/**
 * Refuses to produce a deployable site that cannot deliver a lead.
 *
 * An unset variable used to produce a SUCCESSFUL build whose every lead was dropped on
 * the floor, with a warning in a log that nobody reads because the build passed. That is
 * the worst shape available: the forms validate, the visitor reaches /thank-you, Google
 * Tag Manager reports a conversion, and the inquiry is gone.
 *
 * Failing the build inverts it. A failed deploy leaves the previous, working site serving
 * — strictly better than a green deploy that silently discards everything. Local builds
 * and the very first Amplify build (which legitimately runs before the variable exists)
 * are unaffected, because neither is what ships to visitors.
 *
 * The fingerprint exists because a WRONG url is as damaging as a missing one and far
 * harder to notice. Host plus the last four characters of the path is enough to confirm
 * at a glance that the intended hook is wired, and not enough to reconstruct a secret in
 * a build log — which, as the README says, is not a private place.
 */
function checkWebhook(url) {
  if (!url) {
    if (!ON_AMPLIFY) return null;
    throw new Error(
      `[build] LEAD_WEBHOOK_URL is not set, and this is an Amplify build.\n` +
        `[build] Refusing to publish a site that would discard every lead it takes.\n` +
        `[build] Fix: Amplify console -> App settings -> Environment variables ->\n` +
        `[build] LEAD_WEBHOOK_URL = your endpoint, then redeploy. The previous deploy\n` +
        `[build] stays live until this succeeds, so no lead is lost in the meantime.`
    );
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch (err) {
    throw new Error(
      `[build] LEAD_WEBHOOK_URL is not a valid absolute URL. A stray quote or a leading ` +
        `space in the console value is the usual cause.`
    );
  }
  // https everywhere except a loopback receiver. A lead carries a name, a phone number
  // and an email and does not travel in clear text over a network — but 127.0.0.1 is not
  // a network, and the whole local test battery points the build at an http receiver on
  // localhost. An https-only rule silently broke every one of those tests the first time
  // it ran: the build failed, the previous dist/ stayed in place, and the suite reported
  // "0 POSTs received" as though the sender were broken.
  const loopback = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]';
  if (parsed.protocol !== 'https:' && !loopback) {
    throw new Error(
      `[build] LEAD_WEBHOOK_URL must be https — got ${parsed.protocol.replace(':', '')}. ` +
        `A lead carries a name, a phone number and an email; it does not travel in clear ` +
        `text. (http is allowed only for a loopback receiver, for local testing.)`
    );
  }
  if (loopback && ON_AMPLIFY) {
    throw new Error(
      `[build] LEAD_WEBHOOK_URL points at ${parsed.hostname}, which is a local test ` +
        `receiver, and this is an Amplify build. Every lead would be posted to an address ` +
        `that does not exist for a visitor. Set the real endpoint and redeploy.`
    );
  }
  const path = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.host}/…${path.slice(-4)}/`;
}
// Assigned at the top of main() rather than here. Thrown at module load, the message
// below would be buried under a Node stack trace — and it is the single most important
// message this build can print.
let WEBHOOK_FINGERPRINT = null;

/**
 * Inline sender, injected into <head>.
 *
 * sendBeacon is the primary path: the browser takes ownership of the request, so it
 * completes even though the page navigates to /thank-you a moment later. fetch with
 * keepalive is the fallback where sendBeacon is unavailable or refuses the payload.
 *
 * The body is form-encoded rather than JSON, and that is a deliberate reversal of an
 * earlier choice worth explaining. application/json would make this a preflighted
 * cross-origin request and sendBeacon cannot preflight, so JSON was previously sent
 * under a text/plain content type on the assumption that "every common receiver parses
 * a JSON body regardless of the stated type". That assumption was never verified, and
 * if it is wrong for a given receiver the failure is completely silent: the response is
 * opaque, so a Zap that stored the whole payload as one unusable blob would look
 * exactly like success from here.
 *
 * application/x-www-form-urlencoded removes the question. It is CORS-safelisted too, so
 * it stays a simple request and sendBeacon still works — and every webhook receiver
 * parses it into named fields with no interpretation required. URLSearchParams sets the
 * content type itself on both transports.
 *
 * Keys are flat for the same reason: a nested utm object has to be dug into downstream,
 * where utm_source is just a field. Absent parameters are omitted rather than sent,
 * because URLSearchParams would otherwise stringify null into the literal text "null",
 * which is worse than a missing field.
 */
/** Where the ?leaddebug=1 trail is kept. sessionStorage rather than a variable because
 *  the three form paths navigate to /thank-you a second after submitting; the trail has
 *  to outlive that. templates/thank-you.html spells the same key to read it back, and
 *  buildThankYou() checks the two still agree. */
const TRACE_KEY = 'on-lead-trace';

function leadSenderScript(url, slug) {
  // Only DELIVERY is conditional on the webhook. The dataLayer push and the spam gate
  // below are not: tracking and delivery are independent concerns, and the shape this
  // replaced compiled __onSendLead down to an empty function whenever LEAD_WEBHOOK_URL
  // was unset — which it was — so a push written inside that branch would never have
  // fired on the live site at all.
  const deliver = url
    ? `    var body = new URLSearchParams();
    var put = function (k, v) { if (v !== null && v !== undefined && v !== '') body.set(k, v); };

    put('name', lead.name);
    put('phone', lead.phone);
    put('email', lead.email);
    put('business', lead.business);
    put('form', lead.form);
    put('form_name', FORM_NAMES[lead.form] || lead.form);
    put('page', PAGE);
    // Present only when something looked off, so a clean lead carries no such field at
    // all and a filter in the receiver is a simple "does this key exist".
    put('spam_suspected', suspect);
    // Only the chat sends this — neither HTML form has a message field.
    put('note', lead.note);
    put('submittedAt', new Date().toISOString());
    put('pageUrl', location.href);
    put('referrer', document.referrer);
    var c = campaign();
    CAMPAIGN.forEach(function (k) { put(k, c[k]); });

    var url = ${JSON.stringify(url)};
    // Guarded rather than left to trace(): its arguments would otherwise be built on
    // every real submission just to be thrown away.
    if (DEBUG) trace('payload built', { fields: Array.from(body.keys()), bytes: body.toString().length });

    // The order here is load-bearing and unchanged: ONE delivery, with fetch as the
    // fallback only when sendBeacon refuses the payload. Sending by both paths would
    // be a tempting belt-and-braces and is actually a bug — it puts the same lead in
    // the receiver twice.
    //
    // What cannot be fixed from here: sendBeacon returning true means the browser
    // QUEUED the request, not that it sent one, and a queue the browser later discards
    // is indistinguishable from a delivery. trace() reports the return value so a
    // debug run can at least tell "the page never tried" from "the page tried and the
    // browser said yes" — the difference between a bug in this code and a bug past it.
    if (navigator.sendBeacon) {
      var queued = false;
      try { queued = navigator.sendBeacon(url, body); } catch (err) { trace('sendBeacon threw', String(err)); }
      trace('sendBeacon', queued ? 'accepted (queued — not proof of delivery)' : 'refused, falling back to fetch');
      if (queued) return;
    } else {
      trace('sendBeacon', 'unavailable in this browser, using fetch');
    }
    fetch(url, { method: 'POST', mode: 'no-cors', keepalive: true, body: body })
      .then(function () { trace('fetch', 'completed (opaque — the reply cannot be read cross-origin)'); })
      .catch(function (err) { trace('fetch FAILED', String(err)); });`
    : `    trace('DROPPED: no webhook URL was baked into this page at build time',
      'LEAD_WEBHOOK_URL was unset when Amplify built it');
    /* LEAD_WEBHOOK_URL unset at build time — the lead is not delivered anywhere. */`;

  return `<script>
(function () {
  // Spam gate. The webhook URL ships in the page source — unavoidable for a static site
  // that posts directly — so anything able to read the page can also post to it. These
  // listeners are registered here, in <head>, for the same reason the GTM <noscript>
  // lives outside #dc-root: the runtime re-renders on every scroll threshold and media
  // query change, and a document-level listener is the only thing that survives that.
  //
  // A person cannot fill a form without a pointer or key event, so the false-positive
  // risk is close to nil — which is the number that matters here, because a dropped real
  // lead costs far more than a spam one that gets through.
  //
  // Note what this cannot do: a bot that scrapes the URL and posts straight to the
  // endpoint never loads the page at all, so no client-side check can see it. That is a
  // property of static-site webhooks, not a gap in this code. See the README.
  // Diagnostics, off unless the URL carries ?leaddebug=1.
  //
  // Every way a lead can fail to arrive is silent by design: two spam gates return
  // without a word, an unset webhook compiles to a comment, a cross-origin reply is
  // opaque, and both delivery calls swallow their errors so nothing can block the
  // redirect. Individually each is right. Together they meant a real lead could vanish
  // with no way for anyone — the site owner included — to find out where.
  //
  // Records go to the console AND to sessionStorage, because the three form paths
  // navigate to /thank-you about a second after submitting and take the console with
  // them unless "Preserve log" happens to be ticked. sessionStorage survives a
  // same-origin navigation, so the trail can be read on the other side.
  //
  // Not on by default and not shown on the page: the honeypot and the interaction gate
  // only work while nobody knows they are there.
  var DEBUG = false;
  try { DEBUG = /(^|[?&])leaddebug=1(&|$)/.test(location.search); } catch (err) { /* ignore */ }
  var TRACE_KEY = ${JSON.stringify(TRACE_KEY)};
  function trace(step, detail) {
    if (!DEBUG) return;
    try { console.info('[lead] ' + step, detail === undefined ? '' : detail); } catch (err) { /* ignore */ }
    try {
      var log = JSON.parse(sessionStorage.getItem(TRACE_KEY) || '[]');
      log.push({ at: new Date().toISOString(), step: step, detail: detail === undefined ? null : detail });
      sessionStorage.setItem(TRACE_KEY, JSON.stringify(log.slice(-40)));
    } catch (err) { /* private mode — the console half still works */ }
  }
  if (DEBUG) {
    try { sessionStorage.removeItem(TRACE_KEY); } catch (err) { /* ignore */ }
    trace('lead debug on', 'submit the form, then read window.__leadTrace() here or on /thank-you');
  }
  // Readable from the console on either side of the redirect.
  window.__leadTrace = function () {
    try { return JSON.parse(sessionStorage.getItem(TRACE_KEY) || '[]'); } catch (err) { return []; }
  };

  var human = false;
  var mark = function (ev) { if (!ev || ev.isTrusted !== false) human = true; };
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (t) {
    document.addEventListener(t, mark, { capture: true, passive: true });
  });

  // Where the visit came from, captured the moment the page loads rather than read off
  // the URL at submit time.
  //
  // Reading it at submit looks equivalent and is not. A visitor who lands on
  // /?utm_source=facebook and then moves to /lp, or comes back through the browser's
  // history, is submitting from a URL with no campaign on it — and the lead would arrive
  // with the attribution silently blank. Stored on the first page of the visit it
  // survives all of that, and it is what "where they came from" actually means.
  //
  // sessionStorage, not localStorage: this is one visit, not one browser. A campaign
  // click three weeks ago should not be credited with today's lead. Overwrites on a
  // later landing that carries its own campaign, so the most recent real referral wins.
  var CAMPAIGN = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'];
  var CAMPAIGN_KEY = 'on-campaign';
  (function () {
    try {
      var q = new URLSearchParams(location.search);
      var found = {};
      CAMPAIGN.forEach(function (k) { if (q.get(k)) found[k] = q.get(k); });
      if (Object.keys(found).length) sessionStorage.setItem(CAMPAIGN_KEY, JSON.stringify(found));
    } catch (err) { /* private mode — the submit path falls back to the live URL */ }
  })();
  function campaign() {
    var q = new URLSearchParams(location.search);
    var stored = {};
    try { stored = JSON.parse(sessionStorage.getItem(CAMPAIGN_KEY) || '{}') || {}; } catch (err) { /* as above */ }
    var out = {};
    CAMPAIGN.forEach(function (k) { out[k] = q.get(k) || stored[k] || null; });
    return out;
  }

  // What each form is called for someone reading the lead, rather than for the code.
  // The form field keeps its own stable values: anything downstream that filters or
  // branches on it goes on working, and this rides alongside as the human-readable one.
  var FORM_NAMES = {
    'mid-page': 'Form 1 (top)',
    'end-of-page': 'Form 2 (bottom)',
    'modal': 'Button (popup)',
    'chat': 'Chat'
  };

  // Which landing page this lead came from, baked in at build time from the page's own
  // PAGES entry rather than derived from the URL at submit time.
  //
  // location.pathname is already sent as pageUrl and would look like the obvious source,
  // but it is the wrong one to key on downstream: it changes if a page is ever renamed
  // or moved behind a redirect, it arrives with a leading slash and no value for the
  // home page, and a visitor who lands on /ghost-kitchen is submitting from whatever URL
  // they are on by then. The slug is a stable name for the campaign, decided in the
  // registry next to the URL it belongs to, and it reads the same in a spreadsheet as it
  // does in the code.
  var PAGE = ${JSON.stringify(slug)};

  window.__onSendLead = function (lead) {
    trace('submit', { form: (lead && lead.form) || 'unknown', page: PAGE });

    // Suspicious leads are FLAGGED AND DELIVERED, never dropped.
    //
    // Both gates used to return here, and a returned lead ceased to exist — no delivery,
    // no record, no way for anyone including the site owner to learn it had happened. The
    // honeypot is a field named "website"; browser autofill and password managers fill
    // fields named that, routinely, and ignore autocomplete="off" while doing it. So the
    // cost of a false positive was a real inquiry vanishing in total silence, and there
    // was no evidence trail to even notice the pattern.
    //
    // Flagging inverts that. Every lead reaches the receiver; a suspicious one carries
    // spam_suspected, and the receiver filters — where a person can SEE what was filtered
    // and unfilter it. A false positive costs one row to ignore instead of one lost
    // customer.
    //
    // What does NOT change: a flagged lead is still kept out of the dataLayer below, so
    // spam cannot inflate the conversion count. Analytics drops it; delivery never does.
    // Those were always two separate concerns and only one of them needed the silence.
    //
    // The visitor and any bot still see exactly the same thing either way — the caller
    // redirects to /thank-you regardless — so the gates give nothing away.
    var suspect = null;
    if (lead && lead.trap) suspect = 'honeypot';
    else if (!human) suspect = 'no-interaction';
    if (suspect) {
      trace('FLAGGED as ' + suspect + ' — delivered anyway, filter it in the receiver',
        suspect === 'honeypot'
          ? 'the hidden "Company website" field had a value — usually browser autofill, not a bot'
          : 'no pointer, key or touch event was seen on this page before submit');
    }

    // GTM first, in its own try/catch, for two reasons. The delivery path below returns
    // early on a successful sendBeacon, so a push placed after it would be skipped on
    // the common path; and a tag failing must never stop a lead reaching the webhook.
    //
    // No name, phone or email goes in here, deliberately. Everything pushed to dataLayer
    // is readable by every tag configured in the container, and /thank-you's whole
    // sessionStorage design exists so that analytics can never capture a phone number.
    // Lead source and path only — enough to trigger a conversion, nothing personal.
    try {
      // Flagged leads are delivered but not counted: a conversion number inflated by spam
      // is worse than no number. This is the only thing the flag still suppresses.
      if (!suspect) {
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({
          event: 'generate_lead',
          form: (lead && lead.form) || 'unknown',
          page: location.pathname
        });
      }
    } catch (err) { /* never let a tag break the lead */ }
    try {
${deliver}
    } catch (err) { /* never let delivery block the redirect */ }
  };
})();
</script>`;
}

/** Desktop content width. `clamp` pins to the export's original 1240px at 1378px
 *  viewport and below, so nothing changes on laptops, tablets or phones; above that
 *  it tracks 90vw to a 1760px ceiling. */
const CONTENT_MAX = 'clamp(1240px, 90vw, 1760px)';

const PAGE_TITLE = 'ŌN Kitchens — Commercial Kitchen Rental, Los Angeles';
const PAGE_DESCRIPTION =
  'Private, fully certified commercial kitchen space in Van Nuys and Los Angeles ' +
  '— already built, already equipped. You bring the menu. We handle zoning, ' +
  'permitting and the city.';

/**
 * Strips the blueprint corner decoration — the "+" crosshair registration marks
 * drawn just outside each corner of a `.blueprint` box.
 *
 * The marks are `<i class="corner tl|tr|bl|br">` elements; the design system turns
 * each into an 11x11 box offset -6px outside the corner with crossing 1px
 * ::before/::after rules. They are `position: absolute`, so removing them cannot
 * move anything: absolutely positioned children sit outside normal flow and are
 * excluded from flex and grid layout, contributing nothing to their parent's size
 * or gaps. The `.blueprint` class itself is untouched, so every card, section and
 * button keeps its plain 1px border.
 *
 * Applied to the design export at build time rather than edited into it, so a
 * re-export from Claude Design cannot bring the decoration back.
 */
function stripCornerMarkup(html, label) {
  const TAG = /<i class="corner (?:tl|tr|bl|br)"[^>]*><\/i>/g;
  const kept = [];
  let removed = 0;

  for (const line of html.split('\n')) {
    if (!line.includes('class="corner')) {
      kept.push(line);
      continue;
    }
    removed += (line.match(TAG) || []).length;
    const rest = line.replace(TAG, '');
    // A line that held nothing but corner marks is dropped outright, rather than
    // left behind as stray indentation.
    if (rest.trim() !== '') kept.push(rest);
  }

  const out = kept.join('\n');
  if (out.includes('class="corner')) {
    throw new Error(
      `[build] ${label}: a corner element survived stripping — its markup no longer ` +
        `matches the expected <i class="corner tl|tr|bl|br"> shape. Update stripCornerMarkup().`
    );
  }
  return { html: out, removed };
}

/**
 * Scroll motion, appended to the export's own helmet <style> so every rule sits with
 * the existing [data-rev] / [data-tab] / [data-faq] motion rather than in a second
 * stylesheet with a different cascade position.
 *
 * The hiding strategy is deliberately the opposite of [data-rev]'s. That one writes
 * inline `opacity: 0`, which beats any non-important stylesheet rule — which is why
 * applyA11y has to carry an `!important` override for it, and why forgetting one
 * leaves content permanently invisible. These items hide via a `[data-hide]`
 * attribute the script adds instead, so the FINAL state is the default: if the
 * script never runs, if IntersectionObserver is missing, or if the visitor has
 * reduced motion, the content is simply already in place.
 *
 * Stagger comes from :nth-child rather than a JS-computed delay — the items are
 * siblings in all three sections (4 <li> steps, 4 cards, 5 rows).
 */
const MOTION_CSS = `
/* ---- per-item scroll reveal (build-time addition) ----
   The stagger delay is written by the script, not by :nth-child. Only items below
   the fold at mount are hidden, so on a phone where a group straddles the fold the
   first items are never hidden at all — an :nth-child delay would then leave a hole
   in the sequence and a dead beat before anything moved. The script counts hidden
   siblings instead, so the cascade is always 0, 90, 180… over what actually animates. */
[data-rev-item] { transition: opacity .55s ease, transform .55s ease; }
[data-rev-item][data-hide] { opacity: 0; transform: translateY(18px); }
/* how-it-works: the datum rail draws itself over the step's own top border, then
   the survey marker is planted — both reuse the section's existing vocabulary */
[data-step]::after {
  content: ""; position: absolute; top: -1px; left: 0; right: 0; height: 1px;
  background: var(--color-accent); transform-origin: left;
  transition: transform .6s ease;
}
[data-step][data-hide]::after { transform: scaleX(0); }
[data-step] > span[aria-hidden="true"] { transition: transform .45s cubic-bezier(.34, 1.4, .64, 1) .15s; }
[data-step][data-hide] > span[aria-hidden="true"] { transform: scale(0); }
/* pain cards: the numeral as a ghosted watermark, giving the flat boxes depth */
[data-num] { overflow: hidden; }
[data-num]::before {
  content: attr(data-num); position: absolute; right: -4px; top: -18px;
  font-family: var(--font-heading); font-weight: 600; font-size: 96px; line-height: 1;
  letter-spacing: 0.02em; pointer-events: none;
  color: color-mix(in srgb, var(--color-text) 7%, transparent);
}
/* benefits band: redefining two tokens recolours every inline
   color-mix(... var(--color-text) ...) inside the section at once.
   --color-accent-700 is remapped because #7A5216 is 2.7:1 on #141414 (fails AA)
   while #D9AB56 is 8.7:1. --color-bg is deliberately NOT redefined — the section
   never uses it, but .btn-primary reads it for its label colour and the CTA must
   stay identical to every other CTA on the page. */
[data-band="dark"] {
  --color-text: #FAF8F5;
  --color-divider: color-mix(in srgb, #FAF8F5 22%, transparent);
  --color-accent-700: #D9AB56;
  background: #141414;
  color: #FAF8F5;
}
/* The band remaps --color-accent-700 for its numerals, and .btn-primary's hover
   reads that same token — so inside a dark band the CTA's hover resolved to the
   band's #D9AB56: a 2.00:1 label, worse than the resting state this change was
   made to fix. Restoring the token inside the button keeps the ramp identical on
   every ground, which is the same reason --color-bg is left alone above. */
[data-band="dark"] .btn-primary { --color-accent-700: #7A5216; }
/* A dark band prints as white-on-white: browsers drop backgrounds when printing but
   keep colours. One rule restores the whole band because the colours are tokens. */
@media print {
  [data-band="dark"] {
    --color-text: #141414;
    --color-divider: color-mix(in srgb, #141414 16%, transparent);
    --color-accent-700: #7A5216;
    background: #fff !important;
    color: #141414 !important;
  }
}
`;

/**
 * Readability and mobile rhythm, appended to the same helmet <style> as MOTION_CSS.
 *
 * The rules key off the inline styles the design already writes rather than off
 * hook attributes, because the export sets every dimension inline and there is no
 * class to hang them on. That is safe for LENGTHS but not for colours: the DC
 * runtime parses each style attribute into a React style object and re-serialises
 * it through CSSOM, which rewrites #141414 to rgb(20, 20, 20) — the reason the
 * export's own [style*="#141414"] rescue rule matched nothing — while leaving
 * lengths and clamp() expressions byte-identical. Measured in the built page:
 * [style*="font-size: 15px"] matches 38 elements on a phone, [style*="#141414"]
 * matches 0.
 *
 * Why a media query at all: the export ships exactly ONE for the whole site
 * (prefers-reduced-motion). Everything else is clamp() and auto-fit, which scales
 * layout but not type — so a phone renders the desktop type scale verbatim, and
 * every clamp() floor tuned for a desktop minimum becomes a phone's fixed value.
 * 760px is the runtime's own phone breakpoint (matchMedia('(max-width: 760px)')).
 */
const READABILITY_CSS = `
/* ---- readability (build-time addition) ----
   The headline can out-measure a 320-414px viewport while the fallback font is
   still swapping in. The hero is a grid, and a grid item's automatic minimum size
   is its min-content width, so for the length of that swap the whole document
   scrolled sideways. Both rules are inert once Barlow Condensed lands. */
[style*="padding: clamp(88px, 11vh, 150px)"] { min-width: 0; }
[style*="padding: clamp(88px, 11vh, 150px)"] h1 { overflow-wrap: break-word; }

/* Mobile navigation. The button is always in the markup and hidden above the
   breakpoint, so it cannot blink in while isDesktop corrects itself at mount; the
   panel is absolute inside the sticky header so opening it moves nothing. */
[data-navpanel] {
  position: absolute; left: 0; right: 0; top: 100%;
  display: flex; flex-direction: column;
  margin: 0; padding: 0 var(--edge) 10px;
  background: var(--color-bg);
  border-bottom: 1px solid var(--color-divider);
  box-shadow: var(--shadow-lg);
  max-height: calc(100dvh - 100%);
  overflow-y: auto; overscroll-behavior: contain;
}
[data-navpanel] a {
  display: flex; align-items: center; min-height: 52px;
  border-top: 1px solid var(--color-divider);
  font-family: var(--font-heading); font-weight: 600; font-size: 16px;
  letter-spacing: 0.06em; text-transform: uppercase;
  text-decoration: none; color: var(--color-text);
}
[data-navpanel] a:first-child { border-top: 0; }
@media (min-width: 1000px) { [data-navbtn], [data-navpanel] { display: none !important; } }

/* Adding the menu button pushed the header past the width of a small phone: the row is
   var(--edge) + wordmark 105 + gap 20 + button 48 + gap 20 + CTA 139 + var(--edge) = 372px,
   at 320 and 360 the CTA wrapped to a second line and the sticky header doubled to 116px.
   Measured, not assumed. Tightening the gap, the CTA's side padding and the button to
   Apple's 44pt minimum brings the row to ~342px, which fits from 360 up. */
@media (max-width: 430px) {
  [data-siteheader] > div { gap: 12px !important; }
  [data-navbtn] { width: 44px !important; height: 44px !important; min-height: 44px !important; }
  [data-siteheader] a.btn-primary { padding-left: 13px !important; padding-right: 13px !important; }
}
/* Below ~350px even that does not fit, and the CTA is the redundant one: the hero's own
   full-size Schedule a Tour sits about 40px underneath, and the bottom bar carries one
   from 77px of scroll. A wrapped 116px sticky header costs more than this does. */
@media (max-width: 349px) {
  [data-siteheader] a.btn-primary { display: none !important; }
}

/* An in-page link used to stop a section's top edge behind the sticky header, which
   is 69px tall (a 68px row plus its 1px border) at every width, and a link to #top
   left the page 69px down instead of at the top. scroll-margin-top is honoured by
   the browser's own fragment navigation, so every link to these targets now stops
   just below the header. Listed by id rather than as a blanket [id] rule, so that
   input elements, which carry ids too, keep their own focus scrolling as it was. */
#top, #kitchens, #included, #reviews, #locations, #faq, #film,
#tour, #tour-form, #tour-mid { scroll-margin-top: 69px; }

/* The closing form's fields are near-black; its placeholders need the band's ink,
   not the page's. Higher specificity than the bare ::placeholder rule above, so
   order does not matter. */
[data-form="end"]::placeholder { color: color-mix(in srgb, #FAF8F5 62%, transparent); }
/* WCAG 2.2 SC 2.5.8, both layout-neutral — see the note in improveReadability(). */
[data-tap="logo"] { padding-block: 2px; }
[data-tap="footer"] { display: inline-block; }

/* The sticky CTA bar's own dark fill, painted past its own bottom edge. Mobile Safari
   can leave a sliver of the page's cream background showing below a bottom:0 fixed
   element while its own chrome (the address bar / bottom toolbar) is mid-animation on
   scroll — the layout viewport briefly lags the visual one. A box-shadow paints outside
   the element's own box without adding to page height or scroll size, so a generous
   80px of the same fill below the bar covers that gap with more of the bar, not the
   page, whichever direction the lag goes; it sits off-screen the rest of the time.
   The selector matches "0px", not "0": this bar only exists behind <sc-if value="{{
   showSticky }}">, so its style is never the static export text but whatever React
   writes on mount — and React's own style serialization always units a zero length,
   the one case where this codebase's usual "lengths survive verbatim" does not hold. */
[data-band="dark"][style*="position: fixed; left: 0px; right: 0px; bottom: 0px"] {
  box-shadow: 0 80px 0 0 #141414;
}

@media (max-width: 900px) {
  /* The hero reserves 82vh and bottom-aligns ~510px of content inside it, so the
     leftover — 45px at 390x844, 108px at 430x932, 217px at 768x1024 — stacks on
     top of a 93-113px padding and reads as dead space under the header. Both have
     to come down: dropping only the padding hands the space straight back to the
     grid. Carried past 760px because a portrait tablet has the worst of it. */
  [style*="min-height: clamp(600px, 82vh, 880px)"] { min-height: 0 !important; }
  [style*="padding: clamp(88px, 11vh, 150px)"] { padding-top: clamp(28px, 4vh, 44px) !important; }
}

@media (max-width: 760px) {
  /* 13px is the single most common size in the export (67 declarations) and it is
     nearly all uppercase labels tracked at 0.14em; 15px is the body default. */
  [style*="font-size: 13px"] { font-size: 14px !important; }
  [style*="font-size: 15px"] { font-size: 16px !important; }
  /* line-height 12px under a 13px font — a leading smaller than the type. It
     collides with itself the moment the label wraps, which the hero eyebrow does
     on every phone width. */
  [style*="line-height: 12px"] { line-height: 1.35 !important; }
  /* 1.50 is the WCAG 1.4.12 floor, not a comfortable phone measure. Scoped to the
     two body sizes so the 20/24 and 21/24 headings keep their tight leading. */
  [style*="font-size: 15px"][style*="line-height: 24px"],
  [style*="font-size: 16px"][style*="line-height: 24px"] { line-height: 1.6 !important; }
  /* Section padding pins to its 48px floor on a phone (6vw is 23px at 390) while
     the cards inside are padded 24px — so a section boundary reads barely stronger
     than a card edge and the page runs together. */
  [style*="padding: clamp(48px, 6vw, 96px) var(--edge);"] { padding-top: 68px !important; padding-bottom: 68px !important; }
  [style*="padding: clamp(48px, 6vw, 88px)"] { padding-top: 68px !important; }
  [style*="var(--edge) clamp(48px, 6vw, 96px)"] { padding-bottom: 68px !important; }
}
`;

/** Every element that paints its own #141414 background. Tagging them `data-band`
 *  gives the accessibility panel's high-contrast mode a selector that actually
 *  matches — see rewriteA11y() for why the export's own one cannot. */
const DARK_BANDS = [
  ['hero', '<section style="position: relative; isolation: isolate; background: #141414;'],
  ['mission', '<section aria-label="Our mission" style="position: relative; background: #141414;'],
  ['film', '<section id="film" aria-label="Watch the kitchens" style="background: #141414;'],
  ['final CTA', '<section id="tour" style="background: #141414;'],
  ['sticky bar', '<div style="position: fixed; left: 0; right: 0; bottom: 0; z-index: 80;'],
];

/** Returns [before, section, after] split around the section that starts with
 *  `openTag`, so a transform can be scoped to one section. Needed because the pain
 *  cards' markup (`class="blueprint" style="padding: 24px;"`) is byte-identical to
 *  four cards in the unrelated facility section. */
function sectionSlice(html, openTag, label) {
  const i = html.indexOf(openTag);
  if (i === -1 || html.indexOf(openTag, i + 1) !== -1) {
    throw new Error(`[build] ${label}: section anchor is missing or not unique.`);
  }
  const j = html.indexOf('</section>', i);
  if (j === -1) throw new Error(`[build] ${label}: no closing </section>.`);
  return [html.slice(0, i), html.slice(i, j), html.slice(j)];
}

/**
 * Adds the per-item scroll motion and turns the benefits sheet into a dark band.
 *
 * Must run BEFORE stripCornerMarkup: that pass deletes whole lines that held nothing
 * but corner marks, and the pain cards' corner line sits directly under the anchor
 * used here. Must also run before widenDesktopLayout, which counts `max-width: 1240px`
 * across the whole document and expects exactly 18 — the benefits restructure MOVES
 * that declaration onto a new inner div rather than adding one, keeping the count.
 */
function addScrollMotion(html, label) {
  const OPEN_A = '<section aria-label="How it works" style="border-bottom: 1px solid var(--color-divider);">';
  const OPEN_B = '<section data-rev style="max-width: 1240px; margin: 0 auto; padding: clamp(48px, 6vw, 96px) var(--edge);">';
  const OPEN_C = '<section data-rev style="max-width: 1240px; margin: 0 auto; padding: clamp(24px, 3vw, 40px) var(--edge) clamp(48px, 6vw, 96px);">';
  const CARD = '<div class="blueprint" style="padding: 24px;">';
  let out = html;

  // ---- stylesheet: append to the export's own motion block ----
  out = replaceExactly(
    out,
    '[data-marquee-wrap]:hover [data-marquee] { animation-play-state: paused; }\n',
    '[data-marquee-wrap]:hover [data-marquee] { animation-play-state: paused; }\n' + MOTION_CSS + READABILITY_CSS,
    1,
    'motion css'
  );
  out = replaceExactly(
    out,
    '  [data-rev], [data-faq] svg, [data-tab] { transition: none !important; }',
    '  [data-rev], [data-rev-item], [data-step]::after, [data-step] > span[aria-hidden="true"],\n' +
      '  [data-faq] svg, [data-tab] { transition: none !important; }',
    1,
    'reduced-motion list'
  );

  // ---- tag every dark band so high contrast has a selector that matches ----
  for (const [name, anchor] of DARK_BANDS) {
    const tagged = anchor.replace(/^<(section|div)/, (m, t) => `<${t} data-band="dark"`);
    out = replaceExactly(out, anchor, tagged, 1, `dark band: ${name}`);
  }

  // ---- section A: stagger the steps, draw the rail, plant the markers ----
  out = replaceExactly(
    out,
    '<li style="border-top: 1px solid var(--color-divider); padding-top: 16px; position: relative;">',
    '<li data-rev-item data-step style="border-top: 1px solid var(--color-divider); padding-top: 16px; position: relative;">',
    4,
    'how-it-works steps'
  );

  // ---- section B: stagger the pain cards, add the ghosted numeral ----
  // The card markup is byte-identical to four cards in the facility section, so this
  // is scoped to section B and the global count is asserted either side.
  const cardsBefore = (out.match(new RegExp(CARD.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
  if (cardsBefore !== 8) {
    throw new Error(`[build] ${label}: expected 8 identical 24px cards, found ${cardsBefore}.`);
  }
  {
    const [pre, sec, post] = sectionSlice(out, OPEN_B, `${label} section B`);
    const parts = sec.split(CARD);
    if (parts.length !== 5) {
      throw new Error(`[build] ${label}: expected 4 pain cards in section B, found ${parts.length - 1}.`);
    }
    let rebuilt = parts[0];
    for (let i = 1; i < parts.length; i++) {
      rebuilt += `<div class="blueprint" data-rev-item data-num="0${i}" style="padding: 24px;">` + parts[i];
    }
    out = pre + rebuilt + post;
  }
  const cardsAfter = (out.match(new RegExp(CARD.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
  if (cardsAfter !== 4) {
    throw new Error(`[build] ${label}: expected 4 untouched cards to remain, found ${cardsAfter}.`);
  }

  // ---- section C: dark band, its own eyebrow, row-by-row reveal ----
  {
    const [pre, sec, post] = sectionSlice(out, OPEN_C, `${label} section C`);
    let body = sec.slice(OPEN_C.length);

    // Rows reveal one at a time — the list visibly fills in.
    body = replaceExactly(
      body,
      '<div style="display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 24px; padding: 18px 24px; border-bottom: 1px solid color-mix(in srgb, var(--color-text) 8%, transparent);">',
      '<div data-rev-item style="display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 24px; padding: 18px 24px; border-bottom: 1px solid color-mix(in srgb, var(--color-text) 8%, transparent);">',
      4,
      'benefit rows'
    );
    body = replaceExactly(
      body,
      '<div style="display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 24px; padding: 18px 24px;">',
      '<div data-rev-item style="display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 24px; padding: 18px 24px;">',
      1,
      'benefit last row'
    );

    // The section carries no eyebrow of its own, which is why the page's numbered
    // spine reads 01 -> 03 with 02 missing. Give it the 02 slot it already claims
    // inside the frame as "Sheet 02".
    body = replaceExactly(
      body,
      '<div class="blueprint" style="position: relative;">',
      '<span style="display: block; font-size: 13px; line-height: 12px; letter-spacing: 0.14em; text-transform: uppercase; font-weight: 600; color: var(--color-accent-700); margin-bottom: 12px;">02 &middot; The easy upgrade</span>\n' +
        '      <hr style="height: 1px; border: 0; margin: 0 0 clamp(28px, 4vw, 44px); background: var(--color-divider);" />\n' +
        '      <div class="blueprint" style="position: relative;">',
      1,
      'benefits eyebrow'
    );

    // Full-bleed dark band. max-width and the horizontal padding stay on the SAME
    // element so box-sizing keeps the content box identical to every other section;
    // only the vertical padding moves out to the band. data-rev moves inward too —
    // left on the band it would fade and slide the dark background itself.
    const open =
      '<section data-band="dark" style="background: #141414; padding: clamp(48px, 6vw, 88px) 0; margin-top: clamp(24px, 3vw, 40px);">\n' +
      '    <div data-rev style="max-width: 1240px; margin: 0 auto; padding: 0 var(--edge);">';
    out = pre + open + body + '\n    </div>\n  ' + post;
  }

  return out;
}

/**
 * The readability changes that live in the markup rather than the stylesheet.
 *
 * Runs after addScrollMotion, so the benefits-band restructure is already in place,
 * and before stripCornerMarkup and guardGridMinimums, whose counts are unaffected:
 * moving figures between two grids inside one section changes neither the number of
 * corner marks nor the number of grid minimums.
 */
function improveReadability(html, label) {
  let out = html;

  // ---- contrast: the four fades that fail WCAG AA on the light ground ----
  // Composited over #FAF8F5 the export's muted tiers measure 4.01:1 (55%),
  // 4.42:1 (58%), 4.72:1 (60%) and 5.05:1 (62%) against a 4.5:1 requirement —
  // 19 declarations, all of them `color:`. The four 8% uses are `border-bottom`
  // hairlines and are deliberately untouched; raising those would turn the
  // page's hairlines into rules.
  //
  // They collapse onto one 70% tier (6.66:1) instead of being nudged
  // individually: no reader distinguishes 4.01 from 5.05, and the hierarchy that
  // does carry meaning is the one above — 70 < 72 < 78 < 80 < 86 < 100.
  // 60% is 2, not 3: singleLocation() runs before this and removes the second
  // location's footer column, which carried one of them.
  for (const [pct, n] of [['55', 2], ['58', 12], ['60', 2], ['62', 2]]) {
    out = replaceExactly(
      out,
      `color-mix(in srgb, var(--color-text) ${pct}%, transparent)`,
      'color-mix(in srgb, var(--color-text) 70%, transparent)',
      n,
      `contrast floor ${pct}%`
    );
  }

  // ---- placeholders: a latent trap, not a live bug ----
  // Nothing renders through these rules today — the design gives every field a
  // visible label and sets no placeholder attribute anywhere, which is the better
  // pattern and the reason this went unnoticed. But the export ships a single
  // `::placeholder` rule for the whole site, and the closing form sits on the
  // #141414 band with `background: color-mix(in srgb, #FAF8F5 8%, transparent)` —
  // a field resolving to rgb(38, 38, 38). A 42%-black placeholder over that
  // resolves to rgb(31, 31, 31): 1.06:1, invisible. Adding one placeholder to the
  // page's primary conversion form would have produced exactly that, silently.
  // 64% is 5.12:1 over the light form's --color-surface field, and the dark form
  // gets its own light variant in READABILITY_CSS keyed on the data-form="end"
  // every input in it already carries.
  out = replaceExactly(
    out,
    '::placeholder { color: color-mix(in srgb, #141414 42%, transparent); }',
    '::placeholder { color: color-mix(in srgb, #141414 64%, transparent); }',
    1,
    'placeholder contrast'
  );

  // ---- tap targets ----
  // Two links are under the 24x24 of WCAG 2.2 SC 2.5.8. Both reach it without
  // moving anything, which is why they are fixed here rather than left as a design
  // decision: the header row's height is set by the 52px CTA inside a 68px
  // min-height, and the footer link's paragraph line box is already 24px, so the
  // link only has to fill it.
  out = replaceExactly(
    out,
    '<a href="#top" style="display: flex; align-items: baseline; gap: 8px;',
    '<a href="#top" data-tap="logo" style="display: flex; align-items: baseline; gap: 8px;',
    1,
    'header logo tap target'
  );
  out = replaceExactly(
    out,
    '<p style="margin: 0; font-size: 15px; line-height: 24px;"><a href="#tour">Schedule a tour</a></p>',
    '<p style="margin: 0; font-size: 15px; line-height: 24px;"><a href="#tour" data-tap="footer">Schedule a tour</a></p>',
    1,
    'footer link tap target'
  );

  // ---- reviews: open with three quotes instead of six ----
  // The section shows 6 of 12 and hides the rest behind a "See more reviews"
  // button that already exists, driven by state that already exists. Three of the
  // visible six move into that hidden grid: no new state, no new markup, nothing
  // deleted, and the control's own label already covers both directions. On a
  // phone the grid is one column, so this takes three full cards of near-identical
  // praise out of the scroll — the largest perceived-density win available without
  // touching a word of copy. The 4.9 aggregate and the screenshot marquee, both
  // above it, still carry the proof.
  {
    const GRID = 'display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: clamp(20px, 2.6vw, 32px)';
    const OPEN_VISIBLE = `<div style="${GRID};">`;
    const OPEN_HIDDEN = `<div style="${GRID}; margin-top: clamp(20px, 2.6vw, 32px);">`;
    const FIG = '<figure class="blueprint" style="margin: 0; padding: 22px; display: flex; flex-direction: column; gap: 14px;">';
    const END = '</figure>';

    const total = out.split(FIG).length - 1;
    if (total !== 12) {
      throw new Error(`[build] ${label}: expected 12 testimonial figures, found ${total}.`);
    }
    const iVis = out.indexOf(OPEN_VISIBLE);
    const iHid = out.indexOf(OPEN_HIDDEN);
    if (iVis === -1 || iHid <= iVis || out.indexOf(OPEN_VISIBLE, iVis + 1) !== -1) {
      throw new Error(`[build] ${label}: the two review grids are missing or out of order.`);
    }
    const parts = out.slice(iVis + OPEN_VISIBLE.length, iHid).split(FIG);
    if (parts.length !== 7) {
      throw new Error(`[build] ${label}: expected 6 visible reviews, found ${parts.length - 1}.`);
    }
    // Everything after the sixth </figure> is the grid's own close plus the <sc-if>
    // that opens the hidden half; it has to stay where it is.
    const cut = parts[6].lastIndexOf(END) + END.length;
    const figures = parts.slice(1).map((p, i) => FIG + (i === 5 ? p.slice(0, cut) : p));
    out =
      out.slice(0, iVis + OPEN_VISIBLE.length) +
      parts[0] + figures.slice(0, 3).join('') +
      parts[6].slice(cut) +
      OPEN_HIDDEN + figures.slice(3).join('') +
      out.slice(iHid + OPEN_HIDDEN.length);

    if (out.split(FIG).length - 1 !== 12) {
      throw new Error(`[build] ${label}: a testimonial was lost moving the reviews.`);
    }
  }

  return out;
}

/** The header's five section links, lifted from the desktop <nav> so the two menus
 *  can never drift apart. */
const NAV_LINKS = [
  ['#kitchens', 'Kitchens'],
  ['#included', "What's Included"],
  ['#reviews', 'What Clients Say'],
  ['#locations', 'Locations'],
  ['#faq', 'FAQ'],
];

/**
 * Gives every viewport under 1000px a navigation menu, because none had one.
 *
 * The header's <nav> is wrapped in `<sc-if value="{{ isDesktop }}">` and isDesktop is
 * `matchMedia('(min-width: 1000px)')` — so phones AND portrait tablets rendered no
 * navigation at all, not a collapsed one. This adds the button and the panel, wired
 * through the runtime's own state machine exactly as `moreReviews` is: state,
 * handler, render values, <sc-if>.
 *
 * Two decisions worth keeping:
 *
 * The button is unconditional markup hidden by a media query, not an <sc-if> on a
 * state value. isDesktop starts optimistically `true` and is corrected in
 * componentDidMount, so a state-gated button would blink into existence on every
 * phone load.
 *
 * The panel is `position: absolute`, not another line in the header's flex row. The
 * header is `position: sticky`, and a stuck sticky element still occupies its flow
 * box up-page — so growing it would push the whole document down by the panel's
 * height while the scroll position stayed put, and the content under the reader's
 * thumb would jump.
 */
function addMobileNav(html, label) {
  let out = html;

  // ---- state, handler, render values, and the two places that close it ----
  out = replaceExactly(
    out,
    '      moreReviews: false,',
    '      moreReviews: false, navOpen: false,',
    1,
    'nav state'
  );
  out = replaceExactly(
    out,
    '  toggleReviews = () => this.setState(s => ({ moreReviews: !s.moreReviews }));',
    '  toggleReviews = () => this.setState(s => ({ moreReviews: !s.moreReviews }));\n' +
      '  toggleNav = () => this.setState(s => ({ navOpen: !s.navOpen }));\n' +
      // A link in the menu closes it one task later rather than at once. Closing at
      // once removed the tapped <a> from the page (React flushes the update in a
      // microtask, before the click's default action runs), so the browser was asked
      // to follow a link that was no longer in the document. Chromium follows it
      // anyway; nothing guarantees every engine will. Deferred, the jump starts while
      // the link is still there and the menu closes a moment after.
      '  closeNavDeferred = () => setTimeout(() => this.setState({ navOpen: false }), 0);',
    1,
    'nav handler'
  );
  out = replaceExactly(
    out,
    '      toggleReviews: this.toggleReviews,',
    '      toggleReviews: this.toggleReviews,\n' +
      '      navOpen: s.navOpen,\n' +
      '      navClosed: !s.navOpen,\n' +
      '      toggleNav: this.toggleNav,\n' +
      '      closeNavDeferred: this.closeNavDeferred,',
    1,
    'nav render values'
  );
  out = replaceExactly(
    out,
    "    this._onKey = (ev) => { if (ev.key === 'Escape' && this.state.a11yOpen) this.setState({ a11yOpen: false }); };",
    "    this._onKey = (ev) => {\n" +
      "      if (ev.key !== 'Escape') return;\n" +
      "      if (this.state.a11yOpen) this.setState({ a11yOpen: false });\n" +
      "      if (this.state.navOpen) this.setState({ navOpen: false });\n" +
      "    };\n" +
      "    // A tap anywhere outside the header closes the menu.\n" +
      "    //\n" +
      "    // Capture phase, deliberately. In the bubble phase this fires after React has\n" +
      "    // already re-rendered — and the button's own click swaps its hamburger icon for\n" +
      "    // a close icon, so ev.target is the <path> that render just detached. closest()\n" +
      "    // on an orphaned node returns null, the header test fails, and the menu closes\n" +
      "    // in the same click that opened it. Running first means the DOM is still intact\n" +
      "    // and this.state is still the pre-click value: the opening click sees navOpen\n" +
      "    // false and bails, and a click on the button while open is inside <header> and\n" +
      "    // bails too, leaving React's own toggle to close it. Scoped to the site header\n" +
      "    // by attribute: the benefits sheet has a <header> of its own.\n" +
      "    this._onDocClick = (ev) => {\n" +
      "      if (!this.state.navOpen) return;\n" +
      "      if (ev.target && ev.target.closest && ev.target.closest('[data-siteheader]')) return;\n" +
      "      this.setState({ navOpen: false });\n" +
      "    };\n" +
      "    document.addEventListener('click', this._onDocClick, true);",
    1,
    'nav escape + outside click'
  );
  // Crossing a breakpoint closes it, so the button's aria-expanded can never disagree
  // with a panel the media query has hidden.
  out = replaceExactly(
    out,
    '    const sync = () => this.setState({\n      isPhone: this._mq.matches,',
    '    const sync = () => this.setState({\n      navOpen: false,\n      isPhone: this._mq.matches,',
    1,
    'nav closes on breakpoint change'
  );
  out = replaceExactly(
    out,
    '    if (this._onKey) window.removeEventListener(\'keydown\', this._onKey);',
    '    if (this._onKey) window.removeEventListener(\'keydown\', this._onKey);\n' +
      '    if (this._onDocClick) document.removeEventListener(\'click\', this._onDocClick, true);',
    1,
    'nav listener cleanup'
  );

  // ---- the button and the panel, in the header ----
  // The site header needs a hook of its own. It is not the only <header> in the document:
  // the benefits sheet has one for its "Sheet 02" strip, so `header`, `header > div` and
  // closest('header') all match two elements — and the outside-click test below reads as
  // "did this tap land in the site header?", which a tap on that strip would wrongly
  // satisfy, leaving the menu open.
  out = replaceExactly(
    out,
    '<header style="position: sticky; top: 0; z-index: 60;',
    '<header data-siteheader style="position: sticky; top: 0; z-index: 60;',
    1,
    'site header hook'
  );

  const icon = (paths) =>
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="1.5" stroke-linecap="round" aria-hidden="true">' + paths + '</svg>';
  const button =
    '<button type="button" data-navbtn onClick="{{ toggleNav }}" aria-expanded="{{ navOpen }}" ' +
      'aria-controls="site-nav" aria-label="Menu" class="btn btn-secondary" ' +
      'style="width: 48px; height: 48px; min-height: 48px; padding: 0; flex: none; ' +
      'margin-left: auto;">\n' +
    '      <sc-if value="{{ navClosed }}" hint-placeholder-val="{{ true }}">' +
      icon('<path d="M4 7h16"></path><path d="M4 12h16"></path><path d="M4 17h16"></path>') +
      '</sc-if>\n' +
    '      <sc-if value="{{ navOpen }}">' +
      icon('<path d="M6 6l12 12"></path><path d="M18 6L6 18"></path>') +
      '</sc-if>\n' +
    '    </button>\n';
  const panel =
    '<sc-if value="{{ navOpen }}">\n' +
    '      <nav id="site-nav" data-navpanel aria-label="Sections">\n' +
    NAV_LINKS.map(([href, text]) =>
      `        <a href="${href}" onClick="{{ closeNavDeferred }}">${text}</a>\n`).join('') +
    '      </nav>\n' +
    '    </sc-if>\n';
  // After the CTA, not before it: the header reads wordmark, then Schedule a Tour,
  // then the menu at the right-hand end. The logo already carries `margin-right: auto`
  // and the button now carries `margin-left: auto`, so the free space splits either
  // side of the CTA and it sits in the middle rather than flush against the menu.
  out = replaceExactly(
    out,
    '  </div>\n</header>',
    '    ' + button + '    ' + panel + '  </div>\n</header>',
    1,
    'nav markup'
  );

  return out;
}

/**
 * Patches the export's runtime: the reveal observer, the sticky CTA, the
 * accessibility sheet, and the hero video's phone gate.
 */
function rewriteRuntime(html, label) {
  let out = html;

  // ---- reveal observer ----
  // Two changes. It now also drives [data-rev-item], which hides via an attribute
  // rather than an inline style so the final state is the default. And it bails when
  // the accessibility panel's Stop motion is already on: that setting is persisted
  // separately from the OS one and applied before setState has landed, so without
  // this the observer hides content the panel's stylesheet then has to fight back
  // into view with !important — and toggling Stop motion off would drop that shield
  // and blank whatever had not been scrolled past yet.
  out = replaceExactly(
    out,
    `    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !('IntersectionObserver' in window)) return;
    // Only hide what is already below the fold, so nothing visible ever flashes
    // and the page reads fine with JS disabled.
    const targets = Array.from(document.querySelectorAll('[data-rev]'))
      .filter(el => el.getBoundingClientRect().top > window.innerHeight * 0.9);
    if (!targets.length) return;
    targets.forEach(el => { el.style.opacity = '0'; el.style.transform = 'translateY(16px)'; });
    this._io = new IntersectionObserver((entries, obs) => {
      entries.forEach(en => {
        if (!en.isIntersecting) return;
        en.target.style.opacity = '1';
        en.target.style.transform = 'none';
        obs.unobserve(en.target);
      });
    }, { rootMargin: '0px 0px -12% 0px', threshold: 0.05 });
    targets.forEach(el => this._io.observe(el));`,
    `    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let stillOn = false;
    try { stillOn = !!(JSON.parse(localStorage.getItem('on-a11y') || 'null') || {}).still; } catch (err) { /* private mode */ }
    if (reduce || stillOn || !('IntersectionObserver' in window)) return;
    // Only hide what is already below the fold, so nothing visible ever flashes
    // and the page reads fine with JS disabled.
    const below = el => el.getBoundingClientRect().top > window.innerHeight * 0.9;
    const targets = Array.from(document.querySelectorAll('[data-rev]')).filter(below);
    const items = Array.from(document.querySelectorAll('[data-rev-item]')).filter(below);
    if (!targets.length && !items.length) return;
    targets.forEach(el => { el.style.opacity = '0'; el.style.transform = 'translateY(16px)'; });
    // Stagger across the hidden siblings only. A group that straddles the fold has
    // its first items left visible, so counting all children would leave a hole in
    // the cascade and a dead beat before anything moved.
    const rank = new Map();
    items.forEach(el => {
      const n = rank.get(el.parentElement) || 0;
      rank.set(el.parentElement, n + 1);
      if (n) el.style.transitionDelay = (n * 90) + 'ms';
      el.setAttribute('data-hide', '');
    });
    this._io = new IntersectionObserver((entries, obs) => {
      entries.forEach(en => {
        if (!en.isIntersecting) return;
        if (en.target.hasAttribute('data-rev-item')) {
          en.target.removeAttribute('data-hide');
        } else {
          en.target.style.opacity = '1';
          en.target.style.transform = 'none';
        }
        obs.unobserve(en.target);
      });
    }, { rootMargin: '0px 0px -12% 0px', threshold: 0.05 });
    targets.concat(items).forEach(el => this._io.observe(el));`,
    1,
    'reveal observer'
  );

  // ---- sticky CTA: on as soon as the visitor scrolls, and on to the end ----
  // Two things were wrong. #hero-sentinel is named for the hero but sits *below* the
  // partners strip and the how-it-works list, so the bar did not appear until ~1350px
  // of scroll — 13% of the page, measured. And `!tourVisible` fought the 76px spacer
  // the fixed bar needs to clear the footer: that spacer is inside the document, so
  // dropping it shortened the page, which moved the scroll position, which moved
  // #tour back across the observer's 0.15 threshold, which put the spacer back. A
  // feedback loop, worst on a short viewport where 76px is a large share of the
  // screen. Measured on the previous build: the document alternated between 15441 and
  // 15517px while scrolling.
  //
  // So: the bar keys off <main> with a small hysteresis, the #tour observer is gone,
  // and the spacer below is unconditional — the document height is now constant.
  // The read stays getBoundingClientRect()-based, which is what the export was
  // reaching for with a sentinel: it does not assume the viewport is the scroller.
  out = replaceExactly(
    out,
    `    const sentinel = document.getElementById('hero-sentinel');
    if (sentinel && 'IntersectionObserver' in window) {
      this._ioHero = new IntersectionObserver(([en]) => {
        const past = !en.isIntersecting && en.boundingClientRect.top < 0;
        if (past !== this.state.scrolled) this.setState({ scrolled: past });
      }, { threshold: 0 });
      this._ioHero.observe(sentinel);
    }
    // belt and braces: the scroll container may be body rather than the viewport
    this._onScroll = () => {
      if (!sentinel) return;
      const past = sentinel.getBoundingClientRect().top < 0;
      if (past !== this.state.scrolled) this.setState({ scrolled: past });
    };
    document.addEventListener('scroll', this._onScroll, { capture: true, passive: true });
    this._onScroll();
    const tour = document.getElementById('tour');
    if (tour && 'IntersectionObserver' in window) {
      this._ioTour = new IntersectionObserver(([en]) => this.setState({ tourVisible: en.isIntersecting }), { threshold: 0.15 });
      this._ioTour.observe(tour);
    }`,
    `    const top = document.getElementById('top');
    let ticking = false;
    const measure = () => {
      ticking = false;
      if (!top) return;
      const y = -top.getBoundingClientRect().top;
      // hysteresis, so a scroll that rests on the boundary cannot chatter
      const past = this.state.scrolled ? y > -16 : y > 8;
      if (past !== this.state.scrolled) this.setState({ scrolled: past });
    };
    this._onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(measure);
    };
    document.addEventListener('scroll', this._onScroll, { capture: true, passive: true });
    measure();`,
    1,
    'sticky CTA trigger'
  );
  out = replaceExactly(
    out,
    '      showSticky: s.scrolled && !s.tourVisible,',
    '      showSticky: s.scrolled,',
    1,
    'sticky CTA condition'
  );
  out = replaceExactly(
    out,
    '      scrolled: false, tourVisible: false, videoOpen: false,',
    '      scrolled: false, videoOpen: false,',
    1,
    'drop tourVisible state'
  );
  out = replaceExactly(
    out,
    '    if (this._ioTour) this._ioTour.disconnect();\n',
    '',
    1,
    'drop tour observer cleanup'
  );
  // The spacer that keeps the fixed bar off the footer stops being conditional: a
  // document whose height changes with the bar is what made the bar flicker.
  out = replaceExactly(
    out,
    '  <sc-if value="{{ showSticky }}">\n    <div style="height: 76px;"></div>\n  </sc-if>',
    '  <div aria-hidden="true" style="height: 76px;"></div>',
    1,
    'sticky CTA spacer'
  );

  // ---- high contrast: give it a selector that actually matches ----
  // The export's rescue rule keys off [style*="#141414"], but the DC runtime parses
  // every style attribute into a React style object and re-serialises it through
  // CSSOM, so the served DOM says `background: rgb(20, 20, 20)` and that selector
  // matches nothing. The blanket `color: #000000` therefore lands unopposed on every
  // dark section: verified 1.02:1 black-on-black across the hero, the film section
  // and the final CTA today. Keyed on the data-band attribute instead.
  out = replaceExactly(
    out,
    `      '[style*="#FAF8F5"] p, [style*="#141414"] p, [style*="#141414"] li { color: #ffffff !important; }'`,
    `      '[data-band="dark"] { background: #000000 !important; color: #ffffff !important; --color-text: #ffffff; --color-divider: #ffffff; --color-accent-700: #ffffff; }',
      '[data-band="dark"] p, [data-band="dark"] li, [data-band="dark"] dd, [data-band="dark"] dt, [data-band="dark"] span, [data-band="dark"] h1, [data-band="dark"] h2, [data-band="dark"] h3, [data-band="dark"] label, [data-band="dark"] a { color: #ffffff !important; }'`,
    1,
    'high-contrast dark bands'
  );

  // High contrast redefines --color-accent and --color-accent-700 at :root but not
  // -600, which is now what the primary button paints with — so without this the
  // page's main call to action would be the one thing the mode could not reach.
  // #5c4008 is 9.58:1 against the mode's white ground.
  out = replaceExactly(
    out,
    "':root { --color-text: #000000; --color-bg: #ffffff; --color-accent: #6b4409; --color-accent-700: #4a2f06; --color-divider: #000000; }'",
    "':root { --color-text: #000000; --color-bg: #ffffff; --color-accent: #6b4409; --color-accent-600: #5c4008; --color-accent-700: #4a2f06; --color-divider: #000000; }'",
    1,
    'high-contrast accent-600'
  );

  // ---- stop motion: un-hide anything the observer had already staged ----
  // The CSS rescue alone is not enough. It only masks the staged state, so turning
  // Stop motion back OFF drops the mask and re-hides every element the visitor had
  // not yet scrolled past. Clearing the staged state outright and retiring the
  // observer makes the change one-way, so the off path has nothing left to expose.
  out = replaceExactly(
    out,
    `      '[data-rev] { opacity: 1 !important; transform: none !important; }'`,
    `      '[data-rev] { opacity: 1 !important; transform: none !important; }',
      '[data-hide] { opacity: 1 !important; transform: none !important; }'`,
    1,
    'stop-motion rescue'
  );
  out = replaceExactly(
    out,
    `    el.textContent = rules.join('\\n');
    try { localStorage.setItem('on-a11y', JSON.stringify(a)); } catch (err) { /* private mode */ }`,
    `    el.textContent = rules.join('\\n');
    if (a.still) {
      // one-way: drop the staged state so toggling Stop motion off cannot re-hide
      document.querySelectorAll('[data-rev], [data-rev-item]').forEach(node => {
        node.style.opacity = '';
        node.style.transform = '';
        node.style.transitionDelay = '';
        node.removeAttribute('data-hide');
      });
      if (this._io) { this._io.disconnect(); this._io = null; }
    }
    try { localStorage.setItem('on-a11y', JSON.stringify(a)); } catch (err) { /* private mode */ }`,
    1,
    'stop-motion unstage'
  );

  // ---- stop both Vimeo players preloading on every visit ----
  // The raw <x-dc> template is real markup in the document, so the HTML parser
  // reaches its two <iframe src="player.vimeo.com/…"> tags and starts fetching them
  // long before boot() removes the subtree. x-dc{display:none} hides them; it does
  // not stop an iframe loading. The result, measured: two Vimeo player documents
  // requested on every visit, on every device — including phones, where the export
  // deliberately renders only a poster, and including the click-to-play modal that
  // nobody has opened. loading="lazy" suppresses the fetch for markup that is not
  // near the viewport, which covers both template copies, while the real iframes
  // React renders are in view when they mount and so still load normally.
  out = replaceExactly(
    out,
    '<iframe src="https://player.vimeo.com/video/703398003?background=1',
    '<iframe loading="lazy" src="https://player.vimeo.com/video/703398003?background=1',
    1,
    'hero video lazy'
  );
  out = replaceExactly(
    out,
    '<iframe src="https://player.vimeo.com/video/703398003?autoplay=1',
    '<iframe loading="lazy" src="https://player.vimeo.com/video/703398003?autoplay=1',
    1,
    'modal video lazy'
  );

  // ---- hero video on phones ----
  // The export gates the Vimeo background iframe off below 760px. Enabled here, with
  // the one guard the platform actually offers: navigator.connection, read once so a
  // mid-session estimate change cannot swap the iframe in and out. Note this API is
  // absent on Safari/iOS, so iPhones are not covered — see the README.
  out = replaceExactly(
    out,
    `      isPhone: this._mq.matches,`,
    `      isPhone: this._mq.matches,
      cheapNet: (() => {
        const c = navigator.connection || {};
        return !c.saveData && !/^(slow-2g|2g)$/.test(c.effectiveType || '');
      })(),`,
    1,
    'connection probe'
  );
  // Starts false so the Vimeo iframe is never rendered — and never begins fetching —
  // before componentDidMount has actually measured the connection. Left true, the
  // first render requests the player on every device and the data guard only removes
  // it afterwards, which is too late to save the bytes.
  out = replaceExactly(
    out,
    `      isPhone: false, isDesktop: true, reduced: false,`,
    `      isPhone: false, isDesktop: true, reduced: false, cheapNet: false,`,
    1,
    'cheapNet initial state'
  );
  out = replaceExactly(
    out,
    `      showHeroVideo: !s.isPhone && !s.reduced,`,
    `      showHeroVideo: !s.reduced && s.cheapNet,`,
    1,
    'hero video gate'
  );

  return out;
}

/**
 * Widens the page on large desktop screens and centres the closing lead form.
 *
 * The export pins all 18 content wrappers to a flat `max-width: 1240px`. On a 1920px
 * monitor that leaves 340px of dead space either side — 35% of the screen — and 52%
 * at 2560px, while the hero photograph behind it runs edge to edge. The result reads
 * as a narrow column floating on a wide background.
 *
 * The replacement ramps instead of jumping: at 1378px and below `clamp` pins to the
 * old 1240px, so every laptop, tablet and phone layout is untouched and there is no
 * snap while resizing. Above that it tracks 90vw up to a 1760px ceiling — wide
 * enough to use the screen, capped so line lengths stay sane. Body copy is
 * unaffected either way: every paragraph and heading already carries its own `ch`
 * cap (60ch, 46ch, 24ch and so on), so only grids, images and the nav actually grow.
 *
 * The closing form is 760px inside a 1096px panel, sitting hard left with 291px of
 * empty panel to its right. Widening the page would have made that worse, so it is
 * centred in the same pass.
 */
function widenDesktopLayout(html, label) {
  const before = (html.match(/max-width: 1240px/g) || []).length;
  if (before !== 18) {
    throw new Error(`[build] ${label}: expected 18 content wrappers at 1240px, found ${before}.`);
  }
  let out = html.split('max-width: 1240px').join(`max-width: ${CONTENT_MAX}`);

  // The testimonial grid is the one wrapper that must not widen. Its tracks are
  // `auto-fit` over a 280px minimum, so a wider container fits five columns — and
  // the section holds 6 quotes, or 12 once "show more" is open. Five columns leaves
  // a single orphan on the last row in both cases, where three divides both evenly.
  // No `auto-fit` minimum can hold three columns at both 1096px and 1616px of usable
  // width, so the container keeps the width the design was drawn at and centres.
  out = replaceExactly(
    out,
    `max-width: ${CONTENT_MAX}; margin: clamp(40px, 5vw, 64px) auto 0; padding: 0 var(--edge);`,
    `max-width: 1240px; margin: clamp(40px, 5vw, 64px) auto 0; padding: 0 var(--edge);`,
    1,
    'testimonial grid width'
  );

  // The closing form: block-centre it in its panel. Text stays left-aligned.
  out = replaceExactly(
    out,
    `gap: 20px 24px; align-items: start; max-width: 760px;`,
    `gap: 20px 24px; align-items: start; max-width: 760px; margin-inline: auto;`,
    1,
    'closing form centring'
  );
  return { html: out, widened: before };
}

/**
 * Injects the chat widget: its stylesheet into <head>, its script before </body>.
 *
 * Both anchors are the ones the lead modal on / already uses, and both are asserted to
 * appear exactly once. The script carries the question list as JSON rather than duplicating it,
 * so scripts/chat-widget.mjs is the single place the conversation is defined.
 *
 * Nothing is injected into <x-dc>. The widget builds its own DOM and appends it to
 * <body> at runtime — see the module's header for why that is not optional.
 */
function addChatWidget(html, label) {
  const script = CHAT_JS.replace('__STEPS__', JSON.stringify(CHAT_STEPS));
  if (script.includes('__STEPS__')) {
    throw new Error(`[build] ${label}: the chat script still has an unfilled step list.`);
  }
  let out = replaceExactly(html, '</head>', CHAT_CSS + '</head>', 1, `${label}: chat stylesheet`);
  out = replaceExactly(out, '</body>', script + '</body>', 1, `${label}: chat script`);
  return out;
}

/**
 * Moves the accessibility launcher to the bottom-left and rounds it.
 *
 * It was bottom-right, which is where the chat widget's button now goes. Two rewrites:
 * the container flips `right` to `left` and its `align-items` from `flex-end` to
 * `flex-start`, so the panel that grows above the button anchors to the left edge
 * instead of hanging off the right one; and the button takes `border-radius: 50%`.
 *
 * The radius has to be inline. The design system squares every control in one line —
 * `.card, .btn, .input, .tag, .seg, .dialog { border-radius: 0 }` — and an inline style
 * is the only thing that beats it without an `!important`. The page is otherwise
 * entirely square by design, so rounding is a deliberate break, and a legible one: the
 * two floating launchers are a layer over the page, not part of its blueprint grammar.
 * The panel stays square. It is a panel, not a control.
 *
 * The launcher lives in the read-only export, which is why this is a build pass at all.
 */
function moveAccessibilityLauncher(html, label) {
  let out = replaceExactly(
    html,
    '<div style="position: fixed; right: 16px; bottom: 96px; z-index: 90; display: flex; flex-direction: column-reverse; align-items: flex-end; gap: 12px;">',
    '<div style="position: fixed; left: 16px; bottom: 96px; z-index: 90; display: flex; flex-direction: column-reverse; align-items: flex-start; gap: 12px;">',
    1,
    `${label}: a11y launcher corner`
  );
  out = replaceExactly(
    out,
    'aria-label="Accessibility options" title="Accessibility options" class="btn btn-primary blueprint" style="width: 54px; height: 54px; padding: 0;">',
    'aria-label="Accessibility options" title="Accessibility options" class="btn btn-primary blueprint" style="width: 54px; height: 54px; padding: 0; border-radius: 50%;">',
    1,
    `${label}: a11y launcher shape`
  );
  return out;
}

/**
 * Adds the developer credit as a bottom row of the footer.
 *
 * The export's footer is a four-column grid — brand, Van Nuys, Los Angeles, Contact —
 * that simply stops; there is no copyright line, no legal row, nothing below it. So
 * this is a new row, and it needs the hairline to read as one rather than as a fifth
 * orphan column.
 *
 * Nothing here is a new design decision. `grid-column: 1 / -1` spans the grid the
 * footer already has, so the row inherits its width clamp and `--edge` padding instead
 * of duplicating them; the 13px/24px type, the hairline and the 70% muted tier are
 * copied from the smallest print already on the page; and the link carries no colour of
 * its own, inheriting `a { color: var(--color-accent-700) }` — the same #7A5216 as the
 * footer's other link, which measures 6.5:1 on #FAF8F5.
 *
 * `data-tap="footer"` reuses the rule the other footer link already relies on
 * (`display: inline-block`): against a 24px line box it makes the link's own box 24px
 * tall, which is what keeps "nothing under 24x24" true. `aria-label` repeats the
 * visible text before adding the destination, so voice control still matches what is
 * on screen (WCAG 2.5.3) while a screen reader is told where the link goes.
 *
 * The 56px of bottom padding reserves the band the two floating launchers live in. Both
 * are fixed 54px buttons at `bottom: 96px`, so between 96px and 150px off the bottom of
 * the viewport the page has a button over each corner — and this sentence, being the last
 * line of the document, lands exactly there when someone scrolls to the end. It was first
 * measured running under the launcher on the right (17px and 19px of overlap at 320px and
 * 360px) and, once the launcher moved left for the chat, under it on the left instead.
 *
 * Clearing the band vertically fixes both at once and needs no breakpoint: 56px here plus
 * the footer's own bottom padding plus the sticky bar's 76px spacer puts the last line
 * above 150px on every page and every width. Reserving a column on one side instead would
 * only ever solve one corner, and reserving both would leave 154px of measure at 320px.
 *
 * Runs after the counting passes, so new markup can never perturb their assertions.
 */
function addFooterCredit(html, label) {
  const CREDIT =
    '      <p style="grid-column: 1 / -1; margin: 0; padding-top: 20px; padding-bottom: 56px; ' +
    'border-top: 1px solid var(--color-divider); font-size: 13px; line-height: 24px; ' +
    'color: color-mix(in srgb, var(--color-text) 70%, transparent);">Site developed by ' +
    '<a href="https://www.instagram.com/sabatier_group_ai_marketing/" target="_blank" ' +
    'rel="noopener" data-tap="footer" aria-label="Sabatier Group LLC on Instagram">' +
    'Sabatier Group LLC</a> &middot; AI Digital Marketing Solutions</p>\n';
  // </footer> occurs exactly once, so this anchor is unique by construction — and
  // replaceExactly proves it on every build rather than trusting that.
  return replaceExactly(html, '    </div>\n  </footer>', CREDIT + '    </div>\n  </footer>', 1, `${label}: footer credit`);
}

/**
 * Guards the export's grid minimums against very narrow viewports.
 *
 * The layout is built from `repeat(auto-fit, minmax(<N>px, 1fr))` tracks. A bare
 * pixel minimum is a floor the track cannot go below, so on a 320px phone — where
 * the content box is 280px after the 20px `--edge` padding either side — every
 * track wider than that (300, 320, 330) pushed the document 30px wider than the
 * viewport and the whole page scrolled sideways.
 *
 * `minmax(min(100%, <N>px), 1fr)` is the standard fix, and the export already uses
 * it in one place, so this just applies its own pattern consistently. It is a no-op
 * wherever the container is at least <N> wide, which means every tablet and desktop
 * layout is byte-for-byte unchanged; it only engages on the widths that were broken.
 */
function guardGridMinimums(html, label) {
  const BARE = /minmax\((\d+)px, 1fr\)/g;
  const found = [...html.matchAll(BARE)].length;
  const out = html.replace(BARE, 'minmax(min(100%, $1px), 1fr)');
  if (/minmax\(\d+px, 1fr\)/.test(out)) {
    throw new Error(`[build] ${label}: a bare grid minimum survived guarding.`);
  }
  return { html: out, guarded: found };
}

/** Rewrites the design-system stylesheet for publication: drops the corner
 *  decoration's own rules so no `.corner` selector survives, lifts out the Google
 *  Fonts @import (the built page declares it as a <link> in <head> instead), and
 *  darkens the primary button by one step of its own ramp. `.blueprint`'s border
 *  rule is deliberately left in place.
 *
 *  The button: `#FAF8F5` on `--color-accent` `#B07A1C` measures 3.51:1 against
 *  AA's 4.5:1, on all 11 amber buttons — every "Schedule a Tour", the sticky bar
 *  and the skip link. No new colour was needed. `--color-accent-600` `#96661A` is
 *  4.70:1 and is already the button's own hover value, so rest/hover/active shift
 *  to 600/700/800 and stay inside the palette the design system ships. Nothing
 *  else amber changes: the survey markers, the stars, the rail and the -400
 *  eyebrows on the dark bands all still read `--color-accent`.
 *
 *  These rules live here rather than in the helmet block because the design-system
 *  stylesheet is a <link> in <head> and the helmet <style> lands elsewhere in the
 *  cascade — same specificity, so source order would decide, which is not a thing
 *  to leave to chance for the page's primary call to action. */
function rewriteDesignSystemCss(css) {
  css = replaceExactly(
    css,
    `@import url('${FONT_CSS}');\n`,
    '',
    1,
    'font @import'
  );
  const RULES = `.blueprint > .corner {
  position: absolute; width: 11px; height: 11px;
  color: color-mix(in srgb, var(--color-text) 55%, transparent);
}
.blueprint > .corner::before, .blueprint > .corner::after {
  content: ""; position: absolute; background: currentColor;
}
.blueprint > .corner::before { left: 5px; top: 0; width: 1px; height: 100%; }
.blueprint > .corner::after  { top: 5px; left: 0; width: 100%; height: 1px; }
.blueprint > .corner.tl { top: -6px; left: -6px; }
.blueprint > .corner.tr { top: -6px; right: -6px; }
.blueprint > .corner.bl { bottom: -6px; left: -6px; }
.blueprint > .corner.br { bottom: -6px; right: -6px; }
`;
  let out = replaceExactly(css, RULES, '', 1, 'corner style rules');

  // The primary button, one step darker. See the note above the function.
  out = replaceExactly(
    out,
    `.btn-primary { background: var(--color-accent); color: var(--color-bg); }
.btn-primary:hover { background: var(--color-accent-600); }
.btn-primary:active { background: var(--color-accent-700); }`,
    `.btn-primary { background: var(--color-accent-600); color: var(--color-bg); }
.btn-primary:hover { background: var(--color-accent-700); }
.btn-primary:active { background: var(--color-accent-800); }`,
    1,
    'primary button ramp'
  );
  out = replaceExactly(
    out,
    '.btn-primary { border-color: var(--color-accent); }',
    '.btn-primary { border-color: var(--color-accent-600); }',
    1,
    'primary button border'
  );
  // Two comments elsewhere in the file describe the marks; leaving them would keep
  // `.corner` greppable in the shipped CSS for a feature that no longer exists.
  out = replaceExactly(
    out,
    `/* The overlay image treatments (halftone, duotone) clip their overlay
   (overflow:hidden); a blueprint wrapper draws its registration marks
   outside the box, so when both classes share a wrapper the frame must
   win. */
`,
    '',
    1,
    'corner overflow comment'
  );
  out = replaceExactly(
    out,
    `/* — blueprint frame: components are wireframe objects (see .blueprint
     and .corner above) — square, transparent, hairline-bordered — */`,
    `/* — blueprint frame: components are wireframe objects (see .blueprint
     above) — square, transparent, hairline-bordered — */`,
    1,
    'corner reference comment'
  );
  return out;
}

/** Replace `find` in `text` exactly `expected` times, or throw. Guards against a
 *  future re-export silently changing the markup out from under a rewrite. */
function replaceExactly(text, find, replacement, expected, label) {
  const count = text.split(find).length - 1;
  if (count !== expected) {
    throw new Error(
      `[build] ${label}: expected ${expected} occurrence(s) of ${JSON.stringify(
        find.slice(0, 80)
      )}, found ${count}. The design export likely changed — update scripts/build.mjs.`
    );
  }
  return text.split(find).join(replacement);
}

/**
 * Rewrites the design export's entry file into a deployable index.html.
 *
 * The load-bearing change is hoisting the design-system stylesheet into the real
 * <head>. In the export that <link> lives inside <x-dc><helmet>; support.js's
 * boot() removes the whole <x-dc> subtree and React re-inserts the link, at which
 * point the browser fetches it and populates link.sheet but never adds it to
 * document.styleSheets — so none of its rules apply. Every .btn, .blueprint,
 * .field and .input renders unstyled and --font-heading/--font-body are undefined,
 * dropping all headings to Times New Roman. A copy in the real <head> is parsed
 * normally and applies. The helmet copy is left in place so the file still round-
 * trips through Claude Design; it resolves to the same URL and is served from cache.
 */
/** Two facilities become one, in USC / Central Los Angeles.
 *
 *  In the shared pipeline rather than in variants/shortened.mjs, and that is the whole
 *  point: /lp renders the export verbatim, so a fix in the variant would leave that page
 *  still advertising an address the business has moved out of. Both pages go through
 *  here.
 *
 *  No street address is shown. The business gave a neighbourhood and nothing else, so the
 *  card names the area and stops — an <address> element with a street line invented for it
 *  would be worse than none. Same reasoning for the amenity line: "Two loading docks" was
 *  a claim about a specific building, and nothing is known about this one, so only what
 *  the page already asserts site-wide survives. */
function singleLocation(html, label) {
  // The second card, whole: map wrapper, heading, address, amenities, button, dead tel.
  const CARD2_START = '      <div>\n        <div class="blueprint" style="margin-bottom: 22px;">';
  const i = html.indexOf('<h3', html.indexOf('Tour Van Nuys'));
  if (i === -1) throw new Error(`[build] ${label}: locations — the second card is not where it was.`);
  const cardOpen = html.lastIndexOf('<div>', i);
  const cardEnd = html.indexOf('</div>\n    </div>', i);
  if (cardOpen === -1 || cardEnd === -1) {
    throw new Error(`[build] ${label}: locations — could not bound the second card.`);
  }
  html = html.slice(0, cardOpen) + html.slice(cardEnd + '</div>\n    '.length);

  // What is left is the first card, rewritten for the new place.
  html = replaceExactly(html, 'map.html?loc=vannuys', 'map.html?loc=usc', 1, `${label}: map src`);
  html = replaceExactly(
    html,
    'title="Street map of \u014cN Kitchens Van Nuys, 15136 Stagg St"',
    'title="Map of the \u014cN Kitchens kitchen in Central Los Angeles, near USC"',
    1,
    `${label}: map title`
  );
  html = replaceExactly(html, '>Van Nuys</h3>', '>USC / Central Los Angeles</h3>', 1, `${label}: card heading`);
  html = replaceExactly(
    html,
    '<address style="font-style: normal; font-size: 17px; line-height: 27px; margin: 0 0 6px;">15136 Stagg St<br />Van Nuys, CA 91405</address>\n        ',
    '',
    1,
    `${label}: card address`
  );
  html = replaceExactly(html, 'Tour Van Nuys', 'Book a tour', 1, `${label}: card button`);
  // "Two loading docks" is a claim about the building they have left. Trimmed here, in the
  // shared pipeline, and not in the variant — the variant only runs for /, and this line
  // is rendered verbatim from the export on /lp, where it would otherwise have survived.
  html = replaceExactly(
    html,
    'Open 24/7/365 · Free gated parking · Two loading docks',
    'Open 24/7/365 · Free gated parking',
    1,
    `${label}: card amenities`
  );

  // The footer carried a column per location. One place, one column.
  html = replaceExactly(
    html,
    '>Van Nuys</span>\n        <address style="font-style: normal; font-size: 15px; line-height: 24px; margin: 0;">15136 Stagg St<br />Van Nuys, CA 91405</address>',
    '>Where</span>\n        <address style="font-style: normal; font-size: 15px; line-height: 24px; margin: 0;">USC / Central Los Angeles</address>',
    1,
    `${label}: footer column`
  );
  const f2 = '      <div>\n        <span style="display: block; font-family: var(--font-heading); font-weight: 600; font-size: 13px; letter-spacing: 0.12em; text-transform: uppercase; color: color-mix(in srgb, var(--color-text) 60%, transparent); margin-bottom: 10px;">Los Angeles</span>\n        <address style="font-style: normal; font-size: 15px; line-height: 24px; margin: 0;">1870 W Washington Blvd<br />Los Angeles, CA 90007</address>\n      </div>\n';
  html = replaceExactly(html, f2, '', 1, `${label}: second footer column`);

  return html;
}


/**
 * Rewrites the hero's eyebrow and three-line headline for one page.
 *
 * Three landing pages clone / for a different search intent — ghost kitchens, catering
 * health permits, FDA registration — and the ONLY thing that differs between them and the
 * page they were cloned from is this block and the two SEO tags. Everything below the hero
 * is byte-identical by construction, because it comes out of the same pipeline.
 *
 * Runs early, right after singleLocation() and before addScrollMotion(), so the anchors
 * below are matched against near-pristine export markup. That is safe in both directions:
 * the hero strings occur exactly once each and nowhere else in the repo, so nothing else
 * anchors on them; and every later pass keys on structure rather than on this copy, so
 * swapping the words cannot shift a single count.
 *
 * The third line keeps its accent colour. It is the one piece of the headline that is not
 * just text — the export paints line three in --color-accent-400, and a cloned page that
 * lost it would read as a different design rather than the same one.
 *
 * @param hero  { eyebrow, lines: [a, b, c] }, or null to leave the export's own hero alone
 */
function heroOverride(html, hero, label) {
  if (!hero) return html;
  const { eyebrow, lines } = hero;
  if (!eyebrow || !Array.isArray(lines) || lines.length !== 3) {
    throw new Error(
      `[build] ${label}: hero needs an eyebrow and exactly three headline lines — the ` +
        `export's h1 is three block spans and the third one carries the accent colour.`
    );
  }

  // The eyebrow span is replaced whole rather than by its text, because its line-height
  // has to move with the copy. The export sets line-height: 12px against font-size: 13px,
  // which is fine for the one line it was written for and overlaps the moment it wraps —
  // and every one of these eyebrows names the location, so all of them wrap on a phone.
  // Widened here and not in the shared pipeline on purpose: raising it site-wide would
  // push / 's own headline down six pixels on desktop, and / does not move.
  const EYEBROW_STYLE =
    'display: block; font-size: 13px; letter-spacing: 0.14em; text-transform: uppercase; ' +
    'font-weight: 600; color: var(--color-accent-400); margin-bottom: 12px;';
  html = replaceExactly(
    html,
    `<span style="display: block; font-size: 13px; line-height: 12px; letter-spacing: 0.14em; text-transform: uppercase; font-weight: 600; color: var(--color-accent-400); margin-bottom: 12px;">Commercial kitchen rental \u00b7 Los Angeles</span>`,
    `<span style="${EYEBROW_STYLE} line-height: 18px;">${eyebrow}</span>`,
    1,
    `${label}: hero eyebrow`
  );

  const H1 = [
    ['<span style="display: block;">A certified kitchen.</span>', '<span style="display: block;">'],
    ['<span style="display: block;">No construction.</span>', '<span style="display: block;">'],
    [
      '<span style="display: block; color: var(--color-accent-400);">No waiting.</span>',
      '<span style="display: block; color: var(--color-accent-400);">',
    ],
  ];
  H1.forEach(([anchor, open], i) => {
    html = replaceExactly(html, anchor, `${open}${lines[i]}</span>`, 1, `${label}: hero line ${i + 1}`);
  });

  return html;
}

/**
 * Builds a landing page from the design export.
 *
 * Called twice: once for `/`, the shortened/redesigned page, and once for `/lp`, the
 * original kept at a secondary URL. Both come from the same export through the same
 * transforms, so a fix to the shared pipeline reaches both without being written twice —
 * which is why /lp is a place `/` diverges from rather than a second copy to keep in
 * sync.
 *
 * @param outFile      filename under dist/
 * @param label        what assertion failures call this page
 * @param robots       value for a <meta name="robots">, or '' for none
 * @param title        <title> text; defaults to the shared PAGE_TITLE
 * @param description  meta description; defaults to the shared PAGE_DESCRIPTION
 * @param slug         the name this page sends with every lead; see leadSenderScript()
 * @param hero         optional per-page hero copy; see heroOverride()
 * @param variant      optional { transform(html, { replaceExactly, v2 }) }, applied LAST —
 *                     see variants/shortened.mjs for why it runs after everything else.
 * @param v2           opt-in flag for the conversion-update rollout, passed straight
 *                     through to the variant transform. Defaults false, so a page whose
 *                     PAGES entry doesn't set it builds exactly as it does today.
 * @param tour         the Request a Tour version of the page, passed straight through
 *                     to the variant transform; false everywhere but /.
 */
async function buildLandingPage({
  outFile,
  label,
  robots = '',
  title = PAGE_TITLE,
  description = PAGE_DESCRIPTION,
  slug = '',
  hero = null,
  variant = null,
  v2 = false,
  tour = false,
}) {
  if (!slug) {
    throw new Error(
      `[build] ${label}: no slug. Every page names itself on the leads it sends, so the ` +
        `PAGES entry needs one — see the registry at the top of this file.`
    );
  }
  let html = await readFile(join(SRC, ENTRY), 'utf8');

  const dsHref = html.match(
    /<link rel="stylesheet" href="(_ds\/[^"]+\/styles\.css)">/
  );
  if (!dsHref) {
    throw new Error('[build] could not find the design-system stylesheet link in ' + ENTRY);
  }

  html = replaceExactly(html, '<html>', '<html lang="en">', 1, 'html lang');

  // Everything the document needs before support.js runs, in the real <head>.
  //
  // React is pre-loaded so loadReactUmd() sees window.React/window.ReactDOM already
  // set and short-circuits its unpkg.com fetch entirely.
  //
  // All three scripts are deferred. Loaded synchronously they blocked the parser on
  // ~210 KB before it reached <body>, which delayed discovery of the hero image and
  // every other asset. Deferred scripts still execute in order, still run before
  // DOMContentLoaded, and support.js boots either way — it checks document.readyState
  // and calls __dcBoot() directly when parsing has already finished.
  //
  // Deferring means support.js's own hideRawTemplate() no longer runs during head
  // parsing, so the raw <x-dc> template would flash before being hidden. The inline
  // style below closes that window from the first byte of <body>.
  //
  // The font stylesheet is linked here rather than left as the @import on line 2 of
  // the design-system CSS. An @import cannot start until its parent sheet has been
  // fetched and parsed, so the fonts sat behind a three-hop chain
  // (html -> styles.css -> css2 -> woff2); as a <link> it starts in parallel with
  // styles.css, and the preconnects warm both font origins ahead of it.
  // A duplicate page carries noindex so the two do not compete for the same
  // ranking. Deliberately NOT paired with a Disallow in robots.txt: blocking the
  // crawl would stop Google ever reading the noindex, which is the opposite of the
  // intent. Also not paired with a canonical — Google treats noindex plus canonical
  // as contradictory signals.
  // Google Tag Manager is deliberately absent here. It is added to every page in dist/
  // by tagEveryPage(), which runs last — see that function for why one sweep beats
  // four hand-placed copies. It lands above this block, right after the viewport meta.
  const head = [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}">`,
    ...(robots ? [`<meta name="robots" content="${robots}">`] : []),
    `<link rel="icon" href="favicon.svg" type="image/svg+xml">`,
    `<style>x-dc{display:none!important}</style>`,
    `<link rel="preconnect" href="https://fonts.googleapis.com">`,
    `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>`,
    `<link rel="stylesheet" href="${FONT_CSS}">`,
    `<!-- Hoisted out of <helmet> so the browser actually applies it. See buildIndex(). -->`,
    `<link rel="stylesheet" href="${dsHref[1]}">`,
    `<link rel="preload" as="image" href="assets/kitchen-hero.webp" fetchpriority="high">`,
    leadSenderScript(LEAD_WEBHOOK_URL, slug),
    `<script defer src="${REACT}"></script>`,
    `<script defer src="${REACT_DOM}"></script>`,
  ].join('\n');

  html = replaceExactly(
    html,
    '<script src="./support.js"></script>',
    head + '\n<script defer src="./support.js"></script>',
    1,
    'head injection'
  );

  // A completed lead form sends the visitor to /thank-you instead of swapping in the
  // export's inline success state. Name and phone travel in sessionStorage, not the
  // query string, so a phone number never lands in browser history, in the Referer
  // header of an outbound link, or in analytics that log page paths. The artificial
  // 1.5s "Sending…" state is kept so the submit still reads as an action rather than
  // an abrupt jump, and the simulateError prop still forces the error state.
  html = replaceExactly(
    html,
    `    setTimeout(() => {
      this.patchForm(id, () => ({ status: this.props.simulateError ? 'error' : 'success' }));
    }, 1500);`,
    `    setTimeout(() => {
      if (this.props.simulateError) {
        this.patchForm(id, () => ({ status: 'error' }));
        return;
      }
      var lead = {
        name: cur.f.fullName.trim(),
        phone: cur.f.phone.trim(),
        email: cur.f.email.trim(),
        business: (cur.f.business || '').trim(),
        form: id === 'mid' ? 'mid-page' : 'end-of-page'
      };
      try {
        sessionStorage.setItem('on-lead', JSON.stringify({ name: lead.name, phone: lead.phone }));
      } catch (err) { /* private mode — the thank-you page falls back to generic copy */ }
      window.__onSendLead(lead);
      window.location.assign('${THANK_YOU_PATH}');
    }, 1500);`,
    1,
    'lead form redirect'
  );

  html = singleLocation(html, label);
  html = heroOverride(html, hero, label);
  html = addScrollMotion(html, label);
  html = improveReadability(html, label);
  html = addMobileNav(html, label);
  html = rewriteRuntime(html, label);

  const stripped = stripCornerMarkup(html, label);
  const guarded = guardGridMinimums(stripped.html, label);
  const widened = widenDesktopLayout(guarded.html, label);

  // The page-specific hook runs on the finished HTML, so an override reads as "the
  // live page, then my change" and cannot trip the count assertions the shared
  // passes make against the pristine export.
  let out = addFooterCredit(widened.html, label);
  out = moveAccessibilityLauncher(out, label);
  out = addChatWidget(out, label);
  let overridden = false;
  if (variant) {
    const before = out;
    out = variant.transform(out, { replaceExactly, v2, hero, tour });
    if (typeof out !== 'string') {
      throw new Error(`[build] ${label}: the variant transform did not return HTML.`);
    }
    overridden = out !== before;
  }

  await writeFile(join(OUT, outFile), out);
  console.log(
    `  ${outFile.padEnd(15)} <- ${ENTRY} (+ head fixes, stylesheet hoisted, /thank-you redirect, ` +
      `${stripped.removed} corner marks removed, ${guarded.guarded} grid minimums guarded, ` +
      `${widened.widened} wrappers widened, scroll motion + dark benefits band, contrast floor + mobile type scale, mobile nav + persistent sticky CTA, footer credit, round a11y launcher, chat widget` +
      (robots ? `, ${robots}` : '') + (overridden ? ', page overrides' : '') + ')'
  );
  return { html: out, overridden };
}

/**
 * The noindex meta is not optional — a duplicate page competing with the original in
 * search is the one way this feature can quietly cost something — so it is asserted
 * on every build.
 *
 * This used to also assert /lp2 was byte-equal to / while its override was a no-op —
 * useful while variants/lp2.mjs was expected to start as a pass-through. Now / and /lp
 * carry the noindex meta and the variant on two DIFFERENT pages by design, always, so
 * there is no "while un-overridden" state left to guard: shortenedVariant.transform
 * never is a no-op, and the two build calls can only ever diverge via the robots/variant
 * values passed at their call sites in main() — both visible side by side there.
 */
function assertNoindexed(html, label) {
  const ROBOTS = '<meta name="robots" content="noindex, nofollow">\n';
  if (!html.includes(ROBOTS)) {
    throw new Error(`[build] ${label}: the noindex meta is missing.`);
  }
}

/**
 * Builds the post-submission thank-you page at /thank-you.
 *
 * Emitted as a flat thank-you.html so Amplify serves it at /thank-you directly —
 * see THANK_YOU_FILE. Reviews are lifted out of the design
 * export at build time rather than copied by hand, so the page can never drift from
 * the landing page it mirrors — including the six review screenshots and all twelve
 * testimonials, the latter of which are half-hidden behind "show more" on the
 * landing page but shown in full here.
 */
/** Pages that must NOT carry GTM. Matched on the path relative to dist/, not the
 *  basename, so a future dist/campaign/map.html is not silently excluded by a name it
 *  happens to share. Both entries are a decision, not an oversight:
 *
 *  - lp2.html is a redirect stub whose <head> runs location.replace('/') synchronously.
 *    A tag above that line starts a fetch the navigation tears down; one below it never
 *    runs; and the <noscript> path would fire only for JS-off visitors, recording a
 *    pageview of a URL nobody actually viewed. The destination records the visit.
 *  - map.html is iframed, never visited — twice per /lp session, both loading="lazy".
 *    Tagging it would add two unpredictable pageviews per session and wreck both bounce
 *    rate and pages-per-session. If map interaction is ever worth measuring, postMessage
 *    to the parent's dataLayer rather than put a second container in the frame. */
/** The four v2 pages show both kitchens in #locations: two street addresses, two Google
 *  Maps links, two call buttons. Proven per page so a re-export or an edit that drops a
 *  card fails the build instead of quietly shipping one kitchen. */
function assertTwoKitchens(page, html) {
  const i = html.indexOf('<section id="locations"');
  const j = html.indexOf('</section>', i);
  if (i === -1 || j === -1) throw new Error(`[build] ${page}: no #locations section.`);
  const sec = html.slice(i, j);
  const n = (re) => (sec.match(re) || []).length;
  const checks = [
    ['addresses', n(/<address/g), 2],
    ['Google Maps links', n(/href="https:\/\/www\.google\.com\/maps\//g), 2],
    ['call buttons', n(/href="tel:\+18444351633"/g), 2],
  ];
  for (const [what, got, want] of checks) {
    if (got !== want) throw new Error(`[build] ${page}: #locations has ${got} ${what}, expected ${want}.`);
  }
  if (!sec.includes('15136 Stagg St') || !sec.includes('1870 W Washington Blvd')) {
    throw new Error(`[build] ${page}: #locations is missing one of the two street addresses.`);
  }
}

/** /van-nuys is the page the Van Nuys ads land on, and the brief for it is specific about
 *  its head and its claims, so those are proven on every build rather than trusted. */
function assertVanNuys(html) {
  const fail = (msg) => {
    throw new Error(`[build] van-nuys.html: ${msg}`);
  };
  const h1 = (html.match(/<h1[\s>]/g) || []).length;
  if (h1 !== 1) fail(`expected exactly one <h1>, found ${h1}.`);
  const canon = html.match(/<link rel="canonical" href="([^"]+)">/g) || [];
  if (canon.length !== 1 || !canon[0].includes('"https://onkitchensla.com/van-nuys"')) {
    fail(`expected one canonical to https://onkitchensla.com/van-nuys, found ${canon.join(' ') || 'none'}.`);
  }
  const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  let data = null;
  try { data = ld && JSON.parse(ld[1]); } catch (err) { /* reported below */ }
  if (!data || data['@type'] !== 'LocalBusiness' || !data.address || data.address.postalCode !== '91405') {
    fail('the LocalBusiness JSON-LD is missing or does not parse.');
  }
  const text = readerFacing(html);
  if (text.includes('Central Los Angeles')) fail('reader-facing copy still says "Central Los Angeles".');
  const usc = (text.match(/USC/g) || []).length;
  if (usc !== 1) fail(`USC should appear once (the "Also in Los Angeles" line), found ${usc}.`);
}

const UNTAGGED = new Set(['lp2.html', 'map.html']);

/** Pages that get gtmHeadDeferred() instead of gtmHead() — see that function for
 *  what changes and why. Its own PageSpeed Insights run flagged GTM's ~469KB and
 *  its long main-thread tasks as the page's #2 problem after Vimeo, competing with
 *  first paint on a page this rollout is otherwise explicitly performance-tuning;
 *  every other page keeps the eager, synchronous-injection snippet exactly as
 *  before — this is a page-output decision, same shape as UNTAGGED above, not a
 *  change to how GTM behaves generally.
 *
 *  Extended to the other three v2 pages alongside the rest of this rollout: the
 *  same LCP stand-in (variants/shortened.mjs) now paints first on all four, so
 *  the same TBT mechanism this comment describes -- FCP moving earlier without
 *  moving support.js's own boot cost -- applies to all four the same way. /lp
 *  and /lp2 don't carry the stand-in and stay on the eager path. */
const DEFER_GTM = new Set([
  'index.html',
  'home-backup.html',
  'ghost-kitchen.html',
  'catering-health-permit.html',
  'fda-food-facility-registration.html',
  // /van-nuys is the home page's design and runtime, so it carries the same main-thread
  // cost that this deferral exists for; left off this list it loaded GTM eagerly.
  'van-nuys.html',
]);

/** Top-level directories under dist/ the sweep does not descend into. All three are
 *  verbatim copies — two from the read-only design export, one from vendor/ — so any
 *  HTML inside them would be design-tool debris or library documentation, not a page
 *  anyone visits. vendor/ must additionally stay byte-identical to the CDN copies,
 *  since the provenance claim in the README rests on the SRI hashes still matching. */
const UNSWEPT = new Set(['assets', '_ds', 'vendor']);

/** Every .html under dist/, depth-first, as paths relative to dist/.
 *
 *  Hand-rolled rather than readdir(dir, { recursive: true }): that option needs Node
 *  >= 18.17, and this repo pins no Node version — there is no package.json, and
 *  amplify.yml only says `node scripts/build.mjs`, so the build runs on whatever the
 *  Amplify image happens to ship. withFileTypes has worked since Node 10. */
async function htmlPages(dir = OUT, prefix = '') {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (prefix === '' && UNSWEPT.has(entry.name)) continue;
      found.push(...(await htmlPages(join(dir, entry.name), rel)));
    } else if (entry.name.endsWith('.html')) {
      found.push(rel);
    }
  }
  return found;
}

/** Inserts `addition` immediately after the first of `anchors` that occurs in `html`
 *  exactly once, and throws naming the page if none does — the same contract as
 *  replaceExactly, which every other rewrite in this file already relies on. */
function insertAfter(html, anchors, addition, page, what) {
  for (const anchor of anchors) {
    const count = html.split(anchor).length - 1;
    if (count === 1) return html.replace(anchor, anchor + '\n' + addition);
    if (count > 1) {
      throw new Error(
        `[build] ${page}: ${what} — found ${count} occurrences of ${JSON.stringify(anchor)}, ` +
          `so there is no single unambiguous place to put it.`
      );
    }
  }
  throw new Error(
    `[build] ${page}: ${what} — none of ${anchors.map((a) => JSON.stringify(a)).join(', ')} ` +
      `occurs exactly once. A page needs one of these anchors, or an entry in UNTAGGED.`
  );
}

/** Sentences rewritten to get the spaced long dash out of the reader-facing copy.
 *
 *  It is a tell. Whatever else it signals, it now reads to a lot of people as text a
 *  machine wrote, which is the last thing a landing page for a real kitchen should look
 *  like. Two thirds of these are the original design copy rather than anything added
 *  here, so this is not tidying up after the build — it is a copy pass over the site.
 *
 *  Each one is a judgement call, which is why this is a table of whole sentences and not
 *  a regex. Swapping every dash for a comma produces splices ("dock, everything a
 *  production kitchen runs on"); the right answer is a colon where the second half
 *  explains the first, a comma where it is a plain coordination, and a full stop where
 *  they are two independent clauses that were only ever glued together.
 *
 *  Page titles are deliberately left alone — brand-dash-descriptor is the standard shape
 *  for a browser tab and a search result, and reads as neither AI nor error. The on-page
 *  eyebrow gets a middot instead, which is already this page's own convention for the
 *  same job ("01 · Why operators call us"). */
const COPY_DASHES = [
  // -- colon: the second half is a list or a gloss of the first --
  ['dish pit, dock &mdash; everything', 'dish pit, dock: everything'],
  ['Health Department approval &mdash; handled.', 'Health Department approval: handled.'],
  ['A short look inside &mdash; the line', 'A short look inside: the line'],
  ['A short look inside — the line', 'A short look inside: the line'],
  ['certified unit — cooking, sanitation', 'certified unit: cooking, sanitation'],
  ['required setup step — onboarding, permitting', 'required setup step: onboarding, permitting'],

  // -- comma: a plain coordination that never needed the emphasis --
  ['are the ceiling &mdash; and the accounts', 'are the ceiling, and the accounts'],
  ['your range and your fridge — and the accounts', 'your range and your fridge, and the accounts'],
  ['the business actually is — not where', 'the business actually is, not where'],
  ['Thanks — we have your details.', 'Thanks, we have your details.'],
  ['Thanks — we', 'Thanks, we'],

  // -- full stop: two independent clauses, joined for no reason --
  ['Los Angeles — already built, already equipped.', 'Los Angeles. Already built, already equipped.'],
  ['the space and the location — both are covered', 'the space and the location. Both are covered'],
  // "Which makes sense" alone is a fragment, so the split needs the extra word.
  ['Both are available — which makes sense', 'Both are available. Which one makes sense'],
  ['what setup looks like — sizes, terms and pricing included.',
   'what setup looks like. Sizes, terms and pricing included.'],

  // -- the on-page eyebrow, to the page's own separator --
  ['ŌN Kitchens — The Easy Upgrade', 'ŌN Kitchens · The Easy Upgrade'],
];

/** Every remaining sentence that names where the business is.
 *
 *  The structural half of the move — two cards to one, two maps to one — happens in
 *  singleLocation() before the page is transformed. This is the prose that survives it,
 *  scattered across the hero, the sticky bar, the benefits sheet, three form
 *  confirmations and an FAQ answer. It is applied in the same final sweep as the dash
 *  rewrites, for the same reason: after every producer has run there is no replaceExactly
 *  anchor left anywhere for it to disturb, and one pass reaches /, /lp and /thank-you.
 *
 *  Entries are not asserted per page. / and /lp legitimately carry different copy — the
 *  FAQ answer exists only on /lp, the variant rewrites the form intro only on / — so most
 *  of these apply to one page and not the other. The guard below is what makes it
 *  complete. */
const LOCATION_COPY = [
  ['Two facilities in Los Angeles', 'One kitchen, in Central Los Angeles'],
  ['space in Van Nuys and Los Angeles.', 'space in Central Los Angeles.'],
  ['Private kitchens in Van Nuys &amp; Los Angeles', 'Private kitchens in Central Los Angeles'],
  ['Private kitchens in Van Nuys & Los Angeles', 'Private kitchens in Central Los Angeles'],
  // The sheet header is a narrow cell. "USC · Central Los Angeles" is three characters
  // longer than the two-location string it replaces, and measured at 320px with the
  // webfonts blocked that was 16px of horizontal overflow on the whole document. USC is
  // already named in the location card, the footer and the FAQ, so this one carries the
  // area alone.
  ['Van Nuys &middot; Los Angeles', 'Central Los Angeles'],
  ['Van Nuys · Los Angeles', 'Central Los Angeles'],
  ['set a time at Van Nuys or Washington Blvd.', 'set a time at our Central Los Angeles kitchen.'],
  ['call to set a time at Van Nuys or Washington Blvd', 'call to set a time at our Central Los Angeles kitchen'],
  // /lp only: the variant cuts this question from /.
  ['Two facilities: Van Nuys at 15136 Stagg St, and Los Angeles at 1870 W Washington Blvd. Both are on the map above.',
   'One kitchen, in Central Los Angeles, near USC. It is on the map above.'],
  // "your preferred location" was a real choice when there were two. With one it reads
  // as though the reader is being asked something nobody asked them.
  ['be in touch to set a time at your preferred location.', 'be in touch to set a time.'],
];

/** Nothing on any page may still advertise where the business used to be.
 *
 *  A table of rewrites is only as complete as whoever wrote it. This is the part that
 *  does not depend on that: if a re-export, a new section or a copy edit reintroduces an
 *  old address, the build fails with the sentence quoted rather than quietly putting a
 *  closed facility back on the page. */
// Only identifiers of the places themselves. "Two loading docks" and "Food delivery
// pickup area" were briefly on this list and should not have been: they also describe
// facility features in #kitchens, which are general claims about the kitchens and have
// nothing to do with which building they are in. The old card's copy of that line is
// handled by an exact rewrite in singleLocation(), which throws on its own if the export
// ever changes underneath it.
const STALE_LOCATIONS = ['Van Nuys', 'Washington Blvd', 'Stagg St', '91405', '90007',
  'Two facilities', 'loc=vannuys', 'loc=la'];

/** Pages that are ABOUT one of the places STALE_LOCATIONS bans everywhere else, and the
 *  identifiers each may print. /van-nuys is the Van Nuys kitchen's own page, and its last
 *  line points to the USC kitchen on Washington Blvd; every other page keeps the ban. */
const TWO_KITCHENS = ['Van Nuys', 'Stagg St', '91405', 'Washington Blvd', '90007'];
const LOCATION_PAGES = {
  'van-nuys.html': ['Van Nuys', 'Stagg St', '91405', 'Washington Blvd'],
  // The four v2 pages list both kitchens in #locations (developer brief of 9 Dec 2026,
  // task 1); assertTwoKitchens() proves both cards are there.
  'index.html': TWO_KITCHENS,
  'home-backup.html': TWO_KITCHENS,
  'ghost-kitchen.html': TWO_KITCHENS,
  'catering-health-permit.html': TWO_KITCHENS,
  'fda-food-facility-registration.html': TWO_KITCHENS,
};

/** Everything a reader or a screen reader actually receives: markup minus the machinery,
 *  minus <title>, which is allowlisted. Attribute values stay in scope on purpose — alt
 *  and aria-label are read aloud. */
function readerFacing(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<title>[\s\S]*?<\/title>/g, '');
}

/**
 * The chat's copy, checked at its source, because the sweep below structurally cannot
 * see it.
 *
 * removeCopyDashes() proves no em dash survives in reader-facing text — but it asks
 * readerFacing(), which strips <script> blocks first. That is right for every other
 * page: what is inside a script tag there is machinery, not prose. The chat widget is
 * the one exception. Its entire transcript is string literals injected as JavaScript,
 * so it reads as machinery to the guard and as English to the visitor, and three em
 * dashes sat in the opening question, the last question and the confirmation for months
 * while every other line of copy on the site was swept clean. The reader saw them; the
 * assertion could not.
 *
 * Checking the source file directly is what closes that. Comments are exempt — they are
 * for whoever maintains this — and scripts/chat-widget.mjs contains no developer-facing
 * strings at all (no throw, no console), so everything left after the comments come out
 * is text somebody reads on the page.
 */
async function assertChatCopy() {
  const src = await readFile(join(ROOT, 'scripts', 'chat-widget.mjs'), 'utf8');
  const prose = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s\/\/.*$/gm, '');
  // Both spellings: the file writes its typographic marks as \u escapes, which is
  // exactly why a search for the literal character missed two of the original three.
  const found = prose.match(/[^\n]{0,60}(?:\\u2014|—|&mdash;)[^\n]{0,60}/g);
  if (found) {
    throw new Error(
      `[build] scripts/chat-widget.mjs: ${found.length} em dash(es) in chat copy. The ` +
        `chat is injected as JavaScript, so the dist/ sweep cannot see it — rewrite here, ` +
        `the way COPY_DASHES rewrites the rest (a colon, a comma, or a full stop). Found:` +
        found.map((f) => `\n[build]   …${f.trim()}…`).join('')
    );
  }
}

/** Applies COPY_DASHES across dist/, then proves none is left.
 *
 *  A final sweep rather than fixes at the point each sentence is written, for one
 *  concrete reason: most of these live in the read-only export and are quoted verbatim as
 *  replaceExactly anchors by the variant's TRIMS and DEDUPE passes. Rewriting them any
 *  earlier breaks those anchors and the build with them. By here every pass has run and
 *  there is nothing left to disturb.
 *
 *  Occurrences are not asserted per sentence: / and /lp legitimately carry different copy,
 *  so most of these apply to one page and not the other. The assertion that matters is the
 *  one at the end, and it is absolute — a re-export that brings in new dash-joined copy
 *  fails the build rather than quietly shipping it. */
async function removeCopyDashes() {
  let changed = 0;
  for (const page of await htmlPages()) {
    const file = join(OUT, page);
    let html = await readFile(file, 'utf8');
    const before = html;
    for (const [find, replacement] of COPY_DASHES.concat(LOCATION_COPY)) {
      if (html.includes(find)) {
        html = html.split(find).join(replacement);
        changed++;
      }
    }

    const allowed = LOCATION_PAGES[page] || [];
    const stale = STALE_LOCATIONS.filter((w) => !allowed.includes(w) && readerFacing(html).includes(w));
    if (stale.length) {
      throw new Error(
        `[build] ${page} still names a location the business has left: ${stale.join(', ')}. ` +
          `Add the sentence to LOCATION_COPY, or remove the markup in singleLocation().`
      );
    }

    const left = readerFacing(html).match(/[^<>"]{0,60}(?:—|&mdash;)[^<>"]{0,60}/g);
    if (left) {
      throw new Error(
        `[build] ${page}: ${left.length} long dash(es) left in reader-facing copy. Add the ` +
          `sentence to COPY_DASHES with a rewrite that reads as English — a blind swap to a ` +
          `comma makes a splice. Found:\n    ` + left.map((s) => s.replace(/\s+/g, ' ').trim()).join('\n    ')
      );
    }
    if (html !== before) await writeFile(file, html);
  }
  console.log(`  copy pass          <- ${changed} sentence rewrite(s); no long dash left in reader-facing copy`);
}

/** No `TODO_` or `CONFIRM` marker may reach dist/ (CONFIRM is how the developer brief
 *  for /van-nuys marks facts the business has yet to supply). A placeholder written into a replaceExactly()
 *  replacement ships as whatever it literally says: "TODO_ADDRESS" as visible text and
 *  href="TODO_MAPS_URL" as a relative link to a 404 were both live in production, and
 *  nothing in the build looked at either. Checked over the raw HTML, not readerFacing(),
 *  because the bad ones were an attribute value and a visible string and a script could
 *  just as easily carry one. */
async function assertNoPlaceholders() {
  for (const page of await htmlPages()) {
    const html = await readFile(join(OUT, page), 'utf8');
    const found = html.match(/[^\n]{0,60}(?:TODO_[A-Z0-9_]*|CONFIRM)[^\n]{0,40}/g);
    if (found) {
      throw new Error(
        `[build] ${page}: ${found.length} unfilled TODO_/CONFIRM placeholder(s) would ship. ` +
          `Fill them in, or remove the markup that carries them. Found:` +
          found.map((f) => `\n[build]   …${f.trim()}…`).join('')
      );
    }
  }
  console.log('  placeholders       <- no TODO_ or CONFIRM marker in any page');
}

/** Puts Google Tag Manager on every page in dist/, then proves it.
 *
 *  This runs once, last, over the finished output rather than being threaded through
 *  each producer — and that is the whole point. There are four ways an HTML file
 *  reaches dist/ (two landing pages from PAGES, the thank-you template, the map, and a
 *  verbatim copy of site/ that recurses into subdirectories), and tagging them one at a
 *  time meant every new page was a chance to forget. Sweeping the output instead means
 *  a page added any of those ways — or a way that does not exist yet — is tagged with
 *  nobody remembering to do anything, and the assertions below make shipping an
 *  untagged page impossible rather than merely unlikely.
 *
 *  Running last also keeps GTM out of the transform pipeline entirely, so none of the
 *  counting passes in buildLandingPage() ever sees markup it was not written against.
 *
 *  The head half goes after the viewport meta, falling back to the charset meta and
 *  then to <head> itself — never above charset, which the HTML spec wants inside the
 *  first 1024 bytes. */
async function tagEveryPage() {
  const pages = await htmlPages();
  const skipped = [];

  for (const page of pages) {
    const file = join(OUT, page);
    let html = await readFile(file, 'utf8');
    const mentions = /GTM-|googletagmanager/.test(html);

    if (UNTAGGED.has(page)) {
      if (mentions) {
        throw new Error(
          `[build] ${page} carries GTM markup, but it is on the UNTAGGED list — see the ` +
            `comment there for why this page must not be tagged.`
        );
      }
      skipped.push(page);
      continue;
    }

    if (mentions) {
      throw new Error(
        `[build] ${page} already carries GTM markup before the tagging sweep runs. ` +
          `Remove it: tagEveryPage() is the only place GTM is added, so a second copy ` +
          `would ship two containers and double every pageview.`
      );
    }

    html = insertAfter(
      html,
      [
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        '<meta charset="utf-8">',
        '<head>',
      ],
      // The preconnect is only worth its place this early for the eager path: it
      // warms a connection gtm.js is about to use within the same task. Deferred
      // pages don't request gtm.js for 5.5s (or an interaction) at the earliest,
      // by which time a speculative connection opened at navigation start has
      // typically already gone idle and closed -- so it competes for a share of
      // the browser's early connection budget (a real cost on a slow/throttled
      // connection specifically, where that budget is smallest) for a warm-up
      // that's very unlikely to still be warm when it's actually used. Skipped
      // for exactly the pages where that trade stops paying for itself.
      (DEFER_GTM.has(page) ? '' : '<link rel="preconnect" href="https://www.googletagmanager.com">\n') +
        (DEFER_GTM.has(page) ? gtmHeadDeferred() : gtmHead()),
      page,
      'gtm container script'
    );
    html = insertAfter(html, ['<body>'], gtmNoscript(), page, 'gtm noscript');

    // Proven, not trusted: exactly one container script and one ns.html iframe, both
    // carrying this build's container id and no other.
    const ids = [...new Set([...html.matchAll(/GTM-[A-Z0-9]+/g)].map((m) => m[0]))];
    const scripts = html.split('<!-- Google Tag Manager -->').length - 1;
    const frames = html.split('googletagmanager.com/ns.html').length - 1;
    if (ids.length !== 1 || ids[0] !== GTM_ID || scripts !== 1 || frames !== 1) {
      throw new Error(
        `[build] ${page}: expected exactly one ${GTM_ID} container script and one noscript ` +
          `iframe, got ${scripts} script(s), ${frames} iframe(s), id(s) ${ids.join(', ') || 'none'}`
      );
    }

    await writeFile(file, html);
  }

  console.log(
    `  google tag manager <- ${GTM_ID} on ${pages.length - skipped.length} page(s); ` +
      `${skipped.length} deliberately untagged (${skipped.join(', ') || 'none'})`
  );
}

/** Long-cached file groups: every reference to one of these, on every page, gets a
 *  content-hash query string appended (assets/foo.webp -> assets/foo.webp?v=xxxx),
 *  and customHttp.yml then caches these patterns for a year — see the comment on
 *  that pattern list for why the two changes only work together. vendor/ already
 *  carries its version in the path (react-18.3.1.production.min.js) and needs
 *  none of this. Fonts are not included: nothing under them is self-hosted, they
 *  load from fonts.gstatic.com, whose own cache headers are not this repo's to set. */
const FINGERPRINTED_DIRS = ['assets', '_ds'];
const FINGERPRINTED_FILES = ['support.js'];

/** Recursively lists every file under `dir`, as paths relative to OUT using forward
 *  slashes — the same separator the HTML always uses, regardless of the OS running
 *  the build. */
async function listFilesRelative(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...(await listFilesRelative(full)));
    } else {
      found.push(relative(OUT, full).split(sep).join('/'));
    }
  }
  return found;
}

/** Appends a content-hash query string to every reference to a long-cached file, on
 *  every page in dist/ — plain src/href attributes and each individual URL inside a
 *  srcset list alike, since both need the same busting. Run once, last, over the
 *  fully finished dist/: the hash has to match what actually ships, so this has to
 *  run after every other rewrite (the copy pass, tagEveryPage()) has already landed.
 *
 *  Deliberately sitewide rather than v2-gated: cache headers are a hosting-level
 *  setting in customHttp.yml, matched by URL pattern, with no per-page mechanism to
 *  gate on the way HTML/CSS/JS can be — so unlike everything else in this rollout,
 *  there is no way to raise cache lifetimes for /ghost-kitchen alone. Explicit,
 *  scoped exception, not a precedent for touching shared output more broadly. */
async function fingerprintAssets() {
  const targets = [];
  for (const dir of FINGERPRINTED_DIRS) {
    if (existsSync(join(OUT, dir))) targets.push(...(await listFilesRelative(join(OUT, dir))));
  }
  for (const file of FINGERPRINTED_FILES) {
    if (existsSync(join(OUT, file))) targets.push(file);
  }

  const hashes = new Map();
  for (const relPath of targets) {
    const buf = await readFile(join(OUT, relPath));
    hashes.set(relPath, createHash('sha256').update(buf).digest('hex').slice(0, 10));
  }

  // Longest path first, so a shorter name can never accidentally match inside a
  // longer one that happens to start the same way (assets/could-be-you.webp is not
  // a prefix of assets/could-be-you-480.webp, but nothing here should depend on
  // that kind of coincidence holding for every current and future filename).
  const paths = [...hashes.keys()].sort((a, b) => b.length - a.length);

  const pages = await htmlPages();
  for (const page of pages) {
    const file = join(OUT, page);
    let html = await readFile(file, 'utf8');
    const before = html;
    for (const relPath of paths) {
      const hash = hashes.get(relPath);
      // Matches a bare reference — in a quoted src/href, or as one entry in a
      // comma-separated srcset — never a reference that already carries ?v= (an
      // idempotency guard, though this function only ever runs once per build) and
      // never a longer filename that merely starts with this one.
      const re = new RegExp(
        relPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?!\\?v=)(?=["\\s,])',
        'g'
      );
      html = html.replace(re, `${relPath}?v=${hash}`);
    }
    if (html !== before) await writeFile(file, html);
  }

  // Proven, not trusted: every occurrence of every fingerprinted path, across every
  // page, now carries ?v=<its own hash> — none left bare, none doubled.
  const allHtml = (await Promise.all(pages.map((p) => readFile(join(OUT, p), 'utf8')))).join('\n');
  for (const relPath of paths) {
    const hash = hashes.get(relPath);
    const escaped = relPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const bare = (allHtml.match(new RegExp(escaped + '(?!\\?v=)(?=["\\s,])', 'g')) || []).length;
    const versioned = (allHtml.match(new RegExp(escaped + '\\?v=' + hash + '(?=["\\s,])', 'g')) || []).length;
    if (bare !== 0) {
      throw new Error(`[build] fingerprintAssets: ${relPath} still has ${bare} unversioned reference(s).`);
    }
    if (versioned === 0 && targets.includes(relPath)) {
      // Not an error — plenty of generated files (every extra srcset width, the
      // partner logos, review photos) are only reachable from ghost-kitchen or not
      // referenced by <img>/<source> at all yet, and that's fine; this only checks
      // that whichever references DO exist are all correctly versioned, above.
      continue;
    }
  }

  console.log(`  cache busting  <- ?v=<hash> on ${hashes.size} fingerprinted file(s) across ${pages.length} page(s)`);
}

/** Origins ghost-kitchen.html actually loads from, beyond 'self' — each one traced
 *  to a real reference in the built page rather than copied from a generic list:
 *  googletagmanager.com is the deferred GTM bootstrap's own script fetch (see
 *  variants/shortened.mjs's Vimeo/GTM sections) and its <noscript> iframe;
 *  connect.facebook.net and the two facebook.com hosts cover the Facebook Pixel,
 *  which this repo's own code never loads directly (confirmed: no fbevents.js
 *  reference anywhere in this codebase) but which a tag inside the GTM container
 *  very likely does, per the PageSpeed brief that flagged it running; google-
 *  analytics.com the same way, for a GA4 tag GTM may fire; player.vimeo.com and
 *  vimeocdn.com are the click-to-load facade's iframes and their thumbnails;
 *  fonts.googleapis.com/gstatic.com are the page's Google Fonts stylesheet and
 *  woff2 files. LEAD_WEBHOOK_URL's own origin is added separately, below, straight
 *  from the real build-time value rather than a hardcoded guess. */
const CSP_THIRD_PARTY = {
  script: ['https://www.googletagmanager.com', 'https://connect.facebook.net'],
  style: ['https://fonts.googleapis.com'],
  font: ['https://fonts.gstatic.com'],
  img: [
    'https://www.googletagmanager.com',
    'https://www.facebook.com',
    'https://*.vimeocdn.com',
  ],
  connect: [
    'https://www.googletagmanager.com',
    'https://www.google-analytics.com',
    'https://www.facebook.com',
  ],
  frame: ['https://player.vimeo.com', 'https://www.googletagmanager.com'],
};

/** Hashes every inline <script> actually shipped on dist/ghost-kitchen.html (after
 *  every other build step, so the hash always matches what a browser receives) and
 *  builds the full policy string around them. Run once, last — see the call site.
 *
 *  script-src carries 'unsafe-eval', confirmed necessary by testing this exact
 *  policy under real enforcement (a Playwright run with the header actually
 *  applied, not just read back) rather than trusting the static analysis that
 *  produced everything else here: support.js's own runtime — support.js:842,
 *  evalDcLogic() — compiles the page's entire <script data-dc-script> body (the
 *  whole `class Component extends DCLogic { ... }`, holding every piece of this
 *  rollout's own logic along with the rest of the export's) via `new Function(...)`
 *  every time the DC runtime boots or re-renders, not once at parse time. Without
 *  it, support.js's own catch block still runs — "the template renders with props
 *  only" — but every custom behavior on the page silently stops working with no
 *  thrown error a visitor would ever see. That's a materially different, much
 *  narrower relaxation than 'unsafe-inline': an attacker who found an injection
 *  point could still not run a new <script> tag of their own (no matching hash),
 *  only strings already reaching this specific eval — and it is not this
 *  rollout's to remove, since it comes from support.js, which is PASS_THROUGH,
 *  never patched, for the reasons given elsewhere in this file.
 *
 *  The hashes exist anyway, rather than leaning on 'unsafe-eval' alone to cover
 *  everything: they still name every inline <script> exactly, so a future
 *  injection landing in a literal new <script> tag remains blocked even though
 *  eval'd strings are not.
 *
 *  script-src hashes rather than 'unsafe-inline' for the tags themselves: every
 *  inline script on this page is authored in this repo (variants/shortened.mjs or
 *  the raw export), so each one can be named exactly instead of trusting the whole
 *  category. style-src
 *  keeps 'unsafe-inline' — this page sets inline style="" on most elements, and
 *  React itself writes more of it at runtime, which no build-time hash could ever
 *  cover — matching the sitewide draft policy in customHttp.yml's own comment. */
async function computeCspFor(outFile) {
  const html = await readFile(join(OUT, outFile), 'utf8');
  const matches = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
  // [^>]* inside an opening tag stops at the first literal '>', including one
  // buried in an attribute value (data-props carries an escaped JSON blob today,
  // with none, but nothing guarantees that forever) — which would silently split
  // one <script> tag into a bogus pair and hash the wrong bytes for both. Counting
  // real opening tags the regex can't misparse (a bare substring count) and
  // comparing against how many the regex actually matched turns that failure mode
  // loud instead of silent.
  const trueScriptTagCount = (html.match(/<script[\s>]/g) || []).length;
  if (matches.length !== trueScriptTagCount) {
    throw new Error(
      `[build] computeCspFor(${outFile}): found ${trueScriptTagCount} <script> tags but only matched ` +
        `${matches.length} — a '>' inside some attribute value is confusing the parser. Fix the regex.`
    );
  }
  const inlineScripts = matches
    .filter((m) => !/\bsrc=/.test(m[0].slice(0, m[0].indexOf('>') + 1)))
    .map((m) => m[1]);
  if (inlineScripts.length === 0) {
    throw new Error(`[build] computeCspFor(${outFile}): found 0 inline <script> blocks — the page or the regex has changed.`);
  }
  const hashes = inlineScripts.map(
    (body) => `'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`
  );

  const connect = [...CSP_THIRD_PARTY.connect];
  if (LEAD_WEBHOOK_URL) {
    try {
      connect.push(new URL(LEAD_WEBHOOK_URL).origin);
    } catch {
      throw new Error(`[build] computeCspFor(${outFile}): LEAD_WEBHOOK_URL is set but is not a valid URL.`);
    }
  }

  const directives = [
    `default-src 'self'`,
    `script-src 'self' 'unsafe-eval' ${hashes.join(' ')} ${CSP_THIRD_PARTY.script.join(' ')}`,
    `style-src 'self' 'unsafe-inline' ${CSP_THIRD_PARTY.style.join(' ')}`,
    `font-src 'self' ${CSP_THIRD_PARTY.font.join(' ')}`,
    `img-src 'self' data: ${CSP_THIRD_PARTY.img.join(' ')}`,
    `connect-src 'self' ${connect.join(' ')}`,
    `frame-src 'self' ${CSP_THIRD_PARTY.frame.join(' ')}`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `frame-ancestors 'self'`,
  ];
  return directives.join('; ') + ';';
}

/** Writes the freshly computed CSP into the two GENERATED CSP marker slots for
 *  one page (a clean-URL pattern and its .html twin — see the per-page blocks
 *  in customHttp.yml for why both exist) in the repo-root customHttp.yml
 *  (Amplify reads that file directly from the repo, never from dist/ — see its
 *  own header comment — so this has to edit it in place rather than emit it
 *  alongside the build output). Proven, not trusted: fails loudly if the
 *  markers for this slug are gone (a hand-edit that removed them) or if the
 *  count is anything but exactly 2, the same contract replaceExactly already
 *  holds every other rewrite in this codebase to.
 *
 *  Markers are labelled by slug (# BEGIN GENERATED CSP: <slug>) rather than
 *  bare, now that more than one page has a generated block — a bare marker
 *  would happily match a different page's block and overwrite it with the
 *  wrong policy with no error at all. */
async function writeCspToCustomHttpYml(slug, csp) {
  const file = join(ROOT, 'customHttp.yml');
  const yaml = await readFile(file, 'utf8');
  // Anchored on the BEGIN/END marker comments, not a placeholder string -- a
  // placeholder only ever matches on the very first build, since it's gone the
  // moment this function replaces it. The markers, unlike the value between them,
  // are never rewritten, so every build afterward can find the same two spots
  // again. The value is re-quoted from scratch each time rather than assumed to
  // still be exactly one quoted string, so a hand-edit that broke the quoting
  // fails the count check below instead of silently matching the wrong span.
  const escapedSlug = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `(# BEGIN GENERATED CSP: ${escapedSlug}\\n(?:[ \\t]*\\r?\\n)?[ \\t]*- key: 'Content-Security-Policy-Report-Only'\\n[ \\t]*value: )"[^"]*"(\\n[ \\t]*# END GENERATED CSP: ${escapedSlug})`,
    'g'
  );
  const count = (yaml.match(re) || []).length;
  if (count !== 2) {
    throw new Error(
      `[build] writeCspToCustomHttpYml(${slug}): expected 2 GENERATED CSP block(s) in customHttp.yml, found ${count}. ` +
        `A hand-edit likely moved or removed the BEGIN/END markers or the key/value shape between them.`
    );
  }
  const escaped = csp.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const updated = yaml.replace(re, (_m, before, after) => `${before}"${escaped}"${after}`);
  await writeFile(file, updated);
  console.log(`  content-security-policy  <- Report-Only, ${slug}, generated fresh (customHttp.yml)`);
}

async function buildThankYou() {
  const src = await readFile(join(SRC, ENTRY), 'utf8');

  // The template reads back the ?leaddebug=1 trail the landing pages leave behind, which
  // only works while both spell the key the same way. A table of two strings in two files
  // is exactly the kind of thing that rots silently, so it is checked rather than trusted.
  const tpl = await readFile(join(ROOT, 'templates', THANK_YOU_FILE), 'utf8');
  if (!tpl.includes(`sessionStorage.getItem('${TRACE_KEY}')`)) {
    throw new Error(
      `[build] thank-you: the template does not read sessionStorage['${TRACE_KEY}']. ` +
        `It is where the ?leaddebug=1 trail is read back after the redirect — see ` +
        `TRACE_KEY in this file and window.__leadTrace in templates/${THANK_YOU_FILE}.`
    );
  }
  const star = (n) =>
    `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="var(--color-accent)" stroke="none" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>`;

  const quotes = [];
  const quoteRe =
    /<blockquote[^>]*>&ldquo;(.*?)&rdquo;<\/blockquote>[\s\S]*?<figcaption[^>]*>\s*<span[^>]*>([^<]+)<\/span>\s*<span[^>]*>([^<]+)<\/span>/g;
  for (let m; (m = quoteRe.exec(src)); ) {
    quotes.push({ quote: m[1], name: m[2].trim(), date: m[3].trim() });
  }
  if (quotes.length !== 12) {
    throw new Error(`[build] thank-you: expected 12 testimonials in the export, found ${quotes.length}`);
  }

  // The marquee lists every screenshot twice — once described, then again with
  // alt="" for the seamless loop. Drop the empty-alt copies before deduping, or the
  // Map keeps the second (undescribed) one.
  const shots = [
    ...new Map(
      [...src.matchAll(/<img src="(assets\/reviews\/[^"]+)"[^>]*alt="([^"]*)"/g)]
        .filter((m) => m[2])
        .map((m) => [m[1], m[2]])
    ),
  ];
  if (shots.length !== 6) {
    throw new Error(`[build] thank-you: expected 6 review screenshots in the export, found ${shots.length}`);
  }

  // No GTM placeholders here: tagEveryPage() tags this page along with every other one
  // in dist/, so the container id lives in exactly one place in the repo.
  const html = (await readFile(join(ROOT, 'templates', 'thank-you.html'), 'utf8'))
    .replace('{{STARS_LG}}', star(26).repeat(5))
    .replace(
      '{{REVIEW_SHOTS}}',
      shots
        .map(
          ([s, alt]) =>
            `\n        <figure class="blueprint">` +
            `<img src="/${s}" alt="${alt}" loading="lazy"></figure>`
        )
        .join('') + '\n      '
    )
    .replace(
      '{{REVIEW_QUOTES}}',
      quotes
        .map(
          (q) =>
            `\n        <figure class="blueprint">` +
            `<div role="img" aria-label="Rated 5 out of 5" class="stars">${star(14).repeat(5)}</div>` +
            `<blockquote>&ldquo;${q.quote}&rdquo;</blockquote>` +
            `<figcaption><b>${q.name}</b><span>${q.date}</span></figcaption></figure>`
        )
        .join('') + '\n      '
    )
    .replace(
      '{{VENUE_PHOTOS}}',
      VENUE_PHOTOS.map(
        ([file, alt]) =>
          `\n        <figure class="blueprint">` +
          `<img src="/assets/${file}" alt="${alt}" loading="lazy"></figure>`
      ).join('') + '\n      '
    );

  if (html.includes('{{')) throw new Error('[build] thank-you: a template placeholder was left unfilled');

  await writeFile(join(OUT, THANK_YOU_FILE), html);
  console.log(
    `  ${THANK_YOU_FILE.padEnd(15)} <- templates/thank-you.html (${shots.length} review shots, ${quotes.length} testimonials, ${VENUE_PHOTOS.length} photos) — served at ${THANK_YOU_PATH}`
  );
}

/** Points map.html's Leaflet tags at the vendored copy. Paths are relative to the
 *  publish root, and map.html sits there too, so they need no prefix. */
async function buildMap() {
  let html = await readFile(join(SRC, 'map.html'), 'utf8');

  html = replaceExactly(
    html,
    '<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H" crossorigin="anonymous">',
    `<link rel="stylesheet" href="${LEAFLET_CSS}">`,
    1,
    'leaflet css'
  );
  html = replaceExactly(
    html,
    '<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH" crossorigin="anonymous"></script>',
    `<script src="${LEAFLET_JS}"></script>`,
    1,
    'leaflet js'
  );

  // One location, pinned as an area rather than a door.
  //
  // The business gave a neighbourhood and no street address, so there is nothing for the
  // geocoder to sharpen. Nominatim is dropped along with the second entry: given a
  // neighbourhood query it would "refine" the pin to whatever single point OSM happens to
  // return for it, which is a worse answer than a deliberate one. A fixed centre and a
  // wider zoom say "this area" honestly. It also removes the site's only call to OSM's
  // geocoding service, which the README flags as a commercial-use risk.
  html = replaceExactly(
    html,
    `  const LOCS = {
    vannuys: { q: '15136 Stagg St, Van Nuys, CA 91405', fb: [34.2065, -118.4685], label: 'Van Nuys' },
    la:      { q: '1870 W Washington Blvd, Los Angeles, CA 90007', fb: [34.0300, -118.2930], label: 'Los Angeles' }
  };
  const key = new URLSearchParams(location.search).get('loc') || 'vannuys';
  const loc = LOCS[key] || LOCS.vannuys;`,
    `  const LOCS = {
    usc: { q: '\u014cN Kitchens \u2014 USC / Central Los Angeles', fb: [34.0224, -118.2851], label: 'USC / Central Los Angeles' }
  };
  const key = new URLSearchParams(location.search).get('loc') || 'usc';
  const loc = LOCS[key] || LOCS.usc;`,
    1,
    'map: single location'
  );
  html = replaceExactly(html, 'center: loc.fb, zoom: 15,', 'center: loc.fb, zoom: 13,', 1, 'map: area zoom');
  html = replaceExactly(
    html,
    `  // Refine the pinned point against real OSM geocoding when the network allows;
  // the hard-coded fallback above keeps the map correct in the neighborhood either way.
  fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(loc.q))
    .then(r => r.ok ? r.json() : Promise.reject())
    .then(j => {
      if (!j || !j.length) return;
      const p = [parseFloat(j[0].lat), parseFloat(j[0].lon)];
      if (!isFinite(p[0]) || !isFinite(p[1])) return;
      marker.setLatLng(p);
      map.setView(p, 16);
    })
    .catch(() => {});

`,
    '',
    1,
    'map: drop the geocoder'
  );

  await writeFile(join(OUT, 'map.html'), html);
  console.log('  map.html        <- map.html (Leaflet vendored, single area pin, no geocoder)');
}

async function main() {
  // First, before anything is written: refuse to build a site that cannot deliver a lead.
  WEBHOOK_FINGERPRINT = checkWebhook(LEAD_WEBHOOK_URL);

  if (!existsSync(SRC)) throw new Error('[build] design export not found at ' + SRC);

  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  for (const entry of PASS_THROUGH) {
    if (entry === 'map.html') continue; // rewritten below
    await cp(join(SRC, entry), join(OUT, entry), { recursive: true });
    console.log(`  ${entry.padEnd(15)} <- copied verbatim`);
  }

  // _ds/ ships only what the page loads. The rest of the directory is Claude Design's
  // own tooling metadata — the system's readme, its component manifest and an oxlint
  // config — which has no business on a public origin and still documents the corner
  // decoration. The stylesheet is then rewritten in place to drop the corner rules.
  for (const dir of await readdir(join(OUT, '_ds'))) {
    for (const file of await readdir(join(OUT, '_ds', dir))) {
      if (file !== 'styles.css' && file !== '_ds_bundle.js') {
        await rm(join(OUT, '_ds', dir, file), { recursive: true, force: true });
        console.log(`  _ds/${file.padEnd(11)} <- dropped (design-tool metadata)`);
      }
    }
    const css = join(OUT, '_ds', dir, 'styles.css');
    await writeFile(css, rewriteDesignSystemCss(await readFile(css, 'utf8')));
    console.log('  _ds styles.css  <- corner rules stripped');
  }

  await cp(join(ROOT, 'vendor'), join(OUT, 'vendor'), { recursive: true });
  console.log('  vendor/         <- pinned react, react-dom, leaflet');

  for (const entry of await readdir(join(ROOT, 'site'))) {
    await cp(join(ROOT, 'site', entry), join(OUT, entry), { recursive: true });
    console.log(`  ${entry.padEnd(15)} <- site/`);
  }

  for (const page of PAGES) {
    // Variants are imported on demand so a new page costs one PAGES entry and nothing
    // else. A name with no matching module fails here, before anything is written.
    const variant = page.variant ? await import(`../variants/${page.variant}.mjs`) : null;
    const built = await buildLandingPage({ label: page.outFile, ...page, variant });
    if (/noindex/.test(page.robots || '')) assertNoindexed(built.html, page.outFile);
  }
  await buildMap();
  await buildThankYou();

  // Last, over the finished output: the copy pass, then GTM on every page in dist/.
  await assertChatCopy();
  await removeCopyDashes();
  await assertNoPlaceholders();
  // After the copy pass, so a LOCATION_COPY rewrite that put "Central Los Angeles" back
  // on the Van Nuys page is caught too.
  for (const page of Object.keys(LOCATION_PAGES).filter((p) => p !== 'van-nuys.html')) {
    assertTwoKitchens(page, await readFile(join(OUT, page), 'utf8'));
  }
  if (PAGES.some((p) => p.outFile === 'van-nuys.html')) {
    assertVanNuys(await readFile(join(OUT, 'van-nuys.html'), 'utf8'));
  }
  await tagEveryPage();
  await fingerprintAssets();
  // Every v2 page gets its own generated CSP block: the lead-submission
  // ("spam gate") inline script embeds `var PAGE = "<slug>";` literally, so
  // that script's own hash differs per page (confirmed directly -- it's the
  // only one of the 7 inline scripts that does; the stand-in's script, the
  // GTM bootstrap, and everything else are byte-identical across all four).
  // The @font-face rules are CSS, not script, and don't factor into script-src
  // hashing at all.
  for (const page of PAGES.filter((p) => p.v2)) {
    await writeCspToCustomHttpYml(page.slug, await computeCspFor(page.outFile));
  }

  // Loud when unset, because the failure is silent everywhere else: the forms validate,
  // the visitor reaches /thank-you, and GTM reports a conversion — for a lead that was
  // dropped on the floor. Not a hard failure, though: local builds and the very first
  // Amplify build both legitimately run before the variable exists.
  if (LEAD_WEBHOOK_URL) {
    // Host plus the last four characters of the path. Catch-hook URLs carry their secret
    // in the path and build logs are not a private place — but an origin alone cannot
    // tell a correct hook from a typo'd one, and a typo'd hook loses every lead just as
    // completely as a missing variable. Four characters distinguishes them.
    console.log(`\n[build] lead webhook: ${WEBHOOK_FINGERPRINT}  <- check this matches your Zap`);
  } else {
    console.log(
      `\n[build] ⚠  LEAD_WEBHOOK_URL is not set — EVERY LEAD THIS BUILD TAKES IS DISCARDED.\n` +
        `[build]    The forms still validate and still reach /thank-you, and Google Tag\n` +
        `[build]    Manager still reports a conversion, so nothing looks wrong from outside.\n` +
        `[build]    Fix: Amplify console -> App settings -> Environment variables ->\n` +
        `[build]    LEAD_WEBHOOK_URL = your endpoint, then redeploy (the value is baked in\n` +
        `[build]    at build time, so saving it alone changes nothing until a build runs).`
    );
  }
  console.log(`[build] dist/ ready — publish this directory (amplify.yml baseDirectory).`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
