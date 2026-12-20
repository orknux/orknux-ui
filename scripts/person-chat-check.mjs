/**
 * Person-to-person chats: a new chat's answerer picker offers the workspace's
 * people beside its agents, and choosing one opens a direct conversation with
 * them, listed among Chats.
 *
 * - The picker's rows each say what they are: Agent, Person, or Claude Code.
 * - Its search finds a person by name or username, as it finds an agent.
 * - Choosing a person opens a direct conversation titled with their name,
 *   listed under Chats - not under Channels - with their face and no agent chip,
 *   and the empty chat the picker was opened in is not left behind.
 * - The other person has it under their Chats too, with the first person's name,
 *   and what is sent reaches their open page without a reload.
 * - Choosing them again reopens the same conversation rather than a second one.
 *
 * No model. The second person is an internal user the check makes for itself
 * and leaves with no role and a password nobody knows.
 */
import { BASE, USER, WORKSPACE, open, record, finish, shot } from './suite/harness.mjs';

const MATE = 'zzpersonmate';
const MATE_NAME = 'Person Mate';
const MATE_PASSWORD = `zz-${crypto.randomUUID()}`;
const stamp = Date.now();

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });

let mateId;
let other;

async function makeMate() {
  const roles = (await graphql('{ roles { id builtin } }')).roles.filter((one) => one.builtin).map((one) => one.id);
  const held = (await graphql('query ($s: String) { users(search: $s) { id username } }', { s: MATE })).users.find((one) => one.username === MATE);
  if (held !== undefined) {
    mateId = held.id;
    await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', {
      id: mateId,
      input: { displayName: MATE_NAME, roleIds: roles },
    });
  } else {
    mateId = (
      await graphql('mutation ($input: UserInput!) { createUser(input: $input) { id } }', {
        input: { username: MATE, displayName: MATE_NAME, roleIds: roles },
      })
    ).createUser.id;
  }
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: mateId, p: MATE_PASSWORD });
}

async function disarm() {
  if (mateId === undefined) return;
  await graphql('mutation ($id: ID!, $input: UserInput!) { updateUser(id: $id, input: $input) { id } }', {
    id: mateId,
    input: { displayName: MATE_NAME, roleIds: [] },
  }).catch(() => undefined);
  await graphql('mutation ($id: ID!, $p: String!) { setUserPassword(id: $id, password: $p) { id } }', { id: mateId, p: `zz-${crypto.randomUUID()}` }).catch(
    () => undefined,
  );
}

const chatCount = async () => (await graphql('query ($w: ID!) { chatSessions(workspaceId: $w) { id } }', { w: WORKSPACE })).chatSessions.length;

/** + New, then the answerer picker open on the chat it made. */
async function openPicker() {
  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="new-chat-button"]:not([disabled])', { timeout: 25_000 });
  const before = page.url();
  await page.click('[data-testid="new-chat-button"]');
  await page.waitForURL((url) => url.toString() !== before && /\/chat\/[^/]+$/.test(url.pathname) && !url.pathname.includes('/group/'), { timeout: 15_000 }).catch(() => undefined);
  await page.waitForSelector('[data-testid="chat-picker"]', { state: 'visible', timeout: 15_000 });
  await page.click('[data-testid="chat-picker"]');
  await page.waitForTimeout(600);
}

