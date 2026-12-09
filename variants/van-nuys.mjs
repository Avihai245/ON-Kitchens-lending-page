/**
 * /van-nuys: the landing page every Van Nuys ad points to.
 *
 * It is the home page (variants/shortened.mjs, v2) with the Van Nuys copy put in, so
 * this file runs that variant first and then changes only what is specific to Van Nuys:
 * the head (canonical, LocalBusiness JSON-LD), one <h1> instead of three, the hero facts,
 * the kitchens, "who cooks here", hourly/monthly and permits, the location card, the FAQ
 * and the footer address. Everything else (header, forms, popup, chat, reviews, video,
 * tracking, the webhook) is the home page's own markup. shortened.mjs is not edited for
 * this page at all, which is what keeps /, /ghost-kitchen, /catering-health-permit and
 * /fda-food-facility-registration byte-identical.
 *
 * Copy comes from the developer brief of 9 Dec 2026. Reader-facing text here must not
 * use long dashes (removeCopyDashes() fails the build) and must not repeat any sentence
 * LOCATION_COPY rewrites (scripts/build.mjs), or that later sweep would turn Van Nuys
 * back into Central Los Angeles.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transform as shortenedTransform } from './shortened.mjs';

/** The facts the business still has to confirm. Every field that is null is left off the
 *  page: the row, the badge or the FAQ answer that needs it is not rendered, so nothing
 *  unconfirmed is ever claimed and no placeholder can ship (assertNoPlaceholders() in
 *  scripts/build.mjs also fails the build on a TODO_ or CONFIRM string). Fill a value in
 *  and rebuild; nothing else needs to change. */
const VAN_NUYS = {
  // e.g. 'Open 24/7/365' or 'Mon-Sat, 6am-10pm'
  hours: null,
  // e.g. 'Free gated parking'
  parking: null,
  // true only once 24/7 access is confirmed for Van Nuys; shows the "24/7 Access" badges
  has247: false,
  // hourly price in dollars, e.g. 35
  hourlyPrice: null,
  // monthly minimum in hours, e.g. 10
  monthlyMinimumHours: null,
  // e.g. 'Book hours online after onboarding, a week ahead.'
  booking: null,
  // e.g. '200 to 600 sq ft'
  sizes: null,
  // [{ group: 'Cooking & Ventilation', items: ['Commercial exhaust hood', ...] }, ...]
  equipment: null,
  // schema.org openingHours, e.g. 'Mo-Su 00:00-23:59'
  openingHoursSchema: null,
  // Photographs of the Van Nuys kitchen: [file under assets/, alt text]. Until real ones
  // arrive these are the site's existing kitchen photographs, with alt text that
  // describes what is in them and makes no claim about where they were taken.
  photos: [
    ['walk-in.webp', 'Walk-in cooler stocked with produce crates, dairy and pans on wire shelving', 960, 738],
    ['prep-rail.webp', 'Refrigerated prep rail with stocked pans, mixing bowls and cut citrus on the cutting board', 1006, 686],
    ['delivery-line.webp', 'Packed delivery containers lined up on a stainless table with kraft bags ready for pickup', 1400, 788],
  ],
};

const ADDRESS = {
  street: '15136 Stagg St',
  city: 'Van Nuys',
  region: 'CA',
  zip: '91405',
};
const ADDRESS_LINE = `${ADDRESS.street}, ${ADDRESS.city}, ${ADDRESS.region} ${ADDRESS.zip}`;
const MAPS_URL =
  'https://www.google.com/maps/search/?api=1&query=' +
  encodeURIComponent(ADDRESS_LINE).replace(/%20/g, '+');
const CANONICAL = 'https://onkitchensla.com/van-nuys';

// The inline styles the home page's own sections use, so the new blocks match them.
const WIDE = 'max-width: clamp(1240px, 90vw, 1760px); margin: 0 auto;';
const EYEBROW =
  'display: block; font-size: 13px; line-height: 12px; letter-spacing: 0.14em; text-transform: uppercase; font-weight: 600; color: var(--color-accent-700); margin-bottom: 12px;';
