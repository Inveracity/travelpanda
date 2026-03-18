import puppeteerExtra from "puppeteer-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Browser, Page } from "puppeteer-core";

puppeteerExtra.use(StealthPlugin());

// BROWSER_WS selects the CDP backend:
//   ws://localhost:9223/chrome?token=localdev  → browserless/chrome (real Chromium, default)
//   ws://localhost:9222                        → Lightpanda (lightweight, experimental)
const BROWSER_WS =
    process.env.BROWSER_WS ?? "ws://localhost:9223/chrome?token=localdev";

// ---------------------------------------------------------------------------
// Singleton browser connection
// ---------------------------------------------------------------------------

let _browser: Browser | null = null;
let _connecting = false;
let _connectPromise: Promise<Browser> | null = null;

/**
 * Returns a connected Puppeteer browser pointed at the Lightpanda CDP server.
 * Reuses the existing connection if one is alive; reconnects if it dropped.
 */
export async function getBrowser(): Promise<Browser> {
    if (_browser?.connected) return _browser;

    // Prevent concurrent reconnection races
    if (_connecting && _connectPromise) return _connectPromise;

    _connecting = true;
    _connectPromise = puppeteerExtra
        .connect({ browserWSEndpoint: BROWSER_WS })
        .then((b: Browser) => {
            _browser = b;
            _connecting = false;
            _connectPromise = null;

            b.on("disconnected", () => {
                _browser = null;
            });

            return b;
        })
        .catch((err: unknown) => {
            _connecting = false;
            _connectPromise = null;
            throw new Error(
                `Could not connect to browser at ${BROWSER_WS}: ${err instanceof Error ? err.message : String(err)}`
            );
        });

    return _connectPromise as Promise<Browser>;
}

/**
 * Disconnect from the browser (call during graceful shutdown).
 */
export async function closeBrowser(): Promise<void> {
    if (_browser?.connected) {
        await _browser.disconnect();
        _browser = null;
    }
}

// ---------------------------------------------------------------------------
// Page helpers
// ---------------------------------------------------------------------------

/**
 * Open a new page, run `fn`, then close the page — guaranteed cleanup.
 */
export async function withPage<T>(
    fn: (page: Page) => Promise<T>
): Promise<T> {
    const browser = await getBrowser();
    const page = await browser.newPage();

    // Mimic a realistic browser to reduce bot detection
    const cdp = await page.createCDPSession();
    await cdp.send("Network.setUserAgentOverride", {
        userAgent:
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
            "AppleWebKit/537.36 (KHTML, like Gecko) " +
            "Chrome/146.0.7680.80 Safari/537.36",
        platform: "Win32",
    });
    await cdp.detach();

    try {
        return await fn(page);
    } finally {
        await page.close().catch(() => { });
    }
}

/**
 * Navigate to a URL.
 * Uses `domcontentloaded` — SPAs like Booking.com and Hotels.com are always
 * polling so `networkidle2` never fires and causes timeouts.
 */
export async function navigate(page: Page, url: string): Promise<void> {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
}

/**
 * Extract the text content of every element matching `selector`.
 */
export async function queryTextAll(
    page: Page,
    selector: string
): Promise<string[]> {
    return page.$$eval(selector, (els) =>
        els.map((el) => (el as unknown as { innerText?: string }).innerText?.trim() ?? "")
    );
}

/**
 * Extract a single attribute from every element matching `selector`.
 */
export async function queryAttrAll(
    page: Page,
    selector: string,
    attr: string
): Promise<string[]> {
    return page.$$eval(
        selector,
        (els, a) => els.map((el) => el.getAttribute(a) ?? ""),
        attr
    );
}

/**
 * Return the full outer HTML of a selector (useful for handing to the LLM).
 */
export async function getOuterHTML(
    page: Page,
    selector: string
): Promise<string | null> {
    return page.$eval(selector, (el) => el.outerHTML).catch(() => null);
}

/**
 * Return the trimmed innerText of the entire page body.
 */
export async function getBodyText(page: Page): Promise<string> {
    return page.$eval("body", (el) => (el as unknown as { innerText?: string }).innerText?.trim() ?? "");
}

/**
 * Wait up to `timeout` ms for a selector to appear.
 */
export async function waitFor(
    page: Page,
    selector: string,
    timeout = 10_000
): Promise<void> {
    await page.waitForSelector(selector, { timeout });
}

/**
 * Polite delay — avoids hammering sites and reduces bot-detection risk.
 */
export function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
