/**
 * Every list that holds one kind of thing can duplicate a row: agents, model
 * providers, models, MCP servers, actions, triggers, conditions, objects, skills, tools, memories and
 * the remote boxes on Admin -> Boxes.
 *
 * One scratch thing of each, made here and named to sort first, so its row is
 * on the first page whatever the list's order. In capitals: SQLite orders a name
 * by its bytes, so a lowercase `aaa` sorts after every capital, and on a full
 * page the original was the last row and its copy the first of the next page. Pressing its Duplicate button
 * has to leave a second one in the workspace, under the next free name, and
 * draw it on the list. Everything made is deleted, copies included.
 */
import { BASE, WORKSPACE, open, record, drawn, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1500, height: 1100 } });
const W = WORKSPACE;
const q = (doc, vars = {}) => graphql(doc, { w: W, ...vars });
const listed = (field) => async () =>
  (await q(`query($w: ID!) { ${field}(workspaceId: $w, page: 0, size: 500) { content { id name } } }`))[field].content;

const lists = [
  {
    kind: 'agents', path: 'agents', name: 'AAA dup agent', names: listed('workspaceAgents'),
    make: (n) => q(`mutation($w: ID!, $n: String!) { createAgent(input: { workspaceId: $w, name: $n, type: LLM }) { id } }`, { n }),
    remove: (id) => q(`mutation($id: ID!) { deleteAgent(id: $id) }`, { id }),
  },
  {
    kind: 'actions', path: 'actions', name: 'AAA dup action', names: listed('workspaceActions'),
    make: (n) => q(`mutation($w: ID!, $n: String!) { createAction(input: { workspaceId: $w, name: $n, type: WAIT, subtype: TIME, durationSeconds: 60 }) { id } }`, { n }),
    remove: (id) => q(`mutation($id: ID!) { deleteAction(id: $id) }`, { id }),
  },
  {
    kind: 'triggers', path: 'triggers', name: 'AAA dup trigger', names: listed('workspaceTriggers'),
    make: (n) => q(`mutation($w: ID!, $n: String!) { createTrigger(input: { workspaceId: $w, name: $n, type: SCHEDULED, cron: "0 2 * * *" }) { id } }`, { n }),
    remove: (id) => q(`mutation($id: ID!) { deleteTrigger(id: $id) }`, { id }),
  },
  {
    kind: 'conditions', path: 'conditions', name: 'AAA dup condition', names: listed('workspaceConditions'),
    make: (n) => q(`mutation($w: ID!, $n: String!) { createCondition(input: { workspaceId: $w, name: $n, type: SLACK, property: MESSAGE_AUTHOR, check: IN_LIST, values: ["a@example.com"] }) { id } }`, { n }),
    remove: (id) => q(`mutation($id: ID!) { deleteCondition(id: $id) }`, { id }),
  },
  {
    kind: 'objects', path: 'objects', name: 'AaaDupObject', names: listed('workspaceObjects'),
    make: (n) => q(`mutation($w: ID!, $n: String!) { createObject(input: { workspaceId: $w, name: $n }) { id } }`, { n }),
    remove: (id) => q(`mutation($id: ID!) { deleteObject(id: $id) }`, { id }),
  },
  {
    kind: 'tools', path: 'tools', name: 'AAA_dup_tool', names: listed('workspaceTools'),
    make: (n) => q(`mutation($w: ID!, $n: String!) { createTool(input: { workspaceId: $w, name: $n }) { id } }`, { n }),
    remove: (id) => q(`mutation($id: ID!) { deleteTool(id: $id) }`, { id }),
  },
  {
    kind: 'skills', path: 'skills', name: 'AAA dup skill', names: listed('workspaceSkills'),
    at: async () => {
      const { workspaceSkills } = await q('query($w: ID!) { workspaceSkills(workspaceId: $w, size: 200) { content { name catalogId } } }');
      return `?catalog=${workspaceSkills.content.find((one) => one.name === 'AAA dup skill')?.catalogId ?? ''}`;
    },
    make: (n) => q(`mutation($w: ID!, $n: String!) { createSkill(input: { workspaceId: $w, name: $n }) { id } }`, { n }),
    remove: (id) => q(`mutation($id: ID!) { deleteSkill(id: $id) }`, { id }),
  },
];

/** Letters only, so `AAA_dup_tool_2` and `AAA dup agent (2)` both read as the scratch one's family. */
const family = (name) => name.toLowerCase().replace(/[^a-z]/g, '');

async function sweep(list) {
  const held = await list.names().catch(() => []);
  for (const one of held.filter((row) => family(row.name).startsWith(family(list.name)))) {
    await list.remove(one.id).catch(() => undefined);
  }
}

