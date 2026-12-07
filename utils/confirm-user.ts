import { expect, type Page } from '@playwright/test';
import { pause } from './pause';

/**
 * Step 3 – Confirm/Update User Information.
 * Wait for the step to load (no edits), click footer Next, wait for Select Sessions.
 */
function confirmUserStepMarker(page: Page) {
  const stepHeading = page.getByRole('heading', { name: /Confirm\/Update User/i });
  const contactDetails = page.getByText(/Contact Details|Basic Information/i).first();
  return stepHeading.or(contactDetails).first();
}

function footerConfirmNext(page: Page) {
  return page
    .locator(
      'xpath=//button[@type="submit"][contains(normalize-space(.),"Next") and not(ancestor::*[@id="headerContainer" or @id="stickyheader"])]',
    )
    .last();
}

/** Wait until participant and email are shown and footer Next is enabled. Does not edit any fields. */
export async function waitForConfirmUserLoaded(page: Page, participantMatch: string): Promise<void> {
  await expect(confirmUserStepMarker(page)).toBeVisible({ timeout: 45_000 });
  await page.getByText('Loading...', { exact: true }).waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => undefined);

  const person = new RegExp(participantMatch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  await expect(page.getByText(person).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('sd-email-type-renderer').getByText(/@/).first()).toBeVisible({ timeout: 45_000 });

  await expect(footerConfirmNext(page)).toBeEnabled({ timeout: 45_000 });
}

/** Footer submit Next only — not the sticky header Next. */
export async function clickConfirmUserNext(page: Page): Promise<void> {
  const footer = footerConfirmNext(page);
  await footer.scrollIntoViewIfNeeded();
  await expect(footer).toBeEnabled({ timeout: 45_000 });
  await pause(500);
  await footer.click({ force: true }).catch(async () => {
    await footer.evaluate((el: HTMLElement) => el.click());
  });
}

async function sessionsGridReady(page: Page) {
  const sessionsSearch = page.getByRole('textbox', { name: /Search sessions/i });
  if (await sessionsSearch.isVisible().catch(() => false)) {
    return true;
  }
  return page
    .getByRole('heading', { name: /Step \d+ - Select Sessions( and Activities)?/i })
    .isVisible()
    .catch(() => false);
}

/** Load Confirm/Update User, click Next once, wait for Select Sessions and Activities. */
export async function advancePastConfirmUser(page: Page, participantMatch: string): Promise<void> {
  if (await sessionsGridReady(page)) {
    return;
  }

  await waitForConfirmUserLoaded(page, participantMatch);
  console.log('[Confirm/Update User] loaded — clicking Next');
  await clickConfirmUserNext(page);

  const landed = async () => sessionsGridReady(page);
  if (
    await expect
      .poll(landed, { timeout: 40_000, intervals: [500, 1000, 2000] })
      .toBe(true)
      .then(() => true)
      .catch(() => false)
  ) {
    await page.getByText('Loading...', { exact: true }).waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => undefined);
    return;
  }

  if (/\/pages\/home/i.test(page.url())) {
    throw new Error('Confirm/Update User Next opened Home instead of Select Sessions.');
  }

  if (await confirmUserStepMarker(page).isVisible().catch(() => false)) {
    console.log('[Confirm/Update User] still on step — clicking Next again');
    await clickConfirmUserNext(page);
    if (await expect.poll(landed, { timeout: 35_000, intervals: [500, 1000, 2000] }).toBe(true).catch(() => false)) {
      return;
    }
  }

  console.log('[Confirm/Update User] sessions grid not painted — reload once');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByText('Loading...', { exact: true }).waitFor({ state: 'hidden', timeout: 90_000 }).catch(() => undefined);
  await expect.poll(landed, { timeout: 45_000, intervals: [500, 1000, 2000] }).toBe(true);
}