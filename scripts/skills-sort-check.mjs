/**
 * The skills list can be put in order: by name, key, last modified or whether
 * a skill is on, either way round.
 *
 * A catalog's cards are a page the server sends, so the server orders them;
 * the check reads the order off the cards drawn, not off the answer, because
 * what is asked of the list is that it is drawn in order.
 *
 * Makes a scratch catalog with three skills and deletes it, sweeping what a
 * killed run left behind.
 */
import { BASE, WORKSPACE, open, record, drawn, finish, chooseOption } from './suite/harness.mjs';

const CATALOG = 'skillSortScratch';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

const sweep = async () => {
  const held = (await graphql(`query ($w: ID!) { skillCatalogs(workspaceId: $w) { id name } }`, { w: WORKSPACE })).skillCatalogs;
  for (const one of held.filter((c) => c.name.startsWith(CATALOG))) {
    await graphql(`mutation ($id: ID!) { deleteSkillCatalog(id: $id) }`, { id: one.id }).catch(() => {});
  }
};
await sweep();

const catalog = (
  await graphql(`mutation ($w: ID!, $n: String!) { createSkillCatalog(workspaceId: $w, name: $n) { id } }`, {
    w: WORKSPACE,
    n: `${CATALOG}${Date.now()}`,
  })
).createSkillCatalog;
const stamp = Date.now();
const skill = async (name) =>
  (
    await graphql(`mutation ($input: CreateSkillInput!) { createSkill(input: $input) { id } }`, {
      input: { workspaceId: WORKSPACE, name: `${name}${stamp}`, catalogId: catalog.id },
    })
  ).createSkill;
await skill('beta');
const alpha = await skill('alpha');
await skill('gamma');
await graphql(`mutation ($id: ID!) { setSkillEnabled(id: $id, enabled: false) { id } }`, { id: alpha.id });

const drawnOrder = () =>
  page.locator('[data-skill-card]').evaluateAll((cards) => cards.map((card) => card.getAttribute('data-skill-card').replace(/\d+$/, '')));
const settles = async (wanted, what) => {
  const until = Date.now() + 10_000;
  let seen = [];
  while (Date.now() < until) {
    seen = await drawnOrder();
    if (JSON.stringify(seen) === JSON.stringify(wanted)) break;
    await page.waitForTimeout(200);
  }
  record(JSON.stringify(seen) === JSON.stringify(wanted), `${what} (${seen.join(', ')})`);
};

try {
  // Start from the list's own order, whatever an earlier visit remembered.
  await page.goto(`${BASE}/workspace/${WORKSPACE}/skills?catalog=${catalog.id}`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.removeItem('orknux.skills.sort-order');
    localStorage.removeItem('orknux.skills.sort-ascending');
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  record(await drawn(page, 'the skills'), 'the skills page opens');
  await page.locator('[data-skill-card]').first().waitFor({ timeout: 20_000 });

  record((await page.locator('#skill-order').count()) === 1, 'the catalog has a sort control');
  await settles(['alpha', 'beta', 'gamma'], 'by name, A to Z, when nothing has been chosen');

  await page.locator('#skill-order').locator('xpath=ancestor::*[contains(@class, "sortRow")][1]').locator('button[aria-label^="Sorted"]').click();
  await settles(['gamma', 'beta', 'alpha'], 'turned round, Z to A');

  await chooseOption(page, '#skill-order', 'ENABLED');
  await settles(['alpha', 'beta', 'gamma'], 'by whether it is on, the one switched off first');

  await chooseOption(page, '#skill-order', 'UPDATED');
  await settles(['alpha', 'gamma', 'beta'], 'by last modified, the newest first when first chosen');

  // Remembered: the next visit draws the order last chosen.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-skill-card]').first().waitFor({ timeout: 20_000 });
  await settles(['alpha', 'gamma', 'beta'], 'and still in that order after a reload');
} finally {
  await page.evaluate(() => {
    localStorage.removeItem('orknux.skills.sort-order');
    localStorage.removeItem('orknux.skills.sort-ascending');
  }).catch(() => {});
  await sweep();
}

await finish(browser);
