/**
 * A Danger Zone follows the card above it at the page's usual gap, not after an empty band (alice, rc.18:
 * "this padding above danger zone is not needed"). The save bar keeps room for itself at the foot of the page;
 * on the template page it was drawn before the Danger Zone, so that room was a gap above it.
 *
 * A template is made for the check from one of the workspace's models, and deleted at the end.
 */
import { BASE, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1600, height: 1000 } });

let made = null;
try {
  const models = (await graphql('query($w: ID!) { models(workspaceId: $w) { id } }', { w: WORKSPACE })).models;
  if (models.length > 0) {
    made = (await graphql('mutation($w: ID!, $m: [ID!]!, $n: String!) { publishModelTemplate(workspaceId: $w, modelIds: $m, name: $n) { id } }', { w: WORKSPACE, m: [models[0].id], n: `zz-danger-gap-${Date.now()}` })).publishModelTemplate;
  }
  const templates = made !== null ? [made] : (await graphql('{ componentTemplates { id } }')).componentTemplates;
  if (templates.length === 0) {
    record(false, 'there is a template to open (no models to make one from, and none on this installation)');
  } else {
    for (const width of [1600, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      await page.goto(`${BASE}/admin/templates/${templates[0].id}`, { waitUntil: 'domcontentloaded' });
      await page.getByText('Danger Zone').first().waitFor({ timeout: 20_000 });
      await page.waitForTimeout(800);
      const gap = await page.evaluate(() => {
        const danger = [...document.querySelectorAll('section')].find((one) => one.textContent?.includes('Danger Zone'));
        if (!danger) return null;
        const top = danger.getBoundingClientRect().top;
        // The lowest box drawn above it that is not the save bar's own room.
        const above = [...document.querySelectorAll('main section, main form > *')]
          .filter((one) => !one.matches('[data-save-bar-spacer]') && one !== danger && !danger.contains(one))
          .map((one) => one.getBoundingClientRect())
          .filter((box) => box.height > 0 && box.bottom <= top + 1);
        const bottom = Math.max(...above.map((box) => box.bottom));
        // The page's own gap between two of its cards, which the Danger Zone should keep and no more.
        const cards = [...document.querySelectorAll('main form > section')].map((one) => one.getBoundingClientRect()).filter((box) => box.height > 0);
        const usual = cards.length >= 2 ? Math.round(cards[1].top - cards[0].bottom) : 24;
        return { gap: Math.round(top - bottom), usual };
      });
      await page.screenshot({ path: shot(`admin-danger-gap-${width}.png`), fullPage: true });
      record(gap !== null && gap.gap >= 8 && gap.gap <= gap.usual + 2, `at ${width} px the Danger Zone follows the card above it at the page's usual gap (${gap?.gap}px, cards ${gap?.usual}px apart)`);
    }
  }
} catch (cause) {
  record(false, `the check stopped: ${cause?.message ?? cause}`);
} finally {
  if (made !== null) await graphql('mutation($id: ID!) { deleteComponentTemplate(id: $id) }', { id: made.id }).catch(() => undefined);
  await finish(browser);
}
