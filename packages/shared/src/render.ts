/** Rendering pack: raw HTML versus the page after JavaScript, mobile versus desktop, interstitials and basic accessibility. Pure comparison of what a renderer measured. */
export const RENDER_VERSION = "render-v1";
export interface Snapshot { words: number; links: string[]; canonical: string | null; robots: string | null; h1: string[]; }
export interface RenderedView extends Snapshot {
  viewport: { width: number; height: number };
  overlayCoverage: number;                // largest fixed/sticky visible overlay as a share of the viewport (0..1)
  heightBefore: number; heightAfterScroll: number; paginationLinks: number;
  a11y: { htmlLangMissing: boolean; imagesWithoutAlt: number; unlabelledFields: number; headingJumps: number };
}
const pct = (a: number, b: number) => (b > 0 ? a / b : null);

export function compareRender(raw: Snapshot, desktop: RenderedView, mobile: RenderedView) {
  const rawLinks = new Set(raw.links);
  const jsOnlyLinks = desktop.links.filter((l) => !rawLinks.has(l));
  const afterJs = desktop.words > 0 ? Math.max(0, desktop.words - raw.words) / desktop.words : null;
  const dl = new Set(desktop.links), missingOnMobile = [...dl].filter((l) => !new Set(mobile.links).has(l));
  const scroll = desktop.heightBefore > 0 ? desktop.heightAfterScroll / desktop.heightBefore : null;
  return {
    version: RENDER_VERSION,
    content: { rawWords: raw.words, renderedWords: desktop.words, shareOnlyAfterJs: afterJs, issue: afterJs !== null && afterJs > 0.5 ? "More than half of the page text only appears after JavaScript runs. Crawlers that do not run JavaScript will miss it." : null },
    links: { rawCount: raw.links.length, renderedCount: desktop.links.length, jsOnly: jsOnlyLinks.slice(0, 50), jsOnlyCount: jsOnlyLinks.length },
    canonical: { raw: raw.canonical, rendered: desktop.canonical, differs: (raw.canonical ?? null) !== (desktop.canonical ?? null) },
    robots: { raw: raw.robots, rendered: desktop.robots, differs: (raw.robots ?? null) !== (desktop.robots ?? null) },
    h1: { raw: raw.h1, rendered: desktop.h1, differs: raw.h1.join("|") !== desktop.h1.join("|") },
    parity: { desktopWords: desktop.words, mobileWords: mobile.words, mobileShare: pct(mobile.words, desktop.words), linksMissingOnMobile: missingOnMobile.length, issue: (pct(mobile.words, desktop.words) ?? 1) < 0.8 || missingOnMobile.length > Math.max(3, dl.size * 0.1) ? "The mobile page shows noticeably less content or fewer links than desktop. Google indexes the mobile version." : null },
    infiniteScroll: { heightGrowth: scroll, paginationLinks: desktop.paginationLinks, issue: scroll !== null && scroll > 1.5 && desktop.paginationLinks === 0 ? "The page keeps loading content as you scroll and offers no paginated links, so later items may never be crawled." : null },
    interstitial: { mobileOverlayCoverage: mobile.overlayCoverage, issue: mobile.overlayCoverage >= 0.4 ? "A fixed overlay covers about " + Math.round(mobile.overlayCoverage * 100) + "% of the mobile screen on load. Intrusive interstitials can hurt search visibility and visitors." : null },
    accessibility: { ...desktop.a11y },
  };
}
