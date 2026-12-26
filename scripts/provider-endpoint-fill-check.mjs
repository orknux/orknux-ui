/**
 * The provider form fills in a hosted vendor's address, and says why Test
 * Connection is off.
 *
 * Anthropic's and OpenAI's addresses were drawn as placeholders only, so the
 * box looked filled and was empty: Test Connection stayed disabled with
 * nothing saying why. Now:
 *
 *   - a new provider starts on OpenAI holding OpenAI's address as its value;
 *   - choosing Anthropic puts Anthropic's in, and the type box shows its badge;
 *   - choosing Google Gemini puts Google's OpenAI-compatible address in, and
 *     the type box shows Gemini's mark rather than a badge of initials;
 *   - choosing a type whose address is somebody's own (Ollama) empties the box
 *     rather than guessing, and leaves the example as the placeholder;
 *   - an address somebody typed is kept when the type changes;
 *   - with the box empty Test Connection is disabled, and resting the pointer
 *     on it says what to fill in.
 *
 * Saves nothing.
 */
import { BASE, WORKSPACE, open, drawn, record, finish, chooseOption } from './suite/harness.mjs';

const { browser, page } = await open({ viewport: { width: 1600, height: 1000 } });

await page.goto(`${BASE}/workspace/${WORKSPACE}/models/providers/new`, { waitUntil: 'domcontentloaded' });
record(await drawn(page, 'Add Provider'), 'the provider form is on screen');

const endpoint = page.locator('#provider-endpoint');
const name = page.locator('#provider-name');
const typeBox = page.locator('#provider-type');

record((await endpoint.inputValue()) === 'https://api.openai.com/v1', `a new provider starts with OpenAI's address (${await endpoint.inputValue()})`);

// The open list draws each type's logo before its name, not only the box.
await typeBox.click();
const listed = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('[role="option"]')];
  return { rows: rows.length, marked: rows.filter((row) => row.querySelector('[data-provider-logo]')).length, anthropic: rows.some((row) => row.querySelector('[data-provider-logo="ANTHROPIC"]')) };
});
record(listed.rows > 3 && listed.marked === listed.rows && listed.anthropic, `every type in the open list has its badge (${JSON.stringify(listed)})`);
await page.keyboard.press('Escape');

await chooseOption(page, typeBox, 'ANTHROPIC');
record((await endpoint.inputValue()) === 'https://api.anthropic.com/v1', `Anthropic puts in Anthropic's address (${await endpoint.inputValue()})`);
record((await name.inputValue()) === 'Anthropic', `and names the provider after it (${await name.inputValue()})`);
record((await typeBox.locator('[data-provider-logo="ANTHROPIC"]').count()) === 1, "the type box shows Anthropic's badge");

await chooseOption(page, typeBox, 'GEMINI');
record(
  (await endpoint.inputValue()) === 'https://generativelanguage.googleapis.com/v1beta/openai',
  `Gemini puts in Google's OpenAI-compatible address (${await endpoint.inputValue()})`,
);
const gemini = typeBox.locator('[data-provider-logo="GEMINI"]');
record((await gemini.count()) === 1, "the type box shows Gemini's badge");
// Google, like OpenAI and Anthropic, asks for permission before its logo is shown (#117): a letter of ours instead.
record((await gemini.locator('svg').count()) === 0 && (await gemini.innerText()).trim() === 'G', 'and it is a letter, not Google\'s logo');

await chooseOption(page, typeBox, 'OLLAMA');
record((await endpoint.inputValue()) === '', `Ollama, whose address is your own, empties the box (${JSON.stringify(await endpoint.inputValue())})`);
record(((await endpoint.getAttribute('placeholder')) ?? '').includes('11434'), 'and leaves its example as the placeholder');

await name.fill('My models');
await endpoint.fill('https://models.example.invalid/v1');
await chooseOption(page, typeBox, 'OPENAI');
record((await endpoint.inputValue()) === 'https://models.example.invalid/v1', 'an address somebody typed is kept when the type changes');
record((await name.inputValue()) === 'My models', `and so is a name somebody typed (${await name.inputValue()})`);

// Empty the address: Test Connection is off, and says why on hover.
await name.fill('zzEndpointFill');
await endpoint.fill('');
const test = page.getByRole('button', { name: 'Test Connection' });
record(await test.isDisabled(), 'with no address Test Connection is disabled');
const hold = page.getByTestId('provider-test-hold');
const box = await hold.boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
const hint = page.locator('[data-hover-hint]');
await hint.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
record(((await hint.textContent().catch(() => '')) ?? '').includes('Fill in the API Endpoint first.'), `resting on it says what to fill in (${await hint.textContent().catch(() => 'no hint')})`);

await page.mouse.move(5, 5);
await endpoint.fill('https://api.anthropic.com/v1');
record(await test.isEnabled(), 'with an address Test Connection can be pressed');

await finish(browser);
