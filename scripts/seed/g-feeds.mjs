/**
 * What the Feeds chapter photographs (group G).
 *
 * Three RSS sources, read from the stand-in's small news site
 * (`../../scripts/screens-draw/g-feeds.mjs`) down the server's real path, so
 * the list holds a morning's news from an engineering blog, a status page and a
 * newsletter. The oldest of them are read, as a person's would be, so the list
 * has bold and plain titles side by side; and the article the chapter opens has
 * its summary kept by the Writer, so the picture shows one without waiting.
 *
 * The site is the stand-in's, at ORKNUX_DEMO_IMAGE_ENDPOINT. Without it - the
 * browser suite seeds without the stand-ins - there is nothing to read and this
 * adds nothing.
 */

const SITE = process.env.ORKNUX_DEMO_IMAGE_ENDPOINT ?? '';
const SOURCES = ['engineering', 'status', 'weekly'];
/** The article the chapter opens, and whose summary is kept. */
export const OPENED = 'How we cut first-reply times on chat by a third';
/** Older than this, an entry has been read. */
const READ_BEFORE = /August email backlog|billing webhook|SSO customers|AI drafts|Five metrics/;

export async function seed(ctx) {
  const { ws, gql, log, writerModel } = ctx;
  if (SITE === '') {
    log('No stand-in to read news from: no feeds.');
    return;
  }

  const { feedSources } = await gql('query($w: ID!) { feedSources(workspaceId: $w) { id url } }', { w: ws });
  for (const old of feedSources) await gql('mutation($id: ID!) { deleteFeedSource(id: $id) }', { id: old.id });

  for (const key of SOURCES) {
    const { addFeedSource } = await gql(
      'mutation($input: AddFeedSourceInput!) { addFeedSource(input: $input) { id name } }',
      { input: { workspaceId: ws, kind: 'RSS', url: `${SITE}/news/${key}.xml` } },
    );
    await gql('mutation($id: ID!) { refreshFeedSource(id: $id) { id } }', { id: addFeedSource.id });
    log(`  ${addFeedSource.name}`);
  }

  // Read as it is added; waited for rather than assumed.
  let items = [];
  for (let tries = 0; tries < 30; tries += 1) {
    const { feedItems } = await gql('query($w: ID!) { feedItems(workspaceId: $w, size: 50) { items { id title } } }', { w: ws });
    items = feedItems.items;
    if (items.length >= 9) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (items.length < 9) throw new Error(`The feeds hold ${items.length} entries, not 9: is the stand-in serving /news/?`);

  for (const item of items.filter((one) => READ_BEFORE.test(one.title))) {
    await gql('mutation($id: ID!) { markFeedItemRead(id: $id, read: true) { id } }', { id: item.id });
  }

  const opened = items.find((one) => one.title === OPENED);
  if (writerModel && opened) {
    await gql(
      'mutation($id: ID!, $by: String!) { summarizeFeedItem(itemId: $id, answeredBy: $by, language: "en", depth: BRIEF) }',
      { id: opened.id, by: `model:${writerModel.id}` },
    );
    log(`  the Writer's summary of "${OPENED}"`);
  }
}
