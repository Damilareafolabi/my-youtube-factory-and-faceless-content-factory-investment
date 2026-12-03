import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { chromium } from 'playwright';

const SESSION_PATH = path.resolve(
  process.cwd(),
  process.env.YOUTUBE_SESSION_PATH || path.join('data', 'youtube_session.json')
);

function waitForEnter(promptText: string): Promise<void> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(promptText, () => {
      rl.close();
      resolve();
    });
  });
}

async function main() {
  console.log('\n=== Wealth Mechanics — YouTube Community Playwright Login Helper ===');
  console.log(`Target session file: ${SESSION_PATH}`);
  fs.mkdirSync(path.dirname(SESSION_PATH), { recursive: true });

  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({
    viewport: { width: 1360, height: 900 },
  });
  const page = await context.newPage();

  console.log('Opening https://studio.youtube.com/ ...');
  await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded' });

  console.log('\n1. Sign into the Google account that owns your "Wealth Mechanics" YouTube channel.');
  console.log('2. Switch to the exact Brand Account / channel inside YouTube Studio if prompted.');
  console.log('3. Once your YouTube Studio dashboard loads cleanly, return to this terminal.');

  await waitForEnter('\nPress ENTER after you are logged into YouTube Studio to save youtube_session.json... ');

  await context.storageState({ path: SESSION_PATH });
  try {
    fs.chmodSync(SESSION_PATH, 0o600);
  } catch {
    // ignore chmod restrictions on non-posix filesystems
  }

  await browser.close();
  console.log(`\nSaved Playwright Community session to ${SESSION_PATH}`);
  console.log('Ensure YOUTUBE_COMMUNITY_AUTO_POST="true" is set in .env to enable automated Tue/Thu/Sun posts.\n');
}

main().catch((err) => {
  console.error('Failed to capture YouTube Community Playwright session:', err);
  process.exit(1);
});