const RULE = 'height: 1px; border: 0; margin: 0 0 clamp(28px, 4vw, 44px); background: var(--color-divider);';
const H2 =
  'font-family: var(--font-heading); font-weight: 600; font-size: clamp(30px, 3.6vw, 46px); line-height: 1.06; letter-spacing: 0.01em; text-transform: uppercase;';
const LEAD = 'font-size: 17px; line-height: 27px; margin: 0; max-width: 52ch; color: color-mix(in srgb, var(--color-text) 80%, transparent);';
const BODY = 'font-size: 16px; line-height: 26px; margin: 0; max-width: 52ch; color: color-mix(in srgb, var(--color-text) 80%, transparent);';
const BTN_PRIMARY =
  'text-transform: uppercase; letter-spacing: 0.06em; font-size: 15px; padding: 13px 22px; min-height: 48px;';

const has = (v) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length);

/** [before, section, after] around the one <section> that opens with `open`. */
function sectionAt(html, open, label) {
  const i = html.indexOf(open);
  if (i === -1 || html.indexOf(open, i + 1) !== -1) {
    throw new Error(`[van-nuys] ${label}: section anchor missing or not unique.`);
  }
  const j = html.indexOf('</section>', i);
  if (j === -1) throw new Error(`[van-nuys] ${label}: no closing </section>.`);
  const end = j + '</section>'.length;
  return [html.slice(0, i), html.slice(i, end), html.slice(end)];
}

function hourlyLine() {
  const parts = [];
  if (has(VAN_NUYS.hourlyPrice)) parts.push(`Hourly from $${VAN_NUYS.hourlyPrice}`);
  if (has(VAN_NUYS.monthlyMinimumHours)) parts.push(`${VAN_NUYS.monthlyMinimumHours}-hour monthly minimum`);
  return parts.join(' &middot; ');
}

function jsonLd() {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    // Spelled as the brief gives it, without the macron.
    name: 'ON Kitchens – Van Nuys',
    url: CANONICAL,
    telephone: '+1-844-435-1633',
    address: {
      '@type': 'PostalAddress',
      streetAddress: ADDRESS.street,
      addressLocality: ADDRESS.city,
      addressRegion: ADDRESS.region,
      postalCode: ADDRESS.zip,
      addressCountry: 'US',
    },
  };
  if (has(VAN_NUYS.openingHoursSchema)) data.openingHours = VAN_NUYS.openingHoursSchema;
  // `<` is escaped so no value can ever close the script element early.
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

const valleySection = () => `<section aria-labelledby="vn-valley-title" style="${WIDE} padding: clamp(48px, 6vw, 96px) var(--edge) 0;">
    <span style="${EYEBROW}">Van Nuys &middot; San Fernando Valley</span>
    <hr style="${RULE}" />
    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 20px clamp(32px, 5vw, 72px); align-items: end;">
      <h2 id="vn-valley-title" style="${H2} margin: 0; max-width: 20ch;">A kitchen in the Valley, ready to cook in.</h2>
      <p style="${LEAD}">If your customers, staff or delivery zone are in the San Fernando Valley, a kitchen in Van Nuys saves the drive to Central LA on every shift. It is already built and equipped: you bring the menu.</p>
    </div>
  </section>

  `;