for (const list of lists) {
  await sweep(list);
  const made = await list.make(list.name).then(() => true).catch((cause) => {
    record(false, `${list.kind}: making the scratch one (${String(cause).slice(0, 140)})`);
    return false;
  });
  if (!made) continue;

  // A list in catalogs opens on one of them; [at] says which holds the scratch one.
  await page.goto(`${BASE}/workspace/${W}/${list.path}${list.at === undefined ? '' : await list.at()}`, { waitUntil: 'domcontentloaded' });
  await drawn(page, `the ${list.kind} list`);
  const button = page.locator(`[data-duplicate="${list.name}"]`).first();
  const there = await button.waitFor({ timeout: 20_000 }).then(() => true).catch(() => false);
  record(there, `${list.kind}: its row has a Duplicate button`);
  if (!there) {
    await sweep(list);
    continue;
  }
  await button.click();
  await page.waitForTimeout(1500);
  const after = (await list.names()).map((row) => row.name);
  const copies = after.filter((name) => name !== list.name && family(name).startsWith(family(list.name)));
  record(copies.length === 1, `${list.kind}: a second one exists (${copies.join(', ') || 'none'})`);
  if (copies.length === 1) {
    record(
      await page.locator(`[data-duplicate="${copies[0]}"]`).first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false),
      `${list.kind}: and it is drawn on the list`,
    );
  }
  await sweep(list);
}

/* ------------------------------------------ a model, and a memory, too */

const provider = (await q(`mutation($w: ID!) { createModelProvider(input: { workspaceId: $w, name: "aaa dup provider", endpoint: "https://example.invalid/v1" }) { id } }`)).createModelProvider;
await graphql(`mutation($p: ID!) { createModel(input: { providerId: $p, name: "aaa dup model", modelId: "stub", kind: CHAT }) { id } }`, { p: provider.id });
await page.goto(`${BASE}/workspace/${W}/models`, { waitUntil: 'domcontentloaded' });
await drawn(page, 'the models list');
const modelButton = page.locator('[data-duplicate="aaa dup model"]').first();
if (record(await modelButton.waitFor({ timeout: 20_000 }).then(() => true).catch(() => false), 'models: its row has a Duplicate button')) {
  await modelButton.click();
  record(
    await page.locator('[data-duplicate="aaa dup model (copy)"]').first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false),
    'models: the copy is drawn as "(copy)"',
  );
}
/* A provider's row copies the provider alone: its models stay with the original. */
const providerButton = page.locator('[data-duplicate="aaa dup provider"]').first();
if (record(await providerButton.waitFor({ timeout: 20_000 }).then(() => true).catch(() => false), 'providers: its row has a Duplicate button')) {
  await providerButton.click();
  record(
    await page.locator('[data-duplicate="aaa dup provider (copy)"]').first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false),
    'providers: the copy is drawn as "(copy)"',
  );
  const held = (await q(`query($w: ID!) { modelProviders(workspaceId: $w) { id name } }`)).modelProviders;
  const copy = held.find((one) => one.name === 'aaa dup provider (copy)');
  const carried = copy === undefined ? [] : (await q(`query($w: ID!) { models(workspaceId: $w) { name providerId } }`)).models
    .filter((one) => one.providerId === copy.id).map((one) => one.name);
  record(carried.length === 0, `providers: the copy comes without its models (${carried.join(', ') || 'none'})`);
  if (copy !== undefined) await graphql(`mutation($id: ID!) { removeModelProvider(id: $id) }`, { id: copy.id }).catch(() => undefined);
}
await graphql(`mutation($id: ID!) { removeModelProvider(id: $id) }`, { id: provider.id }).catch(() => undefined);

/* An MCP server's row copies it with its credential: the same server elsewhere is an address away. */
const mcpServers = async () => (await q(`query($w: ID!) { mcpServers(workspaceId: $w) { id name address secretSet } }`)).mcpServers;
for (const old of (await mcpServers()).filter((one) => one.name.startsWith('AAA dup server'))) {
  await graphql(`mutation($id: ID!) { removeMcpServer(id: $id) }`, { id: old.id }).catch(() => undefined);
}
await q(`mutation($w: ID!) { createMcpServer(input: { workspaceId: $w, name: "AAA dup server", address: "https://mcp.example.invalid/mcp", authType: BEARER_TOKEN, secret: "tok-dup" }) { id } }`);
await page.goto(`${BASE}/workspace/${W}/integrations`, { waitUntil: 'domcontentloaded' });
await drawn(page, 'the integrations page');
const serverButton = page.locator('[data-duplicate="AAA dup server"]').first();
if (record(await serverButton.waitFor({ timeout: 20_000 }).then(() => true).catch(() => false), 'MCP servers: its row has a Duplicate button')) {
  await serverButton.click();
  record(
    await page.locator('[data-duplicate="AAA dup server (copy)"]').first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false),
    'MCP servers: the copy is drawn as "(copy)"',
  );
  record(page.url().endsWith('/integrations'), `MCP servers: pressing it copies rather than also opening the row (${page.url()})`);
  const copy = (await mcpServers()).find((one) => one.name === 'AAA dup server (copy)');
  record(copy?.address === 'https://mcp.example.invalid/mcp' && copy?.secretSet === true, `MCP servers: the copy keeps the address and the token (${JSON.stringify(copy)})`);
}
for (const made of (await mcpServers()).filter((one) => one.name.startsWith('AAA dup server'))) {
  await graphql(`mutation($id: ID!) { removeMcpServer(id: $id) }`, { id: made.id }).catch(() => undefined);
}

