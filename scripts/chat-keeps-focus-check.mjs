/**
 * Clicking in a chat leaves the caret in the message box.
 *
 * "If I click something in chat (like accept request) I don't want to lose
 * chat focus": a person halfway through a sentence pressed Accept on an
 * agent's request, or copied an answer, and the next thing they typed went
 * nowhere - the button had taken focus from the composer. A button pressed in
 * the conversation now leaves focus where it was; a field in the conversation
 * a person types into still takes it, as it must.
 *
 * Its own chat, on a model at a .invalid address that is never called: the
 * history, the requests and the answer to Accept are canned on their way to
 * the page, and nothing is sent. Everything made is removed again.
 */
import { BASE, WORKSPACE, open, record, finish } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 1000 } });
const PREFIX = 'zz keeps focus ';
const stamp = Date.now();
const TYPED = 'half a sentence';
const at = (secondsAgo) => new Date(Date.now() - secondsAgo * 1000).toISOString();

/** A grant request still waiting, as the server words one: Accept and Refuse, with what it would give. */
function grantRequest(overrides = {}) {
  return {
    id: '997001',
    kind: 'agent.tools',
    askedBy: 'Helper',
    question: 'Helper asks to be given these 2 grants for good: to split the review',
    options: [
      { id: 'accept', label: 'Accept', style: 'primary', description: null },
      { id: 'refuse', label: 'Refuse', style: 'danger', description: null },
    ],
    items: [
      { name: 'model:Writer', kind: 'model for subagents', description: 'Writer on Local' },
      { name: 'agent:Reviewer', kind: 'agent to ask', description: 'Reads diffs.' },
    ],
    multiple: false,
    allowsText: false,
    dismissible: false,
    chosen: null,
    chosenBy: null,
    chosenAt: null,
    outcome: null,
    createdAt: at(30),
    connectionOffer: null,
    ...overrides,
  };
}

/** An agent's own question with room for the person's words: its box is a field, and takes focus. */
const QUESTION = grantRequest({
  id: '997002',
  kind: 'agent.question',
  question: 'Which branch?',
  options: [
    { id: 'main', label: 'main', style: null, description: 'The default branch' },
    { id: 'next', label: 'next', style: null, description: 'What is being built' },
  ],
  items: [],
  allowsText: true,
  dismissible: true,
  createdAt: at(20),
});

const MESSAGES = [
  { role: 'user', content: 'Review this, please.', actor: null, takes: [], thinking: null, thinkingMillis: null, at: at(120), attachments: [], link: null, result: null },
  { role: 'assistant', content: 'I will ask for help with it.', actor: null, takes: [], thinking: null, thinkingMillis: null, at: at(100), attachments: [], link: null, result: null },
];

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

