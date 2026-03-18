/**
 * Integration test for Lightpanda + scrapers.
 * Run with: bun run scripts/test-scraper.ts [destination]
 */

import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Page } from "puppeteer-core";

puppeteerExtra.use(StealthPlugin());
import { scrapeBooking } from "../src/browser/scrapers/booking.ts";
// import { scrapeHotelsCom } from "../src/browser/scrapers/hotels-com.ts";
import type { SearchParams } from "../src/types/index.ts";

const UA =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
    "AppleWebKit/537.36 (KHTML, like Gecko) " +
    "Chrome/146.0.7680.80 Safari/537.36";

async function setUA(p: Page) {
    const cdp = await p.createCDPSession();
    await cdp.send("Network.setUserAgentOverride", { userAgent: UA, platform: "Win32" });
    await cdp.detach();
}

const BROWSER_WS =
    process.env.BROWSER_WS ?? "ws://localhost:9223/chrome?token=localdev";

const destination = process.argv[2] ?? "Paris, France";
const params: SearchParams = {
    destination,
    checkin: "2026-06-15",
    checkout: "2026-06-18",
    guests: 2,
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sep(label: string) {
    console.log(`\n${"─".repeat(60)}`);
    console.log(`  ${label}`);
    console.log("─".repeat(60));
}

function ok(msg: string) { console.log(`  ✓  ${msg}`); }
function fail(msg: string) { console.error(`  ✗  ${msg}`); }
function info(msg: string) { console.log(`  ·  ${msg}`); }

// ─── Step 1: CDP connectivity ─────────────────────────────────────────────────

sep("Step 1 — Browser CDP connectivity");
info(`Backend: ${BROWSER_WS}`);
info(`Connecting …`);

let browser: Awaited<ReturnType<typeof puppeteerExtra.connect>>;

async function connectBrowser() {
    return puppeteerExtra.connect({ browserWSEndpoint: BROWSER_WS });
}

async function ensureBrowser() {
    if (!browser || !browser.connected) {
        info("Reconnecting to Lightpanda …");
        browser = await connectBrowser();
        ok("Reconnected");
    }
}

try {
    browser = await connectBrowser();
    ok("Connected to Lightpanda");
} catch (err) {
    fail(`Could not connect: ${err instanceof Error ? err.message : String(err)}`);
    fail("Make sure 'docker compose up -d lightpanda' is running and port 9222 is reachable.");
    process.exit(1);
}

// ─── Step 2: Sanity navigation ────────────────────────────────────────────────

sep("Step 2 — Sanity navigation (example.com)");
await ensureBrowser();
const page = await browser.newPage();
try {
    info("Navigating to https://example.com …");
    await page.goto("https://example.com", { waitUntil: "domcontentloaded", timeout: 20_000 });
    const title = await page.title();
    const bodySnippet = await page.evaluate(
        () => document.body?.innerText?.slice(0, 300) ?? "(empty body)"
    );
    ok(`Title: "${title}"`);
    info(`Body snippet:\n${bodySnippet.split("\n").map((l: string) => "     " + l).join("\n")}`);
} catch (err) {
    fail(`Navigation failed: ${err instanceof Error ? err.message : String(err)}`);
} finally {
    await page.close().catch(() => { });
}

// ─── Step 2b: curl reachability ──────────────────────────────────────────────

sep("Step 2b — curl reachability check");
{
    const bookingHome = Bun.spawnSync(["curl", "-o", "/dev/null", "-s", "-w", "%{http_code} %{time_total}s",
        "-A", UA, "--max-time", "15", "https://www.booking.com/"]);
    info(`Booking.com homepage:       ${bookingHome.stdout.toString().trim()}`);

    const bookingSearch = Bun.spawnSync(["curl", "-o", "/dev/null", "-s", "-w", "%{http_code} %{time_total}s",
        "-A", UA, "--max-time", "15", `https://www.booking.com/searchresults.html?ss=Paris`]);
    info(`Booking.com search results: ${bookingSearch.stdout.toString().trim()}`);
}

// ─── Step 3: Booking.com homepage ───────────────────────────────────────────

sep("Step 3 — Booking.com homepage (can Lightpanda load it at all?)");
await ensureBrowser();
const homePage = await browser.newPage();
try {
    await setUA(homePage);
    info("Navigating to https://www.booking.com/ …");
    const navErr = await homePage
        .goto("https://www.booking.com/", { waitUntil: "domcontentloaded", timeout: 45_000 })
        .then(() => null)
        .catch((e: Error) => e);
    if (navErr) info(`Navigation warning: ${navErr.message} — reading partial content anyway`);
    // Give JS challenge time to resolve and redirect
    info("Waiting 5s for JS to render …");
    await new Promise(r => setTimeout(r, 5000));
    const title = await homePage.title();
    info(`Title: "${title}"`);
    const bodyText = await homePage.evaluate(
        () => document.body?.innerText?.slice(0, 1000) ?? "(empty)"
    );
    const rawHtml = await homePage.evaluate(
        () => document.documentElement.outerHTML.slice(0, 500)
    );
    if (bodyText.trim()) {
        info(`Body:\n${bodyText.split("\n").filter((l: string) => l.trim()).slice(0, 20).map((l: string) => "     " + l).join("\n")}`);
    } else {
        info(`Body empty — raw HTML snippet:\n${rawHtml.split("\n").map((l: string) => "     " + l).join("\n")}`);
    }
} catch (err) {
    fail(`Homepage load failed: ${err instanceof Error ? err.message : String(err)}`);
} finally {
    await homePage.close().catch(() => { });
}

// ─── Step 4: Booking.com search results — raw CDP inspection ─────────────────

sep("Step 4 — Booking.com search results (raw CDP)");
await ensureBrowser();
const bookingPage = await browser.newPage();
try {
    await setUA(bookingPage);

    const bookingUrl =
        `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(destination)}` +
        `&checkin=${params.checkin}&checkout=${params.checkout}&group_adults=${params.guests}&no_rooms=1&lang=en-us`;

    info(`URL: ${bookingUrl}`);
    info("Warming up session (homepage first) …");
    await bookingPage.goto("https://www.booking.com/", { waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => null);
    await new Promise(r => setTimeout(r, 3000));
    info("Navigating to search results …");

    const navErr = await bookingPage
        .goto(bookingUrl, { waitUntil: "domcontentloaded", timeout: 45_000 })
        .then(() => null)
        .catch((e: Error) => e);
    if (navErr) info(`Navigation warning: ${navErr.message} — reading partial content anyway`);

    const title = await bookingPage.title();
    info(`Page title: "${title}"`);

    // Fixed 8s wait for AJAX hotel results to load
    info("Waiting 8s for AJAX results …");
    await new Promise(r => setTimeout(r, 8000));

    // Count how many property cards are present
    const cardCount = await bookingPage.$$eval(
        '[data-testid="property-card"]',
        (els: Element[]) => els.length
    );
    info(`[data-testid="property-card"] count: ${cardCount}`);

    if (cardCount === 0) {
        // List every unique data-testid on the page to see what DID load
        const testIds = await bookingPage.evaluate(() =>
            [...new Set(Array.from(document.querySelectorAll("[data-testid]"))
                .map(el => el.getAttribute("data-testid") ?? ""))].sort()
        );
        info(`data-testid values on page: ${testIds.length > 0 ? testIds.join(", ") : "(none)"}`);
        // Dump body text
        const bodyText = await bookingPage.evaluate(
            () => document.body?.innerText?.slice(0, 5000) ?? "(empty body)"
        );
        info("Body text:\n" +
            bodyText.split("\n").filter((l: string) => l.trim()).slice(0, 50)
                .map((l: string) => "     " + l).join("\n"));
    } else {
        ok(`Found ${cardCount} property card(s)`);
    }
} catch (err) {
    fail(`Booking.com raw inspection failed: ${err instanceof Error ? err.message : String(err)}`);
} finally {
    await bookingPage.close().catch(() => { });
}

// ─── Step 5: Booking.com scraper ────────────────────────────────────────────

sep("Step 5 — Booking.com scraper (via scrapeBooking)");
await ensureBrowser();
info(`Params: ${JSON.stringify(params)}`);
try {
    const results = await scrapeBooking(params);
    if (results.length === 0) {
        fail("scrapeBooking returned 0 results");
    } else {
        ok(`Got ${results.length} result(s):`);
        for (const r of results) {
            console.log(`     • ${r.name} — $${r.pricePerNight}/night  ${r.rating ?? "no rating"}  ${r.location ?? ""}`);
        }
    }
} catch (err) {
    fail(`scrapeBooking threw: ${err instanceof Error ? err.message : String(err)}`);
    if (err instanceof Error && err.stack) info(err.stack);
}

// Hotels.com steps commented out — focusing on Booking.com
// ─── Step 6 (Hotels.com) skipped ─────────────────────────────────────────────

// ─── Done ─────────────────────────────────────────────────────────────────────

sep("Done");
await browser.disconnect();
