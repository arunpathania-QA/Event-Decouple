import { expect, type Locator, type Page } from '@playwright/test';

export class HomePage {
  readonly welcomeHeading: Locator;

  constructor(private readonly page: Page) {
    this.welcomeHeading = page.getByRole('heading', { name: /Welcome .+!/i });
  }

  async open() {
    await this.page.goto('/pages/home', { waitUntil: 'domcontentloaded' });
    await this.page.getByText('Loading...', { exact: true }).waitFor({ state: 'hidden', timeout: 90_000 }).catch(() => undefined);
  }

  async expectWelcome() {
    const ready = this.welcomeHeading.or(this.page.getByText(/Crescerance Admin/i).first());
    await this.page.getByText('Loading...', { exact: true }).waitFor({ state: 'hidden', timeout: 90_000 }).catch(() => undefined);
    // Home sometimes paints only the shell (footer/chat). Open or reload until the welcome heading renders.
    for (let attempt = 1; attempt <= 4; attempt++) {
      if (await ready.isVisible({ timeout: 12_000 }).catch(() => false)) return;
      if (attempt <= 2) {
        await this.page.goto('/pages/home', { waitUntil: 'domcontentloaded' });
      } else {
        await this.page.reload({ waitUntil: 'domcontentloaded' });
      }
      await this.page.getByText('Loading...', { exact: true }).waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => undefined);
    }
    await expect(ready).toBeVisible({ timeout: 25_000 });
  }
}