/*
 * A new catalog is granted to the workspace's agents by default, and one that is
 * granted refuses to be deleted, so the grants go first. Without this the delete
 * was refused in silence and the name was taken for every run after.
 */
const dropCatalog = async (one) => {
  const { workspaceAgents } = await q(`query($w: ID!) { workspaceAgents(workspaceId: $w, page: 0, size: 200) { content { id name description systemPrompt modelId icon memoryShare maxRounds memoryCatalogs } } }`);
  for (const agent of workspaceAgents.content.filter((held) => held.memoryCatalogs.includes(one.name))) {
    // A save is the whole form: what it leaves out of these six is cleared, the model included.
    const { id, memoryCatalogs, ...rest } = agent;
    await graphql(`mutation($id: ID!, $input: UpdateAgentInput!) { updateAgent(id: $id, input: $input) { id } }`, {
      id,
      input: { ...rest, memoryCatalogs: memoryCatalogs.filter((name) => name !== one.name) },
    });
  }
  await graphql(`mutation($id: ID!) { deleteMemoryCatalog(id: $id) }`, { id: one.id });
};
for (const old of (await q(`query($w: ID!) { memoryCatalogs(workspaceId: $w) { id name } }`)).memoryCatalogs.filter((one) => one.name === 'aaa dup memories')) {
  await dropCatalog(old);
}
const modelsHeld = async () => (await q(`query($w: ID!) { workspaceAgents(workspaceId: $w, page: 0, size: 200) { content { name modelId } } }`)).workspaceAgents.content.filter((agent) => agent.modelId !== null).map((agent) => agent.name).sort().join();
const modelsBefore = await modelsHeld();
const catalog = (await q(`mutation($w: ID!) { createMemoryCatalog(workspaceId: $w, name: "aaa dup memories") { id name } }`)).createMemoryCatalog;
await graphql(`mutation($c: ID!) { createMemory(input: { catalogId: $c, title: "aaa dup memory", content: "Remember this." }) { id } }`, { c: catalog.id });
// Opened on its own catalog: which one the page shows first depends on what else the workspace holds.
await page.goto(`${BASE}/workspace/${W}/memory?catalog=${catalog.id}`, { waitUntil: 'domcontentloaded' });
await drawn(page, 'the memory page');
const memoryButton = page.locator('[data-duplicate="aaa dup memory"]').first();
if (record(await memoryButton.waitFor({ timeout: 20_000 }).then(() => true).catch(() => false), 'memories: its card has a Duplicate button')) {
  await memoryButton.click();
  record(
    await page.locator('[data-duplicate="aaa dup memory (copy)"]').first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false),
    'memories: the copy is drawn as "(copy)"',
  );
}
await dropCatalog(catalog);
record(!(await q(`query($w: ID!) { memoryCatalogs(workspaceId: $w) { name } }`)).memoryCatalogs.some((one) => one.name === catalog.name), 'memories: and the scratch catalog is gone again');
record((await modelsHeld()) === modelsBefore, 'memories: and taking its grants back left every agent its model');

/* A remote box's row copies it, address, label and token; the local box has no Duplicate, there being one. */
const boxesHeld = async () => (await graphql('query { boxes { id name kind label address hasToken } }')).boxes;
for (const old of (await boxesHeld()).filter((one) => one.name.startsWith('AAA dup box'))) {
  await graphql('mutation($id: ID!) { deleteBox(id: $id) }', { id: old.id }).catch(() => undefined);
}
await graphql('mutation { createBox(input: { name: "AAA dup box", label: "dup-check", address: "http://box.example.invalid:8787", token: "tok-box" }) { id } }');
await page.goto(`${BASE}/admin/boxes`, { waitUntil: 'domcontentloaded' });
await drawn(page, 'the boxes list');
const boxButton = page.locator('[data-duplicate="AAA dup box"]').first();
if (record(await boxButton.waitFor({ timeout: 20_000 }).then(() => true).catch(() => false), 'boxes: a remote box\'s row has a Duplicate button')) {
  await boxButton.click();
  record(
    await page.locator('[data-duplicate="AAA dup box (copy)"]').first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false),
    'boxes: the copy is drawn as "(copy)"',
  );
  const copy = (await boxesHeld()).find((one) => one.name === 'AAA dup box (copy)');
  record(
    copy?.address === 'http://box.example.invalid:8787' && copy?.label === 'dup-check' && copy?.hasToken === true,
    `boxes: the copy keeps the address, the label and the token (${JSON.stringify(copy)})`,
  );
  record(page.url().endsWith('/admin/boxes'), `boxes: pressing it copies rather than opening the box (${page.url()})`);
  const localRow = page.locator('[data-box-kind="LOCAL"]');
  if ((await localRow.count()) > 0) {
    record((await localRow.locator('[data-duplicate]').count()) === 0, 'boxes: the local box has no Duplicate');
  }
}
for (const made of (await boxesHeld()).filter((one) => one.name.startsWith('AAA dup box'))) {
  await graphql('mutation($id: ID!) { deleteBox(id: $id) }', { id: made.id }).catch(() => undefined);
}

await finish(browser);
