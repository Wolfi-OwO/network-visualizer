import { CIDR_FAQ, CIDR_GUIDE, ORIGIN, PAGES, PREFIX_TABLE } from './pages.js';

const REPO_URL = 'https://github.com/Wolfi-OwO/network-visualizer';

const escape = (text: string): string =>
  text.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string,
  );

/** `/cidr/` and `/cidr` are one page. */
const normalise = (pathname: string): string =>
  pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;

/** Visually hidden, because the real page replaces it as soon as the app mounts; a crawler reads it as the page text. */
function snapshot(pathname: string): string {
  const page = PAGES[pathname];
  if (!page) return '';
  let html = `<h1>${escape(page.heading)}</h1><p>${escape(page.intro)}</p>`;
  if (page.points?.length)
    html += `<ul>${page.points.map((point) => `<li>${escape(point)}</li>`).join('')}</ul>`;
  if (pathname === '/cidr') {
    for (const section of CIDR_GUIDE)
      html += `<h2>${escape(section.heading)}</h2>${section.paragraphs.map((p) => `<p>${escape(p)}</p>`).join('')}`;
    html += '<h2>Prefix length, subnet mask and host count</h2><table><tbody>';
    for (const r of PREFIX_TABLE)
      html += `<tr><td>${r.prefix}</td><td>${r.mask}</td><td>${r.addresses}</td><td>${escape(r.usable)}</td></tr>`;
    html += '</tbody></table><h2>Frequently asked questions</h2>';
    for (const f of CIDR_FAQ) html += `<h3>${escape(f.question)}</h3><p>${escape(f.answer)}</p>`;
  }
  // Plain links to every public page: the SPA's own navigation is script-rendered, so without these a crawler that
  // reads only the first HTML has nothing to follow from the home page.
  html +=
    '<nav aria-label="NetViz tools">' +
    Object.entries(PAGES)
      .map(([route, meta]) => `<a href="${route}">${escape(meta.heading)}</a>`)
      .join('') +
    '</nav>';
  return `<main data-prerender style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">${html}</main>`;
}

function jsonLd(pathname: string): string {
  const page = PAGES[pathname];
  if (!page || page.legal) return '';
  const graph: object[] = [
    {
      '@type': 'WebApplication',
      name: pathname === '/cidr' ? 'NetViz CIDR Calculator' : 'NetViz',
      url: `${ORIGIN}${pathname === '/' ? '/' : pathname}`,
      description: page.description,
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Any (runs in the browser)',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
      isAccessibleForFree: true,
      publisher: { '@id': `${ORIGIN}/#publisher` },
      sameAs: [REPO_URL],
    },
  ];
  // The brand entity, stated once on the home page: it is what lets a search for the bare name "netviz" tell this
  // product apart from the dozen unrelated projects with the same name.
  if (pathname === '/')
    graph.push(
      {
        '@type': 'WebSite',
        '@id': `${ORIGIN}/#website`,
        name: 'NetViz',
        alternateName: ['NetViz network designer', 'NetViz by Woofi Developments'],
        url: `${ORIGIN}/`,
        inLanguage: 'en',
        publisher: { '@id': `${ORIGIN}/#publisher` },
      },
      {
        '@type': 'Organization',
        '@id': `${ORIGIN}/#publisher`,
        name: 'Woofi Developments',
        url: 'https://www.woofi-developments.at/',
        logo: `${ORIGIN}/apple-touch-icon.png`,
        sameAs: [REPO_URL],
      },
    );
  if (pathname === '/cidr')
    graph.push({
      '@type': 'FAQPage',
      mainEntity: CIDR_FAQ.map((f) => ({
        '@type': 'Question',
        name: f.question,
        acceptedAnswer: { '@type': 'Answer', text: f.answer },
      })),
    });
  // "<" is escaped so no text in the data can close the script element.
  const json = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(
    /</g,
    '\\u003c',
  );
  return `<script type="application/ld+json">${json}</script>`;
}

/**
 * Fills the title, description, canonical and share tags of the built index.html for one route and puts that route's
 * text into the empty root. Any route without an entry (sign-in, admin, 404s) gets the file unchanged.
 */
export function renderIndex(template: string, rawPath: string): string {
  // The route used below is the matching key of our own table, never the request's text, so nothing a visitor sends
  // can end up in the page.
  const requested = normalise(rawPath);
  const pathname = Object.keys(PAGES).find((route) => route === requested);
  const page = pathname === undefined ? undefined : PAGES[pathname];
  if (pathname === undefined || !page) return template;
  const url = `${ORIGIN}${pathname}`;
  const title = escape(page.title);
  const description = escape(page.description);
  return template
    .replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>`)
    .replace(
      /(<meta\s+name="description"\s+content=")[^"]*(")/,
      (_m, a: string, b: string) => `${a}${description}${b}`,
    )
    .replace(
      /(<link\s+rel="canonical"\s+href=")[^"]*(")/,
      (_m, a: string, b: string) => `${a}${url}${b}`,
    )
    .replace(
      /(<meta\s+property="og:title"\s+content=")[^"]*(")/,
      (_m, a: string, b: string) => `${a}${title}${b}`,
    )
    .replace(
      /(<meta\s+property="og:description"\s+content=")[^"]*(")/,
      (_m, a: string, b: string) => `${a}${description}${b}`,
    )
    .replace(
      /(<meta\s+property="og:url"\s+content=")[^"]*(")/,
      (_m, a: string, b: string) => `${a}${url}${b}`,
    )
    .replace('</head>', () => `${jsonLd(pathname)}</head>`)
    .replace('<div id="root"></div>', () => `<div id="root">${snapshot(pathname)}</div>`);
}
