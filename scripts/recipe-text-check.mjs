/**
 * Writing a recipe's text: its parameters offered as they are typed, what is
 * written wrong said under the text, and the (?) in the editor's footer
 * readable.
 *
 *   complete - typing {{ offers the recipe's parameters at the caret; Enter
 *              writes {{param:name}}, and a secret is written $NAME, the
 *              environment variable it is set as
 *   check    - an unclosed {{param:, a misspelt {{params:, a name the recipe
 *              does not declare and a secret written as {{param:}} are listed
 *              under the text by line; another template's braces are not
 *   colour   - a parameter written in the text, and a secret's $NAME, are
 *              drawn in a colour of their own
 *   hint     - the (?) beside {{param:name}} opens a note that is on screen,
 *              above the footer rather than under the save bar
 *
 * Makes a recipe of its own and removes it.
 */
import { BASE, open, record, finish, drawn } from './suite/harness.mjs';

const { browser, page, graphql } = await open({ viewport: { width: 1440, height: 900 } });
const NAME = `zz text ${Date.now()}`;
const general = (await graphql('query { boxRecipeCatalogs { id isDefault } }')).boxRecipeCatalogs.find((c) => c.isDefault);

let made = null;
try {
  made = (await graphql('mutation ($i: BoxRecipeInput!) { createBoxRecipe(input: $i) { id } }', {
    i: {
      catalogId: general.id,
      name: NAME,
      content: 'Run docker ps --format {{.Names}} first.\n',
      parameters: [
        { name: 'repo_url', label: 'Repository', kind: 'TEXT' },
        { name: 'git_token', label: 'Push token', kind: 'SECRET' },
      ],
    },
  })).createBoxRecipe.id;

  await page.goto(`${BASE}/admin/recipes/${made}`, { waitUntil: 'domcontentloaded' });
  await drawn(page, NAME);
  const area = page.getByLabel('Recipe text');
  await area.waitFor({ timeout: 15_000 });
  record((await page.locator('[data-recipe-text-problems]').count()) === 0, 'check: another template\'s {{.Names}} is not a parameter');

  /* Completion. */
  await area.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('git clone {{re');
  const list = page.locator('[data-recipe-completion]');
  record(await list.waitFor({ timeout: 5_000 }).then(() => true, () => false), 'complete: typing {{re offers the parameters');
  const options = await page.locator('[data-recipe-completion-option]').evaluateAll((all) => all.map((one) => one.getAttribute('data-recipe-completion-option')));
  record(JSON.stringify(options) === '["repo_url"]', `complete: narrowed to what was typed (${options})`);
  const box = await list.boundingBox({ timeout: 2_000 }).catch(() => null);
  const field = await area.boundingBox({ timeout: 2_000 }).catch(() => null);
  record(box !== null && field !== null && box.y > field.y && box.y < field.y + 80, `complete: drawn at the caret's line (${box?.y} in ${field?.y})`);
  await page.keyboard.press('Enter');
  record((await area.inputValue()).endsWith('git clone {{param:repo_url}}'), `complete: Enter writes {{param:repo_url}} (${(await area.inputValue()).slice(-40)})`);
  await page.keyboard.type(' && git push https://x:{{');
  await list.waitFor({ timeout: 5_000 }).catch(() => undefined);
  await page.locator('[data-recipe-completion-option="git_token"]').click().catch(() => undefined);
  record((await area.inputValue()).endsWith('https://x:$GIT_TOKEN'), `complete: a secret is written as its environment variable (${(await area.inputValue()).slice(-30)})`);

  /* Coloured. */
  // The coloured copy under the textarea: a parameter it declares is drawn in a colour of its own.
  const marked = await page.evaluate(() => {
    const copy = document.querySelector('pre[aria-hidden="true"] code');
    if (copy === null) return null;
    const spans = [...copy.querySelectorAll('span')].filter((one) => one.textContent === '{{param:repo_url}}' || one.textContent === '$GIT_TOKEN');
    const plain = getComputedStyle(copy).color;
    return { found: spans.map((one) => one.textContent), coloured: spans.every((one) => getComputedStyle(one).color !== plain) };
  });
  record(marked !== null && marked.found.includes('{{param:repo_url}}') && marked.found.includes('$GIT_TOKEN') && marked.coloured, `colour: {{param:repo_url}} and $GIT_TOKEN are coloured in the editor (${JSON.stringify(marked)})`);

  /* What is wrong. */
  // Written whole, as a paste is: typed, the list would take each Enter.
  await area.fill(`${await area.inputValue()}\nThen {{param:repo_url\nAnd {{params:repo_url}} and {{param:nobody}} and {{param:git_token}}\n`);
  const said = await page.locator('[data-recipe-text-problems]').innerText().catch(() => '');
  /*
   * By line: since 1.6.2 a problem shows what was written, and its line is the
   * title of the button that goes there - "Line 74" named a line nobody could
   * count once the text wraps.
   */
  const unclosed = await page.locator('[data-recipe-text-problems] li', { has: page.locator('button[title="Line 3"]') }).innerText().catch(() => '');
  record(/not closed/.test(unclosed), `check: an unclosed one is said, by line (${unclosed.replace(/\s+/g, ' ')})`);
  record(said.includes('without the s'), 'check: {{params: is said to be misspelt');
  record(said.includes('nobody is not one of'), 'check: a name the recipe does not declare is said');
  record(said.includes('$GIT_TOKEN'), 'check: a secret written into the text is said, with what to write instead');
  record((await page.locator('[data-recipe-text-problem="error"]').count()) === 2, 'check: the two that will not be filled are errors, the others warnings');

  /* The hint. */
  await page.locator('[data-recipe-slot-hint] button').first().click();
  const note = page.locator('[role="note"]').first();
  await note.waitFor({ timeout: 5_000 }).catch(() => undefined);
  const placed = await note.boundingBox({ timeout: 2_000 }).catch(() => null);
  const viewport = page.viewportSize();
  record(placed !== null && placed.y >= 0 && placed.y + placed.height <= viewport.height, `hint: the note is wholly on screen (${placed?.y}+${placed?.height} of ${viewport.height})`);
  const onTop = await note.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return top !== null && element.contains(top);
  }).catch(() => false);
  record(onTop, 'hint: nothing is drawn over it');
  record((await note.innerText()).includes('{{param:'), 'hint: it names {{param:name}}, the spelling parameters use');
} finally {
  if (made !== null) await graphql(`mutation { deleteBoxRecipe(id: "${made}") }`).catch(() => {});
}

await finish(browser);