function kitchensSection() {
  const intro = has(VAN_NUYS.sizes)
    ? `Private kitchen space, ${VAN_NUYS.sizes}. Here is what is in it.`
    : 'A certified kitchen, already built and equipped. Bring your menu and we will walk the space with you on the tour.';
  const specs = has(VAN_NUYS.equipment)
    ? `
    <div class="lp2-spec-list" id="included">
${VAN_NUYS.equipment
  .map(
    (g) => `      <div class="lp2-spec-group">
        <h3>${g.group}</h3>
        <ul>
${g.items.map((it) => `          <li>${it}</li>`).join('\n')}
        </ul>
      </div>`
  )
  .join('\n')}
    </div>
`
    : '';
  const photos = has(VAN_NUYS.photos)
    ? `
    <div class="vn-photos"${has(VAN_NUYS.equipment) ? '' : ' id="included"'}>
${VAN_NUYS.photos
  .map(
    ([file, alt, w, h]) =>
      `      <figure class="blueprint" style="margin: 0;"><img src="assets/${file}" alt="${alt}" width="${w}" height="${h}" loading="lazy" decoding="async" style="width: 100%; height: 100%; aspect-ratio: 4 / 3; object-fit: cover; display: block;" /></figure>`
  )
  .join('\n')}
    </div>
`
    : '';
  return `<section id="kitchens" data-rev style="${WIDE} padding: clamp(48px, 6vw, 96px) var(--edge);">
    <span style="${EYEBROW}">03 &middot; The kitchen</span>
    <hr style="${RULE}" />
    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 20px clamp(32px, 5vw, 72px); align-items: end; margin-bottom: clamp(32px, 4vw, 48px);">
      <h2 style="font-family: var(--font-heading); font-weight: 600; font-size: clamp(34px, 4.6vw, 62px); line-height: 1.04; letter-spacing: 0.01em; text-transform: uppercase; margin: 0;">What is in the Van Nuys kitchen.</h2>
      <p style="${LEAD}">${intro}</p>
    </div>
${specs}${photos}
    <div style="margin-top: clamp(32px, 4vw, 48px); padding-top: 24px; border-top: 1px solid var(--color-divider); display: flex; flex-wrap: wrap; gap: 16px; align-items: center; justify-content: space-between;">
      <p style="margin: 0; font-size: 15px; line-height: 24px; color: color-mix(in srgb, var(--color-text) 72%, transparent); max-width: 48ch;">Bring your menu and your volume. We&rsquo;ll tell you which space fits.</p>
      <a href="#tour" class="btn btn-primary blueprint" data-cta-loc="content" style="text-transform: uppercase; letter-spacing: 0.06em; font-size: 15px; padding: 14px 24px; min-height: 50px;">
        Check Availability
      </a>
    </div>
  </section>`;
}

function rentalSection() {
  const extra = [hourlyLine(), VAN_NUYS.booking].filter(has);
  return `<section aria-label="Hourly or monthly, and permits" style="${WIDE} padding: clamp(48px, 6vw, 96px) var(--edge); border-top: 1px solid var(--color-divider);">
    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: clamp(40px, 5vw, 72px);">
      <div>
        <span style="${EYEBROW}">How you rent it</span>
        <hr style="${RULE}" />
        <h2 style="${H2} margin: 0 0 18px;">Hourly or monthly.</h2>
        <p style="${BODY}">Hourly fits caterers, bakers and pop-ups that cook a few days a week; a monthly space fits operators who cook every day.</p>
${extra.map((t) => `        <p style="${BODY} margin-top: 14px; font-weight: 600;">${t}</p>`).join('\n')}
      </div>
      <div>
        <span style="${EYEBROW}">Before you start</span>
        <hr style="${RULE}" />
        <h2 style="${H2} margin: 0 0 18px;">Permits and Health Department.</h2>
        <p style="${BODY}">After you choose a kitchen there is a required setup step: onboarding, permitting and Health Department support. We go through it with you.</p>
      </div>
    </div>
  </section>

  `;
}

