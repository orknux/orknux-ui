/**
 * An agent offers a connection, and the person fills it in in the chat.
 *
 * An agent that needed a GitHub token used to list five steps across three
 * screens. With connection_offer it puts the connection in front of the person
 * instead: a card with the kind, the name and the address filled in, the
 * credential field empty behind dots with an eye to check what was typed, Test,
 * Create and Dismiss. Create sends what was typed to the server - and only
 * there - and the card then says what became of it. Where the person may not
 * add connections, the card says so and links the Integrations page instead.
 *
 * The offer is canned on its way to the chat page, and so are Test and Create,
 * so no model has to offer anything and nothing is made: the provider, the
 * model, the agent and the chat are this check's own, on a provider at a
 * `.invalid` address that can never answer, and are removed again. Nothing is
 * said into any chat.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const PREFIX = 'zzConnectionOffer';
const stamp = Date.now();
const TYPED = 'github_pat_typed_in_the_card_only';

/** The kinds of connection the loaded plugins bring, as this check says they are. */
const KINDS = [
  {
    id: 'cards/ankiconnect', name: 'ankiconnect', label: 'AnkiConnect', description: null, urlPlaceholder: 'http://localhost:8765',
    defaultUrl: 'http://localhost:8765', guide: '# Setting it up', checks: true, clientCertificate: false,
    fields: [{ name: 'profile', label: 'Profile', description: null, placeholder: null }], pluginKey: 'cards', pluginName: 'Cards',
  },
];

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });

/** The offer as the server would draw it, open, or answered by [chosen]. */
function offerRequest(id, { mayCreate = true, chosen = null, outcome = null, connectionId = null, offer = {} } = {}) {
  return {
    id,
    kind: 'connection.offer',
    askedBy: 'Helper',
    question: 'Helper offers to set up the HTTP endpoint connection GitHub: To read your open pull requests.',
    options: [],
    items: [],
    chosen,
    chosenBy: chosen === null ? null : 'alice',
    chosenAt: chosen === null ? null : new Date().toISOString(),
    outcome,
    createdAt: new Date().toISOString(),
    multiple: false,
    allowsText: false,
    text: null,
    dismissible: true,
    connectionOffer: {
      workspaceId: String(WORKSPACE),
      type: 'HTTP',
      pluginType: null,
      pluginLabel: null,
      name: 'GitHub',
      address: 'https://api.github.com',
      description: 'The repositories this team works in',
      settings: [
        { name: 'authType', value: 'BEARER_TOKEN' },
        { name: 'httpPaths', value: 'true' },
        { name: 'httpMethods', value: 'GET' },
      ],
      headers: [{ name: 'Accept', value: 'application/vnd.github+json' }],
      credentials: ['secret'],
      why: 'To read your open pull requests.',
      how: 'A fine-grained token with **Pull requests: read**.',
      agentId: '1',
      agentName: 'Helper',
      mayCreate,
      mayGrant: true,
      integrationsUrl: `/workspace/${WORKSPACE}/integrations?connection=new&type=HTTP&name=GitHub&url=https%3A%2F%2Fapi.github.com`,
      connectionId,
      ...offer,
    },
  };
}

/* ----------------------------------------------------------- the fixture */

async function sweep() {
  const found = await graphql(
    `query ($w: ID!) {
       modelProviders(workspaceId: $w) { id name }
       workspaceAgents(workspaceId: $w, page: 0, size: 200) { content { id name } }
       chatSessions(workspaceId: $w) { id title }
     }`,
    { w: WORKSPACE },
  );
  for (const old of found.chatSessions.filter((one) => (one.title ?? '').startsWith(PREFIX))) {
    await graphql('mutation($id: ID!) { deleteChat(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  for (const old of found.workspaceAgents.content.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation($id: ID!) { deleteAgent(id: $id) }', { id: old.id }).catch(() => undefined);
  }
  for (const old of found.modelProviders.filter((one) => one.name.startsWith(PREFIX))) {
    await graphql('mutation($id: ID!) { removeModelProvider(id: $id) }', { id: old.id }).catch(() => undefined);
  }
}

