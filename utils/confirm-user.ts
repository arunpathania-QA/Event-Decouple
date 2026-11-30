import { expect, type Page } from '@playwright/test';
import { pause } from './pause';

/**
 * Step 3 – Confirm/Update User Information.
 * Review the participant already shown on the page, then let the caller click Next once.
 * This step must not open Edit, fill fields, or click Save.
 */
export async function settleConfirmUser(page: Page, participantMatch: string): Promise<void> {
  const stepHeading = page.getByRole('heading', { name: /Confirm\/Update User/i });
  const contactDetails = page.getByText(/Contact Details|Basic Information/i).first();
  await expect(stepHeading.or(contactDetails).first()).toBeVisible({ timeout: 30_000 });

  await page.getByText('Loading...', { exact: true }).waitFor({ state: 'hidden', timeout: 30_000 }).catch(() => undefined);

  const person = new RegExp(participantMatch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  await expect(page.getByText(person).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('sd-email-type-renderer').getByText(/@/).first()).toBeVisible({ timeout: 45_000 });
  await expect(contactDetails).toBeVisible({ timeout: 15_000 });
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);

  const nextButtons = page.locator('button[type="submit"]').filter({ hasText: /^\s*Next\s*$/ });
  const count = await nextButtons.count();
  const next = count > 1 ? nextButtons.last() : count === 1 ? nextButtons.first() : page.getByRole('button', { name: /^Next$/ }).first();
  await expect(next).toBeEnabled({ timeout: 45_000 });
}

/**
 * Confirm/Update User: the sticky header Next can post an incomplete user-info form to Home.
 * Footer submit Next is reliable across Support, QA, and Hotfix.
 */
export async function clickConfirmUserNext(page: Page): Promise<void> {
  const submitNext = page.locator('button[type="submit"]').filter({ hasText: /^\s*Next\s*$/ });
  const count = await submitNext.count();
  const footer = count > 1 ? submitNext.last() : count === 1 ? submitNext.first() : page.getByRole('button', { name: /^Next$/ }).last();
  await footer.scrollIntoViewIfNeeded();
  await expect(footer).toBeEnabled({ timeout: 45_000 });
  await pause(500);
  await footer.click({ force: true }).catch(async () => {
    await footer.evaluate((el: HTMLElement) => el.click());
  });
}

/** Visible persona validation text. Read this when Next leaves the step for Home. */
export async function confirmValidationMessage(page: Page): Promise<string> {
  const nodes = page.locator(
    '.text-danger, .error-message, .toast-error, .alert-danger, .invalid-feedback, sd-email-type-renderer .ng-invalid, sd-phone-type-renderer .ng-invalid',
  );
  const messages: string[] = [];
  const count = Math.min(await nodes.count(), 8);
  for (let i = 0; i < count; i++) {
    const text = (await nodes.nth(i).innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    if (text && !messages.includes(text)) messages.push(text.slice(0, 200));
  }
  return messages.join(' | ') || 'no validation message was visible';
}