function locationsSection() {
  const details = [VAN_NUYS.hours, VAN_NUYS.parking].filter(has).join(' &middot; ');
  return `<section id="locations" data-rev style="${WIDE} padding: clamp(48px, 6vw, 96px) var(--edge);">
    <span style="${EYEBROW}">07 &middot; Location</span>
    <hr style="${RULE}" />
    <h2 style="${H2} margin: 0 0 clamp(32px, 4vw, 52px); max-width: 24ch;">Find the Van Nuys kitchen</h2>
    <div>
      <h3 style="font-family: var(--font-heading); font-weight: 600; font-size: 30px; line-height: 32px; letter-spacing: 0.02em; text-transform: uppercase; margin: 0 0 12px;">Van Nuys / San Fernando Valley</h3>
      <address style="margin: 0 0 ${details ? '8px' : '20px'}; font-style: normal; font-size: 17px; line-height: 27px;">${ADDRESS.street}<br />${ADDRESS.city}, ${ADDRESS.region} ${ADDRESS.zip}</address>
${details ? `      <p style="margin: 0 0 20px; font-size: 15px; line-height: 24px; color: color-mix(in srgb, var(--color-text) 72%, transparent);">${details}</p>\n` : ''}      <div style="display: flex; flex-wrap: wrap; gap: 10px;">
        <a href="#tour" class="btn btn-primary blueprint" data-cta-loc="locations" style="${BTN_PRIMARY}">
          Check Availability
        </a>
        <a href="${MAPS_URL}" target="_blank" rel="noopener" class="btn btn-secondary" style="${BTN_PRIMARY}">
          Get directions
        </a>
        <a href="tel:+18444351633" data-phone-loc="locations" class="btn btn-secondary" style="${BTN_PRIMARY}">
          Call (844) 435-1633
        </a>
      </div>
    </div>
    <p style="margin: clamp(32px, 4vw, 48px) 0 0; padding-top: 20px; border-top: 1px solid var(--color-divider); font-size: 15px; line-height: 24px; color: color-mix(in srgb, var(--color-text) 72%, transparent);">Also in Los Angeles: <a href="/" style="color: var(--color-accent-700); font-weight: 600;">our 24/7 kitchen near USC, 1870 W Washington Blvd</a>.</p>
  </section>`;
}

const CHEVRON =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex: none; color: var(--color-accent);"><polyline points="6 9 12 15 18 9"></polyline></svg>';
const FAQ_BUTTON =
  'width: 100%; background: none; border: 0; cursor: pointer; display: flex; gap: 20px; align-items: center; justify-content: space-between; text-align: left; padding: 20px 0; font-family: var(--font-heading); font-weight: 600; font-size: 20px; line-height: 26px; letter-spacing: 0.02em; text-transform: uppercase; color: var(--color-text); min-height: 48px;';
const FAQ_ANSWER = 'margin: 0; font-size: 16px; line-height: 26px; max-width: 60ch; color: color-mix(in srgb, var(--color-text) 80%, transparent);';

function faqSection() {
  const hourly = hourlyLine();
  const qa = [
    ['Where is the kitchen?', `${ADDRESS_LINE}.`],
    [
      'Can I rent by the hour?',
      hourly
        ? `Yes. ${hourly}.`
        : 'Yes. You can rent by the hour or take a monthly space; we go over pricing with you on the tour.',
    ],
    ...(has(VAN_NUYS.hours) ? [['When can I cook?', `${VAN_NUYS.hours}.`]] : []),
    [
      'What do I need before I start?',
      'Onboarding, permitting and Health Department setup; we go through it with you.',
    ],
    [
      'Can I see it first?',
      'Yes: book a tour with the form or call <a href="tel:+18444351633" data-phone-loc="content">(844) 435-1633</a>.',
    ],
  ];
  const items = qa
    .map(
      ([q, a], i) => `        <div style="border-bottom: 1px solid var(--color-divider);">
          <h3 style="margin: 0;">
            <button type="button" data-faq aria-expanded="{{ isFaq${i} }}" aria-controls="faq-p-${i}" onClick="{{ toggleFaq${i} }}" style="${FAQ_BUTTON}">
              ${q}
              ${CHEVRON}
            </button>
          </h3>
          <sc-if value="{{ isFaq${i} }}">
            <div id="faq-p-${i}" style="padding: 0 0 22px;">
              <p style="${FAQ_ANSWER}">${a}</p>
            </div>
          </sc-if>
        </div>`
    )
    .join('\n');
  return `<section id="faq" data-rev style="${WIDE} padding: clamp(48px, 6vw, 96px) var(--edge);">
    <span style="${EYEBROW}">08 &middot; Questions</span>
    <hr style="${RULE}" />
    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: clamp(24px, 4vw, 64px); align-items: start;">
      <h2 style="${H2} margin: 0; max-width: 18ch;">Answered before the tour</h2>
      <div style="border-top: 1px solid var(--color-divider);">
${items}
      </div>
    </div>
  </section>`;
}

