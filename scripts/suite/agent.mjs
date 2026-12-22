/**
 * An agent the seed made, written to without taking anything from it.
 *
 * `updateAgent` clears these fields when they are left out - null is how the form says "none" - so a check that
 * sent only a name and the one list it was about left the shared agent with no model, no prompt and no icon.
 * Every check after it in that workspace then met an agent that cannot run, and which check failed depended on
 * the order they ran in: chat-picker-pin-check in CI found one agent with a model where the seed makes two.
 */
const CLEARED_WHEN_LEFT_OUT = ['description', 'systemPrompt', 'modelId', 'icon', 'memoryShare', 'maxRounds', 'maxSubagentsAtOnce', 'reasoningEffort'];

/** What has to be sent with any change to agent [id] for the rest of it to stay as it is. */
export async function keptOf(graphql, id) {
  const { agent } = await graphql(`query ($id: ID!) { agent(id: $id) { name type ${CLEARED_WHEN_LEFT_OUT.join(' ')} } }`, { id });
  return agent;
}
