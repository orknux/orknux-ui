/**
 * AI -> Schedules lists what the agents come back to on a schedule, and stops it.
 *
 * A schedule is set by an agent, not on this page, so the list is answered
 * here: one active by interval, one by cron. Each row says how often it runs
 * and when next, and Stop asks the server to stop that one. The Ended filter
 * asks for the ended ones. Admin Settings has the two bounds, saved with the
 * page's Save.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const VIEWPORT = { width: 1600, height: 1000 };
const { browser, page } = await open({ viewport: VIEWPORT });
const soon = new Date(Date.now() + 15 * 60_000).toISOString();
const row = (id, extra) => ({
  id, sessionId: '7', sessionTitle: 'Review PRs', agentName: 'OKO Bot', note: `zz note ${id}`, everySeconds: null, cron: null,
  timezone: null, status: 'ACTIVE', runs: 3, times: null, until: null, createdAt: new Date(Date.now() - 3_600_000).toISOString(),
  nextRunAt: soon, lastRunAt: new Date(Date.now() - 600_000).toISOString(), finishedAt: null, outcome: null, ...extra,
});
const LONG_NOTE = 'Daily 9:00: remind the person to log their hours and review the open pull requests';
const ACTIVE = [row('1', { everySeconds: 900, note: LONG_NOTE }), row('2', { cron: '0 9 * * 1-5', timezone: 'Europe/Warsaw', times: 10 })];
const asked = { ended: [], stopped: [] };

await page.route('**/graphql', async (route) => {
  const body = route.request().postDataJSON() ?? {};
  const query = body.query ?? '';
  if (query.includes('schedules(')) {
    asked.ended.push(body.variables?.ended);
    const content = body.variables?.ended ? [] : ACTIVE;
    return route.fulfill({ json: { data: { schedules: { content, page: 0, size: 50, totalElements: content.length, totalPages: 1 } } } });
  }
  if (query.includes('stopSchedule')) {
    asked.stopped.push(body.variables?.id);
    return route.fulfill({ json: { data: { stopSchedule: { ...ACTIVE[0], status: 'STOPPED' } } } });
  }
  return route.continue();
});

await page.goto(`${BASE}/workspace/${WORKSPACE}/schedules`, { waitUntil: 'domcontentloaded' });
await page.locator('[data-schedule-row]').first().waitFor({ timeout: 20_000 }).catch(() => undefined);
const cadences = await page.getByTestId('schedule-cadence').allInnerTexts();
const runs = await page.getByTestId('schedule-runs').allInnerTexts();
record(JSON.stringify(cadences) === JSON.stringify(['every 15 min', '0 9 * * 1-5 (Europe/Warsaw)']),
  `each schedule says how often it runs (${JSON.stringify(cadences)})`);
record(JSON.stringify(runs) === JSON.stringify(['3', '3 / 10']), `and how many times it has, of how many (${JSON.stringify(runs)})`);
record((await page.getByTestId('schedule-next').count()) === 2, 'and when it runs next');

// The note is what a row is about: at this width it is shown whole, not cut
// to fit a column sized for a label while the cadence takes the slack.
const cut = await page.getByTestId('schedule-note').first().evaluate((el) => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 1);
const nextCut = await page.getByTestId('schedule-next').first().evaluate((el) => el.scrollWidth > el.clientWidth);
record(!cut, `a long note is shown whole (${cut ? 'cut' : 'whole'})`);
record(!nextCut, `and the next run's date and time fit (${nextCut ? 'cut' : 'whole'})`);

/*
 * At 1280 with the sidebar open the fixed columns used to take the whole card:
 * the columns that take the slack were left nothing ("T C INTERVAL", "N RUNS")
 * and the last heading ran off the card's right edge. Now every heading is
 * drawn whole in a column at least as wide as it, the slack-takers keep a
 * width of their own, and the card scrolls sideways to the last heading
 * rather than cutting it off.
 */
await page.setViewportSize({ width: 1280, height: 900 });
await page.waitForTimeout(400);
const fit = await page.evaluate(() => {
  const head = document.querySelector('[class*="tableHeader"]');
  const card = head.parentElement;
  const cells = [...head.children];
  const left = card.getBoundingClientRect().left;
  return {
    squeezed: cells.filter((one) => one.scrollWidth > one.clientWidth + 1).map((one) => one.textContent),
    narrowest: Math.min(...cells.filter((one) => one.textContent !== '').map((one) => Math.round(one.getBoundingClientRect().width))),
    reach: Math.round(cells.at(-1).getBoundingClientRect().right - left + card.scrollLeft),
    room: card.clientWidth,
    scrolls: ['auto', 'scroll'].includes(getComputedStyle(card).overflowX),
  };
});
record(fit.squeezed.length === 0, `at 1280 every heading is drawn whole (${fit.squeezed.join(', ') || 'all whole'})`);
record(fit.narrowest >= 80, `and no column is squeezed below 80px (${fit.narrowest}px)`);
record(
  fit.reach <= fit.room + 1 || fit.scrolls,
  `and the last heading is in the card or can be scrolled to, not cut off (${fit.reach} in ${fit.room}, ${fit.scrolls ? 'scrolls' : 'clipped'})`,
);
await page.setViewportSize(VIEWPORT);
await page.waitForTimeout(400);

await page.locator('[data-schedule-stop="1"]').click();
await page.waitForTimeout(500);
record(JSON.stringify(asked.stopped) === JSON.stringify(['1']), `Stop stops that schedule (${JSON.stringify(asked.stopped)})`);

await page.locator('[data-schedule-filter="ended"]').click();
await page.waitForTimeout(600);
record(asked.ended.includes(true) && (await page.getByText('No schedule has ended yet.').count()) === 1, 'Ended asks for the ended ones');

// The bounds, in Admin Settings.
await page.goto(`${BASE}/admin/settings#schedules`, { waitUntil: 'domcontentloaded' });
await page.locator('#schedule-min-interval').waitFor({ timeout: 20_000 }).catch(() => undefined);
/*
 * The boxes are drawn empty and disabled until the server's numbers arrive,
 * and enabled once they have. Read as soon as they were attached, they were
 * read before the answer - "" for one and "10" for the other in CI - so wait
 * for the section to have heard from the server, and then read what it holds.
 */
await page
  .waitForFunction(
    () => ['schedule-min-interval', 'schedule-max-per-agent'].every((id) => {
      const box = document.getElementById(id);
      return box instanceof HTMLInputElement && !box.disabled;
    }),
    undefined,
    { timeout: 20_000 },
  )
  .catch(() => undefined);
const bounds = {
  interval: await page.locator('#schedule-min-interval').inputValue().catch(() => ''),
  perAgent: await page.locator('#schedule-max-per-agent').inputValue().catch(() => ''),
};
record(Number(bounds.interval) > 0 && bounds.perAgent !== '', `Admin Settings holds the schedule bounds (${JSON.stringify(bounds)})`);

await finish(browser);
