/**
 * A person's own MCP servers (Orknux Personal) are on the Integrations page, in
 * a "Private MCP Servers" card drawn as the workspace's MCP Servers card is -
 * the same card, the same table - and no longer as a bare select on
 * Preferences. Adding one opens a dialog whose credential field has its eye.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1400, height: 1000 } });

/*
 * First with nothing to add - no server approved and none allowed by address,
 * as a fresh installation is: + Add Server is switched off, and resting
 * on it says why. Only where the installation is in that state.
 */
{
  const approvedNow = await graphql('query { approvedMcpServers { id } }').then((d) => d.approvedMcpServers.length).catch(() => -1);
  const anyNow = await graphql('query { personalMcpAnyServerAllowed }').then((d) => d.personalMcpAnyServerAllowed).catch(() => null);
  if (approvedNow === 0 && anyNow === false) {
    await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations`, { waitUntil: 'domcontentloaded' });
    const add = page.locator('[data-testid="private-mcp-add"]');
    await add.waitFor({ timeout: 20_000 });
    record(await add.isDisabled(), 'with nothing approved, + Add Server is switched off');
    const look = await add.evaluate((button) => Number(getComputedStyle(button).opacity));
    record(look < 0.8, `and drawn so (opacity ${look})`);
    // Resting on it says why: the hint is the application's own, beside the pointer.
    const box = await page.locator('[data-testid="private-mcp-add-hold"]').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2);
    const said = await page.getByText('No server can be added yet', { exact: false }).first()
      .waitFor({ timeout: 3_000 }).then(() => true, () => false);
    record(said, 'and resting on it says why, and where it is changed');
  } else {
    console.log(`NOTE: ${approvedNow} approved, any allowed ${anyNow}: the nothing-to-add case is not this installation's`);
  }
}

// One approved server of the check's own, so the dialog has something to offer; deleted at the end.
const made = await graphql(
  'mutation ($i: ApprovedMcpServerInput!) { createApprovedMcpServer(input: $i) { id } }',
  { i: { name: `Check wiki ${Date.now()}`, address: 'https://wiki.example.invalid/mcp', description: null, authType: 'BEARER_TOKEN' } },
).catch(() => null);

try {
  await page.goto(`${BASE}/workspace/${WORKSPACE}/integrations`, { waitUntil: 'domcontentloaded' });
  await page.locator('#mcp-servers').waitFor({ timeout: 20_000 });

  const card = page.locator('[data-testid="private-mcp-servers"]');
  const there = await card.waitFor({ timeout: 5_000 }).then(() => true, () => false);
  record(there, 'Integrations has a Private MCP Servers card');
  if (there) {
    const title = await card.locator('h2').first().innerText();
    record(title === 'Private MCP Servers', `titled so (${title})`);
    // Drawn as the MCP Servers card is: the same card class, and a table header with the same columns.
    const mcp = page.locator('section', { has: page.locator('#mcp-servers') });
    const sameCard = (await card.getAttribute('class')) === (await mcp.getAttribute('class'));
    const headerOf = (section) => section.locator('span', { hasText: /^Actions$/ }).first().locator('xpath=..');
    const ours = await headerOf(card).locator(':scope > *').count();
    const theirs = await headerOf(mcp).locator(':scope > *').count();
    record(sameCard && ours === theirs && ours > 0, `the same card and table as MCP Servers (${ours} columns to ${theirs})`);
    const order = await page.evaluate(() => {
      const a = document.getElementById('mcp-servers');
      const b = document.getElementById('private-mcp-servers');
      return a !== null && b !== null && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    });
    record(order, 'it comes after MCP Servers');

    await card.locator('[data-testid="private-mcp-add"]').click();
    const dialog = page.locator('[data-testid="private-mcp-dialog"]');
    const opened = await dialog.waitFor({ timeout: 5_000 }).then(() => true, () => false);
    record(opened, '+ Add Server opens a dialog');
    if (opened) {
      const secret = dialog.locator('[data-testid="private-mcp-secret"]');
      const hidden = (await secret.getAttribute('type')) === 'password';
      await secret.fill('not-a-real-token');
      await dialog.locator('button[aria-pressed]').first().click();
      const shown = (await secret.getAttribute('type')) === 'text';
      record(hidden && shown, 'its credential is hidden, and the eye shows it');
      await dialog.getByRole('button', { name: 'Cancel' }).click();
    }
  }

  await page.goto(`${BASE}/preferences`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-testid="preferences-slack"]').waitFor({ timeout: 20_000 }).catch(() => undefined);
  record((await page.locator('[data-testid="my-mcp-servers"]').count()) === 0, 'Preferences no longer has its own MCP servers card');
} finally {
  if (made?.createApprovedMcpServer?.id) {
    await graphql('mutation ($id: ID!) { deleteApprovedMcpServer(id: $id) }', { id: made.createApprovedMcpServer.id }).catch(() => {});
  }
}

await browser.close();
finish();