const VN_CSS = `<style>
/* /van-nuys only: the temporary photo grid in the kitchen section. */
.vn-photos { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: clamp(12px, 2vw, 20px); margin-top: clamp(24px, 3vw, 36px); }
.vn-photos figure { overflow: hidden; }
</style>
`;

export function transform(html, opts) {
  const { replaceExactly } = opts;
  let out = shortenedTransform(html, opts);
  const rep = (find, replacement, label, count = 1) => {
    out = replaceExactly(out, find, replacement, count, `van-nuys: ${label}`);
  };

  // ---- head: canonical, LocalBusiness JSON-LD, the photo-grid rule ------------------
  rep(
    '</head>',
    `<link rel="canonical" href="${CANONICAL}">\n${jsonLd()}\n${VN_CSS}</head>`,
    'canonical + json-ld'
  );

  // ---- one <h1> ----------------------------------------------------------------------
  // The template prints the headline three times: the static stand-in shown before React
  // mounts, the desktop headline and a shorter phone headline. All three were <h1>. The
  // desktop one stays the page's single <h1>; the other two become <div>s with the same
  // inline style and class, so they look exactly as before. The phone headline keeps
  // role="heading" aria-level="1": on a phone the desktop <h1> is display:none, and a
  // screen reader there should still land on a level-1 heading. The stand-in is
  // aria-hidden: it is gone before anyone could navigate to it.
  out = out.replace(
    /<h1 class="lp2-hero-h1-mobile"([^>]*)>([\s\S]*?)<\/h1>/,
    (m, attrs, inner) => `<div class="lp2-hero-h1-mobile" role="heading" aria-level="1"${attrs}>${inner}</div>`
  );
  {
    const i = out.indexOf('<div id="lp2-hero-standin"');
    const j = out.indexOf('<h1 ', i);
    const k = out.indexOf('</h1>', j);
    if (i === -1 || j === -1 || k === -1 || k > out.indexOf('<x-dc>', i)) {
      throw new Error('[van-nuys] stand-in headline not found where expected.');
    }
    out = out.slice(0, j) + '<div aria-hidden="true" ' + out.slice(j + 4, k) + '</div>' + out.slice(k + 5);
  }
  const h1s = out.match(/<h1[\s>]/g) || [];
  if (h1s.length !== 1) throw new Error(`[van-nuys] expected exactly one <h1>, found ${h1s.length}.`);

  // ---- hero facts and badges -----------------------------------------------------------
  const facts = [`${ADDRESS.street}, ${ADDRESS.city}`, VAN_NUYS.hours, VAN_NUYS.parking].filter(has);
  rep(
    `      <ul class="lp2-hero-facts">
        <li>USC / Central Los Angeles</li>
        <li aria-hidden="true">&middot;</li>
        <li>Free gated parking</li>
        <li aria-hidden="true">&middot;</li>
        <li>24/7 access</li>
      </ul>`,
    `      <ul class="lp2-hero-facts">
${facts.map((f) => `        <li>${f}</li>`).join('\n        <li aria-hidden="true">&middot;</li>\n')}
      </ul>`,
    'hero facts'
  );
  if (!VAN_NUYS.has247) {
    // "24/7 Access" leads both badge rows on the home page, where it is true. It is not
    // confirmed for Van Nuys, so the badge and the dot after it come out.
    rep(
      `        <li>24/7 Access</li>
        <li aria-hidden="true" style="color: var(--color-accent-400);">·</li>
        <li>Private Kitchens</li>`,
      '        <li>Private Kitchens</li>',
      'desktop badges without 24/7'
    );
    rep(
      `        <li>24/7 Access</li>
        <li aria-hidden="true" style="color: var(--color-accent-400);">&middot;</li>
        <li>Private</li>`,
      '        <li>Private</li>',
      'mobile badges without 24/7'
    );
  }
  // "Next to the button": the hourly price and monthly minimum, once confirmed.
  const hl = hourlyLine();
  if (hl) {
    rep(
      '          <button type="submit" class="btn btn-primary blueprint">Check Availability</button>\n          <p class="lp2-hero-form-phone">',
      `          <button type="submit" class="btn btn-primary blueprint">Check Availability</button>\n          <p class="lp2-hero-form-phone" style="margin-bottom: 0;">${hl}</p>\n          <p class="lp2-hero-form-phone">`,
      'hero price line'
    );
  }

  // ---- a kitchen in the Valley: straight after the partner logos ------------------------
  {
    const [before, partners, after] = sectionAt(
      out,
      '<section aria-label="Our partners"',
      'partners'
    );
    out = before + partners + '\n\n  ' + valleySection() + after.replace(/^\s*/, '');
  }

  // ---- how it works: two steps that state USC facts --------------------------------
  rep('200–600 sq ft, private or hourly.', 'A private space, or by the hour.', 'how-it-works step 2');
  if (!VAN_NUYS.has247) {
    rep('24/7 access from your first day.', 'Start cooking once setup is done.', 'how-it-works step 4');
  }

  // ---- the benefits sheet's location cell ------------------------------------------
  // Pre-sweep text: LOCATION_COPY would otherwise turn "Van Nuys · Los Angeles" into
  // "Central Los Angeles" on this page as it does everywhere else.
  rep('>Van Nuys · Los Angeles</span>', '>Van Nuys</span>', 'benefits header');

  // ---- the kitchen -------------------------------------------------------------------
  {
    const [before, , after] = sectionAt(out, '<section id="kitchens" data-rev', 'kitchens');
    out = before + kitchensSection() + after;
  }

  // ---- who cooks here --------------------------------------------------------------
  rep('>Built for people already cooking</h2>', '>Who cooks here.</h2>', 'who-for heading');
  {
    const start = out.indexOf('<dl class="lp2-track" style="margin: 0; border-top: 1px solid var(--color-divider);">');
    const end = out.indexOf('</dl>', start);
    if (start === -1 || end === -1 || out.indexOf('<dl class="lp2-track" style="margin: 0; border-top', start + 1) !== -1) {
      throw new Error('[van-nuys] who-for list not found exactly once.');
    }
    const ROW = 'padding: 16px 0; border-bottom: 1px solid var(--color-divider);';
    const DT = 'font-family: var(--font-heading); font-weight: 600; font-size: 20px; line-height: 24px; letter-spacing: 0.03em; text-transform: uppercase;';
    const DD = 'margin: 6px 0 0; font-size: 15px; line-height: 24px; color: color-mix(in srgb, var(--color-text) 78%, transparent);';
    const rows = [
      ['Delivery and ghost kitchens', 'Run delivery brands closer to Valley customers.'],
      ['Caterers', 'Prep and store the day before an event.'],
      ['Packaged food', 'Produce sauces, snacks and other products.'],
      ['Meal prep', 'Batch weeks with room to store.'],
    ];
    out =
      out.slice(0, start) +
      '<dl class="lp2-track" style="margin: 0; border-top: 1px solid var(--color-divider);">\n' +
      rows
        .map(([t, d]) => `        <div style="${ROW}">\n          <dt style="${DT}">${t}</dt>\n          <dd style="${DD}">${d}</dd>\n        </div>`)
        .join('\n') +
      '\n      ' +
      out.slice(end);
  }

  // ---- hourly or monthly, permits: after "who cooks here", before the CTA strip -------
  rep(
    '<section class="lp2-cta" data-band="dark" data-rev aria-label="Check availability">',
    rentalSection() + '<section class="lp2-cta" data-band="dark" data-rev aria-label="Check availability">',
    'rental + permits sections'
  );

  // ---- location card and FAQ -------------------------------------------------------
  {
    const [before, , after] = sectionAt(out, '<section id="locations" data-rev', 'locations');
    out = before + locationsSection() + after;
  }
  {
    const [before, , after] = sectionAt(out, '<section id="faq" data-rev', 'faq');
    out = before + faqSection() + after;
  }

  // ---- footer and sticky bar -------------------------------------------------------
  rep(
    '<address style="font-style: normal; font-size: 15px; line-height: 24px; margin: 0;">USC / Central Los Angeles</address>',
    `<address style="font-style: normal; font-size: 15px; line-height: 24px; margin: 0;">${ADDRESS.street}<br />${ADDRESS.city}, ${ADDRESS.region} ${ADDRESS.zip}</address>`,
    'footer address'
  );
  rep(
    'Private kitchens in Van Nuys &amp; Los Angeles · <span style="color: var(--color-accent-400);">24/7 access</span>',
    VAN_NUYS.has247
      ? 'Private kitchens in Van Nuys · <span style="color: var(--color-accent-400);">24/7 access</span>'
      : 'Private kitchens in <span style="color: var(--color-accent-400);">Van Nuys</span>',
    'sticky bar'
  );

  out = optimizeDelivery(out, replaceExactly);

  return out;
}