try {
  await makeMate();
  const me = (await graphql('query ($s: String) { users(search: $s) { username displayName } }', { s: USER })).users.find((one) => one.username === USER);
  const myName = me?.displayName || USER;

  /* ---------------------------------------------------- the picker says what each row is */

  const chatsBefore = await chatCount();
  await openPicker();
  const person = page.locator(`[data-picker-entry="person:${MATE}"]`);
  const personText = (await person.innerText().catch(() => '')).replace(/\s+/g, ' ');
  record(personText.includes(MATE_NAME) && /Person|Osoba/.test(personText), `the picker lists the workspace's people, a row saying Person ("${personText}")`);
  /*
   * Since 1.7.0 the workspace's chat models are offered too, as `model:<id>`
   * rows tagged Model; an agent's row is the one keyed by its bare id.
   */
  const tagsOf = (prefix) =>
    page.evaluate((prefix) =>
      [...document.querySelectorAll('[data-picker-entry]')]
        .filter((one) => (prefix === '' ? /^\d+$/.test(one.getAttribute('data-picker-entry')) : one.getAttribute('data-picker-entry').startsWith(prefix)))
        .map((one) => one.querySelector('[data-kind-tag]')?.getAttribute('data-kind-tag') ?? null), prefix);
  const agentRows = await tagsOf('');
  record(agentRows.length > 0 && agentRows.every((one) => one === 'AGENT'), `and every agent's row says Agent (${JSON.stringify(agentRows)})`);
  const modelRows = await tagsOf('model:');
  record(modelRows.every((one) => one === 'MODEL'), `and every model's row says Model (${JSON.stringify(modelRows)})`);
  const order = await page.evaluate(() => [...document.querySelectorAll('[data-picker-entry]')].map((one) => one.getAttribute('data-picker-entry').startsWith('person:')));
  record(order.indexOf(true) > order.lastIndexOf(false), 'agents first, then people');
  const self = await page.locator(`[data-picker-entry="person:${USER}"]`).count();
  record(self === 0, 'and not whoever is signed in');
  await page.screenshot({ path: shot('person-chat-picker.png') });

  await page.fill('[aria-label="Search models"]', MATE.slice(0, 8));
  await page.waitForTimeout(300);
  const found = await page.evaluate(() => [...document.querySelectorAll('[data-picker-entry]')].map((one) => one.getAttribute('data-picker-entry')));
  record(found.includes(`person:${MATE}`) && found.every((one) => one.startsWith('person:')), `the search finds people by username, and narrows the agents away (${JSON.stringify(found)})`);

  /* ---------------------------------------------------- choosing a person */

  await page.click(`[data-picker-entry="person:${MATE}"]`);
  await page.waitForURL(/\/chat\/group\/\d+/, { timeout: 15_000 });
  const directId = /\/chat\/group\/(\d+)/.exec(page.url())[1];
  await page.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 15_000 });
  const title = (await page.locator('[data-testid="group-chat-title"]').textContent())?.trim();
  record(title === MATE_NAME, `choosing them opens a conversation titled with their name ("${title}")`);
  const headerFaces = await page.evaluate(() => [...document.querySelectorAll('[data-testid="group-chat-faces"] > span')].map((one) => one.textContent?.trim()));
  record(headerFaces.length === 1 && headerFaces[0] === 'PM', `the header shows their face alone (${JSON.stringify(headerFaces)})`);

  const row = page.locator(`[data-testid="direct-chat-row"][data-group-id="${directId}"]`);
  await row.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined);
  const faces = await row.evaluate((one) => [...one.querySelectorAll('[data-face]')].map((face) => face.getAttribute('data-face'))).catch(() => []);
  record(faces.length === 1 && faces[0] === 'person', `it is listed under Chats with their face and no agent chip (${JSON.stringify(faces)})`);
  const inChannels = await page.locator(`[data-testid="group-chat-list"] [data-group-id="${directId}"]`).count();
  record(inChannels === 0, 'and not under Channels');
  const chatsAfter = await chatCount();
  record(chatsAfter === chatsBefore, `the empty chat the picker was opened in is not left behind (${chatsBefore} chats before, ${chatsAfter} after)`);
  await page.screenshot({ path: shot('person-chat-open.png') });

  /* ---------------------------------------------------- the other person, live */

  other = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    storageState: { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: [{ name: 'orknux.lastWorkspace', value: WORKSPACE }] }] },
  });
  const signedIn = await other.request.post(`${BASE}/api/session`, { data: { username: MATE, password: MATE_PASSWORD } });
  record(signedIn.ok(), `the other person signs in (${signedIn.status()})`);
  const matePage = await other.newPage();
  await matePage.goto(`${BASE}/chat/group/${directId}`, { waitUntil: 'domcontentloaded' });
  await matePage.waitForSelector('[data-testid="group-chat-input"]', { state: 'visible', timeout: 25_000 });
  await matePage.waitForTimeout(1500);
  const mateTitle = (await matePage.locator('[data-testid="group-chat-title"]').textContent())?.trim();
  record(mateTitle === myName, `for them it is titled with the first person's name ("${mateTitle}")`);
  const mateRow = matePage.locator(`[data-testid="direct-chat-row"][data-group-id="${directId}"]`);
  const mateListed = await mateRow.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false);
  record(mateListed && (await mateRow.innerText()).includes(myName), 'and listed under their Chats');

  const said = `Hello from the person check ${stamp}`;
  await page.fill('[data-testid="group-chat-input"]', said);
  await page.keyboard.press('Enter');
  const heard = await matePage
    .waitForSelector(`[data-testid="group-chat-message"]:has-text("${said}")`, { timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  record(heard, "what is sent reaches the other person's page without a reload");
  await matePage.screenshot({ path: shot('person-chat-other.png') });

  /* ---------------------------------------------------- choosing them again */

  await openPicker();
  await page.click(`[data-picker-entry="person:${MATE}"]`);
  await page.waitForURL(/\/chat\/group\/\d+/, { timeout: 15_000 });
  const again = /\/chat\/group\/(\d+)/.exec(page.url())[1];
  record(again === directId, `choosing them again reopens the same conversation (${directId}, then ${again})`);
  const rows = await page.locator('[data-testid="direct-chat-row"]', { hasText: MATE_NAME }).count();
  record(rows === 1, `and the Chats list has it once (${rows})`);
  record((await chatCount()) === chatsBefore, 'with no empty chat left behind this time either');
} catch (error) {
  record(false, `the check could not go on: ${error instanceof Error ? error.message.split('\n')[0] : error}`);
} finally {
  await disarm();
  await other?.close().catch(() => undefined);
  await finish(browser);
}