let chat = null;
try {
  await sweep();
  const provider = (
    await graphql('mutation ($input: CreateModelProviderInput!) { createModelProvider(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, name: `${PREFIX}Provider${stamp}`, endpoint: 'http://model.invalid', secret: 'sk-scratch' },
    })
  ).createModelProvider;
  const model = (
    await graphql('mutation ($input: CreateModelInput!) { createModel(input: $input) { id } }', {
      input: { providerId: provider.id, name: `${PREFIX}Model${stamp}`, modelId: 'never-called', kind: 'CHAT' },
    })
  ).createModel;
  const agent = (await graphql('mutation ($m: ID!) { createAgentForModel(modelId: $m) { id } }', { m: model.id }))
    .createAgentForModel;
  chat = (
    await graphql('mutation($input: StartChatInput!) { startChat(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, title: `${PREFIX} ${stamp}` },
    })
  ).startChat.id;
  await graphql('mutation($id: ID!, $a: ID!) { chooseChatAgent(id: $id, agentId: $a) { id } }', { id: chat, a: agent.id });

  /* ------------------------------------------------------------ the stub */

  let requests = [offerRequest('998001')];
  let created = null;
  let tested = null;
  await page.route('**/graphql', async (route) => {
    const body = route.request().postDataJSON() ?? {};
    const query = body.query ?? '';
    if (query.includes('sessionRequests')) return route.fulfill({ json: { data: { sessionRequests: requests } } });
    if (query.includes('pluginConnectionTypes')) return route.fulfill({ json: { data: { pluginConnectionTypes: KINDS } } });
    if (query.includes('testNewWorkspaceConnection')) {
      tested = body.variables?.input ?? null;
      return route.fulfill({ json: { data: { testNewWorkspaceConnection: { status: 'CONNECTED', message: 'GitHub answered 200' } } } });
    }
    if (query.includes('createOfferedConnection')) {
      created = body.variables ?? null;
      const answered = offerRequest('998001', {
        chosen: 'created:777',
        outcome: 'Created GitHub - granted to Helper',
        connectionId: '777',
      });
      requests = [answered];
      return route.fulfill({ json: { data: { createOfferedConnection: answered } } });
    }
    // Nothing else is written: a stray mutation here would be the check changing something real.
    if (/^\s*mutation/.test(query) && /sendChatMessage|answerRequest|dismissRequest/.test(query)) {
      return route.fulfill({ json: { data: null, errors: [{ message: 'not in this check' }] } });
    }
    if (!query.includes('llmSessionId')) return route.continue();
    // A chat has a conversation only once something is said in it; this one is given one, so the page asks for its questions.
    const answered = await route.fetch();
    const json = await answered.json();
    const give = (node) => {
      if (Array.isArray(node)) return node.forEach(give);
      if (node === null || typeof node !== 'object') return;
      if (String(node.id) === String(chat) && 'llmSessionId' in node) node.llmSessionId = '998000';
      Object.values(node).forEach(give);
    };
    give(json);
    return route.fulfill({ response: answered, json });
  });

  /* --------------------------------------------------------------- driving */

  await page.goto(`${BASE}/chat/${chat}`, { waitUntil: 'domcontentloaded' });
  const card = page.locator('[data-connection-offer]');
  const shown = await card.waitFor({ timeout: 20_000 }).then(() => true).catch(() => false);
  record(shown, 'the offer is drawn as a card in the chat');

  const nameValue = await card.locator('[data-connection-offer-name]').inputValue().catch(() => '');
  const urlValue = await card.locator('[data-connection-offer-url]').inputValue().catch(() => '');
  record(nameValue === 'GitHub' && urlValue === 'https://api.github.com', `filled in with the proposal (${nameValue}, ${urlValue})`);
  record(
    /Pull requests: read/.test(await card.locator('[data-connection-offer-how]').innerText().catch(() => '')),
    'with how to get the credential',
  );

  const boxed = await card.locator('[data-connection-offer-form] input[id], [data-connection-offer-form] select').evaluateAll((all) =>
    all.filter((one) => one.type !== 'checkbox').map((one) => {
      const drawn = (node) => parseFloat(getComputedStyle(node).borderTopWidth) > 0 && node.getBoundingClientRect().height >= 30;
      return [one.id, drawn(one) || drawn(one.parentElement)];
    }),
  );
  record(boxed.length >= 4 && boxed.every(([, box]) => box), `every field is drawn as a box to type in (${boxed.filter(([, box]) => !box).map(([id]) => id).join(', ') || 'all'})`);

  const create = card.locator('[data-connection-offer-create]');
  record(await create.isDisabled().catch(() => false), 'Create waits for the credential');

  const secret = card.locator('[data-connection-offer-secret="secret"] input').first();
  await secret.fill(TYPED);
  record((await secret.getAttribute('type')) === 'password', 'what is typed is behind dots');
  const eye = card.locator('[data-connection-offer-secret="secret"] button[aria-pressed]');
  record((await eye.count()) === 1, 'the credential has an eye to check it');
  await eye.click().catch(() => undefined);
  record((await secret.getAttribute('type')) === 'text', 'the eye shows what was typed');
  await eye.click().catch(() => undefined);
  record((await secret.getAttribute('type')) === 'password', 'and hides it again');

  await card.locator('[data-connection-offer-test]').click();
  const passed = await card.locator('[data-connection-offer-tested="CONNECTED"]').waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
  record(passed && tested?.secret === TYPED && tested?.url === 'https://api.github.com', 'Test checks the connection as filled in');

  record(!(await create.isDisabled()), 'Create is offered once the credential is in');
  await create.click();
  const outcome = card.locator('[data-interaction-outcome]');
  const answered = await outcome.waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
  record(
    created?.id === '998001' &&
      created?.input?.secret === TYPED &&
      created?.input?.name === 'GitHub' &&
      created?.input?.type === 'HTTP' &&
      created?.input?.authType === 'BEARER_TOKEN' &&
      String(created?.input?.workspaceId) === String(WORKSPACE),
    `Create sends the connection as filled in (${JSON.stringify({ ...created?.input, secret: created?.input?.secret === TYPED ? 'typed' : created?.input?.secret })})`,
  );
  const said = await outcome.innerText().catch(() => '');
  record(answered && /Created GitHub/.test(said) && (await card.locator('[data-connection-offer-made]').count()) === 1, `then the card says what became of it (${said})`);
  record((await card.locator('[data-connection-offer-form]').count()) === 0, 'and the form is gone');

  // A plugin's own kind: named as the plugin names it, with its fields, and created as that kind rather than as plain HTTP.
  created = null;
  const plugin = {
    pluginType: 'cards/ankiconnect', pluginLabel: 'AnkiConnect', name: 'Anki', address: null, headers: [], credentials: [],
    settings: [{ name: 'authType', value: 'NONE' }, { name: 'profile', value: 'Home' }], how: null,
  };
  requests = [offerRequest('998003', { offer: plugin })];
  await page.reload({ waitUntil: 'domcontentloaded' });
  const ankiCard = page.locator('[data-connection-offer]');
  const field = ankiCard.locator('[data-plugin-field="profile"] input');
  await field.waitFor({ timeout: 20_000 }).catch(() => undefined);
  record(/a connection \(AnkiConnect\)/.test(await ankiCard.locator('[data-connection-offer-why]').innerText().catch(() => '')), 'a plugin\'s kind is called what the plugin calls it');
  record((await field.inputValue({ timeout: 2_000 }).catch(() => '')) === 'Home', 'its own field is there, filled in with the proposal');
  const ankiCreate = ankiCard.locator('[data-connection-offer-create]');
  record(!(await ankiCreate.isDisabled({ timeout: 2_000 }).catch(() => true)), 'and it has an address of its own, so none has to be typed');
  await ankiCreate.click({ timeout: 2_000 }).catch(() => undefined);
  await ankiCard.locator('[data-interaction-outcome]').waitFor({ timeout: 10_000 }).catch(() => undefined);
  record(
    created?.input?.pluginType === 'cards/ankiconnect' && created?.input?.pluginFields?.[0]?.value === 'Home',
    `Create sends the plugin's kind and its field (${created?.input?.pluginType}, ${JSON.stringify(created?.input?.pluginFields)})`,
  );
  requests = [offerRequest('998004', { offer: { ...plugin, pluginType: 'gone/kind', pluginLabel: 'Gone' } })];
  await page.reload({ waitUntil: 'domcontentloaded' });
  await ankiCard.locator('[data-connection-offer-kind-gone]').waitFor({ timeout: 20_000 }).catch(() => undefined);
  record(
    (await ankiCard.locator('[data-connection-offer-kind-gone]').count()) === 1 && (await ankiCreate.isDisabled({ timeout: 2_000 }).catch(() => false)),
    'a kind no plugin has any more is said, and cannot be created',
  );

  // Somebody who may not add connections: told so, sent to the Integrations page, and offered Dismiss alone.
  requests = [offerRequest('998002', { mayCreate: false })];
  await page.reload({ waitUntil: 'domcontentloaded' });
  const refusedCard = page.locator('[data-connection-offer]');
  await refusedCard.waitFor({ timeout: 20_000 }).catch(() => undefined);
  record((await refusedCard.locator('[data-connection-offer-refused]').count()) === 1, 'without the right to add one, the card says so');
  record((await refusedCard.locator('[data-connection-offer-form]').count()) === 0, 'and draws no form');
  const link = await refusedCard.locator('[data-connection-offer-refused] a').getAttribute('href').catch(() => null);
  record((link ?? '').includes(`/workspace/${WORKSPACE}/integrations?connection=new`), `but links the Integrations page, filled in (${link})`);
} finally {
  await sweep().catch(() => undefined);
}

await finish(browser);
