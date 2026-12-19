/**
 * Every pick in Add Model's "Choose from..." list fills the boxes again,
 * except what somebody typed.
 *
 * As reported: picking a second model from the provider's list changed the
 * Model ID and nothing else - the name stayed the first pick's - and the grey
 * placeholders were a Claude Sonnet's figures whatever the provider. Now every
 * pick fills the name, and the context window and max output the provider's
 * own listing says (Anthropic's Models API, Google's model list), again; a box
 * somebody typed in is left as typed; and the list puts the chosen Type's
 * models first and marks the rest. Prices are typed by hand: no pick fills one.
 *
 * The provider is on an `.invalid` address, which never resolves, and its
 * listing is answered here as the server would pass it on. The provider and
 * its models are taken away at the end.
 */
import { BASE, WORKSPACE, open, record, finish, chooseOption, optionsOffered } from './suite/harness.mjs';

const PREFIX = 'zzDialogPick';

const { browser, page, graphql } = await open({ viewport: { width: 1500, height: 1100 } });

async function sweep() {
  const { modelProviders } = await graphql(`query($w: ID!) { modelProviders(workspaceId: $w) { id name } }`, { w: WORKSPACE });
  for (const old of modelProviders.filter((one) => one.name.startsWith(PREFIX))) {
    const { models } = await graphql(`query($w: ID!) { models(workspaceId: $w) { id providerId } }`, { w: WORKSPACE });
    for (const model of models.filter((one) => one.providerId === old.id)) {
      await graphql(`mutation($id: ID!) { removeModel(id: $id) }`, { id: model.id }).catch(() => undefined);
    }
    await graphql(`mutation($id: ID!) { removeModelProvider(id: $id) }`, { id: old.id }).catch(() => undefined);
  }
}
await sweep();

const { createModelProvider: provider } = await graphql(
  `mutation($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }`,
  {
    input: {
      workspaceId: WORKSPACE,
      name: `${PREFIX} Anthropic`,
      type: 'ANTHROPIC',
      endpoint: 'https://anthropic.invalid/v1',
      secret: 'sk-ant-check',
    },
  },
);

const value = (id) => page.locator(id).inputValue();

await page.route('**/graphql', async (route) => {
  const body = route.request().postDataJSON() ?? {};
  if (!(body.query ?? '').includes('discoveredModels')) return route.continue();
  const listed = (modelId, kindGuess, contextWindow = null, maxOutput = null) =>
    ({ modelId, added: false, contextWindow, selfHosted: false, maxOutput, kindGuess });
  return route.fulfill({
    json: {
      data: {
        discoveredModels: [
          listed('zz-embedding-001', 'EMBEDDING'),
          listed('claude-sonnet-5-5', null, 1000000, 128000),
          listed('claude-haiku-4-5', null, 200000, 64000),
        ],
      },
    },
  });
});

await page.goto(`${BASE}/workspace/${WORKSPACE}/models`, { waitUntil: 'domcontentloaded' });
await page.getByRole('button', { name: '+ Add Model' }).click({ timeout: 20_000 });
// The open Provider list draws each provider's logo before its name, as the box does for the chosen one.
await page.locator('#model-provider').click();
const providerRows = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('[role="option"]')];
  return { rows: rows.length, marked: rows.filter((row) => row.querySelector('[data-provider-logo]')).length };
});
record(providerRows.rows > 0 && providerRows.marked === providerRows.rows, `every provider in the open list has its logo (${JSON.stringify(providerRows)})`);
await page.keyboard.press('Escape');
await chooseOption(page, '#model-provider', { value: provider.id });
await page.locator('#model-offered').waitFor({ timeout: 15_000 });

/* No other vendor's figures stand in grey in the boxes. */
const placeholders = await page.evaluate(() =>
  ['#model-name', '#model-id', '#model-context', '#model-max-output', '#model-input-cost', '#model-output-cost']
    .map((id) => document.querySelector(id)?.getAttribute('placeholder') ?? ''),
);
record(
  placeholders.every((one) => !/\d|claude|sonnet/i.test(one)),
  `the placeholders name no model and no figure (${placeholders.join(' | ')})`,
);

const offered = await optionsOffered(page, '#model-offered');
const order = offered.filter((one) => one.value !== '').map((one) => one.value);
const embedding = offered.find((one) => one.value === 'zz-embedding-001');
record(
  order.indexOf('zz-embedding-001') > order.indexOf('claude-haiku-4-5') && embedding?.label.includes('Embedding'),
  `chat models come first and the embedding model is marked (${order.join(', ')}; "${embedding?.label}")`,
);

const settle = async (id, wanted) => {
  await page.waitForFunction(
    ([selector, expected]) => document.querySelector(selector)?.value === expected,
    [id, wanted],
    { timeout: 5000 },
  ).catch(() => undefined);
  return value(id);
};

await chooseOption(page, '#model-offered', { value: 'claude-sonnet-5-5' });
record((await settle('#model-context', '1000000')) === '1000000', `the first pick fills the Context Window (${await value('#model-context')})`);
record((await value('#model-max-output')) === '128000', `and Max Output (${await value('#model-max-output')})`);
record((await value('#model-name')) === 'claude-sonnet-5-5', `and the name (${await value('#model-name')})`);
record(
  (await value('#model-input-cost')) === '' && (await value('#model-output-cost')) === '',
  `and no price: prices are typed (${await value('#model-input-cost')} / ${await value('#model-output-cost')})`,
);

await chooseOption(page, '#model-offered', { value: 'claude-haiku-4-5' });
record((await settle('#model-context', '200000')) === '200000', `a second pick changes the Context Window (${await value('#model-context')})`);
record((await value('#model-max-output')) === '64000', `and Max Output (${await value('#model-max-output')})`);
record((await value('#model-name')) === 'claude-haiku-4-5', `and the name follows the pick (${await value('#model-name')})`);
record((await value('#model-id')) === 'claude-haiku-4-5', `and the Model ID (${await value('#model-id')})`);

await page.locator('#model-max-output').fill('32000');
await page.locator('#model-input-cost').fill('1');
await page.locator('#model-name').fill(`${PREFIX} mine`);
await chooseOption(page, '#model-offered', { value: 'claude-sonnet-5-5' });
await settle('#model-context', '1000000');
record((await value('#model-context')) === '1000000', `a third pick fills the Context Window again (${await value('#model-context')})`);
record((await value('#model-max-output')) === '32000', `but a typed Max Output survives it (${await value('#model-max-output')})`);
record((await value('#model-input-cost')) === '1', `and so does a typed Input price (${await value('#model-input-cost')})`);
record((await value('#model-name')) === `${PREFIX} mine`, `and a typed name (${await value('#model-name')})`);

await page.getByRole('button', { name: 'Add Model', exact: true }).click();
await page.waitForTimeout(2000);
const { models } = await graphql(
  `query($w: ID!) { models(workspaceId: $w) { name providerId contextWindow maxOutput inputCostPerMillion } }`,
  { w: WORKSPACE },
);
const added = models.find((one) => one.providerId === provider.id && one.name === `${PREFIX} mine`);
record(
  added !== undefined && added.contextWindow === 1000000 && added.maxOutput === 32000 && added.inputCostPerMillion === 1,
  `the added model holds what the boxes held (${JSON.stringify(added)})`,
);

await sweep();
await finish(browser);