// ---- PageSpeed (mobile): image weight and the render-blocking stylesheet -----------
// /van-nuys only. Every image below is a NEW file next to the original (the originals,
// and every other page that uses them, are untouched), produced from the original at
// the same crop: smaller widths for srcset, and harder WebP compression. Displayed
// sizes, crops and layout do not change; fingerprintAssets() versions the new files.

/** The hero (LCP image). Above 760px, and in landscape, the same 1600x900 frame
 *  re-encoded. On a portrait phone the hero is far taller than it is wide, so
 *  object-fit: cover only ever shows a centred slice of the photograph: kitchen-hero-m
 *  is that slice (1125x900, the centre of the original at full resolution), so the
 *  pixels on screen are the same ones at a fraction of the bytes. Its 1.25 aspect
 *  covers every portrait box this page puts the hero in, stand-in included (82vh tall
 *  at most 1/0.82 = 1.22 wide). */
const HERO_MOBILE_MEDIA = '(max-width: 760px) and (orientation: portrait)';
const HERO_DESKTOP = 'assets/kitchen-hero-1600.webp';
const HERO_MOBILE = 'assets/kitchen-hero-m.webp';

const srcset = (base, widths) => widths.map((w) => `assets/${base}-${w}.webp ${w}w`).join(', ');