/** Where focus is, and what the composer holds. */
async function caret() {
  return page.evaluate(() => {
    const box = document.getElementById('chat-composer');
    return { active: document.activeElement?.id ?? document.activeElement?.tagName ?? null, value: box instanceof HTMLTextAreaElement ? box.value : null };
  });
}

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
  const agent = (await graphql('mutation ($m: ID!) { createAgentForModel(modelId: $m) { id } }', { m: model.id })).createAgentForModel;
  const chat = (
    await graphql('mutation($input: StartChatInput!) { startChat(input: $input) { id } }', {
      input: { workspaceId: WORKSPACE, title: `${PREFIX}${stamp}` },
    })
  ).startChat.id;
  await graphql('mutation($id: ID!, $a: ID!) { chooseChatAgent(id: $id, agentId: $a) { id } }', { id: chat, a: agent.id });

  let requests = [grantRequest(), QUESTION];
  let accepted = null;
  await page.route('**/graphql', async (route) => {
    const body = route.request().postDataJSON() ?? {};
    const query = body.query ?? '';
    if (query.includes('sessionRequests')) return route.fulfill({ json: { data: { sessionRequests: requests } } });
    if (query.includes('chatMessages(')) return route.fulfill({ json: { data: { chatMessages: MESSAGES } } });
    if (query.includes('answerRequest')) {
      accepted = body.variables ?? {};
      const answered = grantRequest({ chosen: 'accept', chosenBy: 'alice', chosenAt: new Date().toISOString(), outcome: 'Granted - model:Writer, agent:Reviewer' });
      requests = [answered, QUESTION];
      return route.fulfill({ json: { data: { answerRequest: answered } } });
    }
    // Nothing is said in the chat: a message sent from here would be the check talking to somebody's model.
    if (/^\s*mutation/.test(query) && /sendChatMessage|dismissRequest/.test(query)) {
      return route.fulfill({ json: { data: null, errors: [{ message: 'not in this check' }] } });
    }
    if (!query.includes('llmSessionId')) return route.continue();
    // A chat has a conversation only once something is said in it; this one is given one, so the page asks for its questions.
    const answered = await route.fetch();
    const json = await answered.json();
    const give = (node) => {
      if (Array.isArray(node)) return node.forEach(give);
      if (node === null || typeof node !== 'object') return;
      if (String(node.id) === String(chat) && 'llmSessionId' in node) node.llmSessionId = '997000';
      Object.values(node).forEach(give);
    };
    give(json);
    return route.fulfill({ response: answered, json });
  });

  await page.goto(`${BASE}/chat/${chat}`, { waitUntil: 'domcontentloaded' });
  const composer = page.locator('#chat-composer');
  const card = page.locator('[data-interaction-kind="agent.tools"]');
  await composer.waitFor({ timeout: 20_000 }).catch(() => undefined);
  const drawn = await card.waitFor({ timeout: 20_000 }).then(() => true).catch(() => false);
  record(drawn, 'the request is drawn as a card in the chat');
  record(
    (await card.locator('[data-interaction-item-kind="model for subagents"]').count()) === 1 &&
      (await card.locator('[data-interaction-item-kind="agent to ask"]').count()) === 1,
    'a model for subagents and an agent to ask are each shown as one',
  );

  await composer.click();
  await page.keyboard.type(TYPED);
  record((await caret()).active === 'chat-composer', 'the composer has the caret to start with');

  // Accept, pressed with the mouse, halfway through a sentence.
  await card.locator('[data-interaction-option="accept"]').click();
  await card.locator('[data-interaction-outcome]').waitFor({ timeout: 10_000 }).catch(() => undefined);
  const afterAccept = await caret();
  record(accepted?.option === 'accept', `Accept still answers the request (${JSON.stringify(accepted)})`);
  record(
    afterAccept.active === 'chat-composer' && afterAccept.value === TYPED,
    `after Accept the caret is still in the composer, with what was typed (${JSON.stringify(afterAccept)})`,
  );

  // Copy on an answer: the row's controls appear under the pointer.
  const answer = page.locator('button[aria-label="Copy this answer"]').first();
  await answer.hover().catch(() => undefined);
  await answer.click().catch(() => undefined);
  const afterCopy = await caret();
  record(
    afterCopy.active === 'chat-composer' && afterCopy.value === TYPED,
    `after Copy the caret is still in the composer (${JSON.stringify(afterCopy)})`,
  );

  // And what is typed next goes on where the sentence stopped.
  await page.keyboard.type(' more');
  record((await caret()).value === `${TYPED} more`, 'typing goes on in the composer');

  // A field in the conversation is still a field: clicked, it takes the caret.
  const words = page.locator('[data-interaction-kind="agent.question"] [data-interaction-text]');
  await words.click().catch(() => undefined);
  const inField = await page.evaluate(() => document.activeElement?.hasAttribute('data-interaction-text') ?? false);
  record(inField, "a card's own text box still takes focus when clicked");

  // The keyboard is untouched: Tab still reaches a button in the conversation.
  const tabbable = await page.evaluate(() => {
    const button = document.querySelector('[data-interaction-kind="agent.question"] [data-interaction-option]');
    return button instanceof HTMLButtonElement && button.tabIndex >= 0;
  });
  record(tabbable, 'the buttons are still in the Tab order');
} finally {
  await sweep().catch(() => undefined);
}

await finish(browser);