function optimizeDelivery(html, replaceExactly) {
  let out = html;
  const rep = (find, replacement, label, count = 1) => {
    out = replaceExactly(out, find, replacement, count, `van-nuys: ${label}`);
  };
  // Hero: two preloads, each scoped to the media its <picture> source uses, so the
  // browser fetches exactly one file, early, at high priority.
  rep(
    '<link rel="preload" as="image" href="assets/kitchen-hero.webp" fetchpriority="high">',
    `<link rel="preload" as="image" href="${HERO_MOBILE}" media="${HERO_MOBILE_MEDIA}" fetchpriority="high">\n` +
      `<link rel="preload" as="image" href="${HERO_DESKTOP}" media="not all and ${HERO_MOBILE_MEDIA}" fetchpriority="high">`,
    'hero preload'
  );
  const heroSource = `<source media="${HERO_MOBILE_MEDIA}" srcset="${HERO_MOBILE}" />`;
  // The static stand-in (plain markup) and the React hero (template markup).
  out = out.replace(
    /<img src="assets\/kitchen-hero\.webp"( alt="[^"]*" fetch[Pp]riority="high" style="[^"]*")( ?\/?>)/g,
    (m, attrs, end) => `<picture>${heroSource}<img src="${HERO_DESKTOP}"${attrs}${end}</picture>`
  );
  if ((out.match(/kitchen-hero\.webp/g) || []).length) {
    throw new Error('[van-nuys] a reference to the original kitchen-hero.webp is left.');
  }
  if ((out.match(/<picture><source media="\(max-width: 760px\) and \(orientation: portrait\)"/g) || []).length !== 2) {
    throw new Error('[van-nuys] expected the stand-in and the React hero to both get the hero <picture>.');
  }

  // Gallery in "What is in the Van Nuys kitchen" (33-37% of the width on desktop, full
  // width on a phone).
  const GALLERY_SIZES = '(max-width: 600px) calc(100vw - 40px), (max-width: 1100px) 50vw, 400px';
  for (const [file, widths] of [['walk-in', [480, 740, 960]], ['prep-rail', [480, 740, 1006]], ['delivery-line', [480, 740, 1100]]]) {
    rep(
      `<img src="assets/${file}.webp" alt=`,
      `<img src="assets/${file}-${widths[widths.length - 1]}.webp" srcset="${srcset(file, widths)}" sizes="${GALLERY_SIZES}" alt=`,
      `${file} srcset`
    );
  }

  // Video poster: 333px wide on a phone, 545px on desktop.
  rep(
    '<img src="assets/prep-rail-opt.webp" alt="" loading="lazy"',
    '<img src="assets/prep-rail-opt.webp" srcset="assets/prep-rail-opt-480.webp 480w, assets/prep-rail-opt-740.webp 740w, assets/prep-rail-opt.webp 1006w" sizes="(max-width: 760px) 100vw, 560px" alt="" loading="lazy"',
    'video poster srcset'
  );

  // Partner logos: shown 72-96px tall, so a 192px square is 2x the largest size. Real
  // width/height (they are square) stop the layout-shift flag; the inline CSS
  // (height: clamp(72px, 8vw, 96px); width: auto) still decides the displayed size.
  for (const n of ['rice-and-noodle', 'polar-bear-kitchen', 'max-and-lucys', 'bondi', 'ebikas-kitchen', 'pianta', 'superyum', 'canteen-34']) {
    rep(
      `<img src="assets/partners/${n}.webp" alt=`,
      `<img src="assets/partners/${n}-192.webp" width="192" height="192" alt=`,
      `partner ${n}`,
      2
    );
  }

  // Review screenshots: about 294px wide on a phone (a fixed-width marquee card, not a
  // share of the viewport), 373px on desktop. Text, so q85.
  for (const n of ['sarah-kim', 'maria-gomez', 'daniel-lee', 'james-patel', 'sophia-martinez', 'jason-martinez']) {
    rep(
      `<img src="assets/reviews/${n}.webp" alt=`,
      `<img src="assets/reviews/${n}.webp" srcset="assets/reviews/${n}-400.webp 400w, assets/reviews/${n}-560.webp 560w, assets/reviews/${n}.webp 760w" sizes="(max-width: 760px) 300px, 380px" alt=`,
      `review ${n}`,
      2
    );
  }

  // The design-system stylesheet, inlined. The <link> in <head> was a render-blocking
  // request (11 KB, 3.4 KB gzipped). The build has already written its processed copy
  // to dist/_ds/ (rewriteDesignSystemCss runs before any page), and that copy goes in
  // at the same spot, so the cascade before React mounts is unchanged. The second
  // <link>, inside <x-dc><helmet>, stays: the runtime appends it to the end of <head>
  // when it mounts, after the page's own v2 rules, and it is what decides
  // --font-heading / --font-body from then on. Removing it changed those computed
  // values (measured); kept, they are identical. It is not render-blocking: it only
  // exists once React has mounted.
  const dsDir = fileURLToPath(new URL('../dist/_ds/', import.meta.url));
  const dsName = readdirSync(dsDir).find((d) => !d.startsWith('.'));
  const href = `_ds/${dsName}/styles.css`;
  const css = readFileSync(`${dsDir}${dsName}/styles.css`, 'utf8');
  if (css.includes('</style') || /url\(|@import/.test(css)) {
    throw new Error('[van-nuys] styles.css can no longer be inlined as-is (it has </style, url() or @import).');
  }
  const link = `<link rel="stylesheet" href="${href}">`;
  if ((out.split(link).length - 1) !== 2) throw new Error(`[van-nuys] expected 2 ${href} links.`);
  out = out.replace(link, `<style data-ds-inline>${css}</style>`);
  return out;
}
