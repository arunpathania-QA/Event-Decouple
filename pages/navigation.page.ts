import { expect, type Page } from '@playwright/test';

export class NavigationPage {
  constructor(private readonly page: Page) {}

  private async gotoApp(path: string) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await this.page.goto(path, { waitUntil: 'domcontentloaded', timeout: 90_000 });
        return;
      } catch (error) {
        if (attempt === 3) throw error;
        console.log(`[Navigation] goto ${path} failed, retry ${attempt}/3`);
      }
    }
  }

  async openHome() {
    await this.page.goto('/pages/home', { waitUntil: 'domcontentloaded' });
  }

  async goToEventTypes() {
    await this.page.locator('a').filter({ hasText: 'Settings and Configuration' }).click();
    await this.page.locator('a').filter({ hasText: 'System Settings' }).click();
    await this.page.getByRole('link', { name: 'Manage Types' }).click();
    await this.page.locator('sd-managetype-header a').filter({ hasText: 'Accreditation' }).click();
    // The side menu also contains "Events". The category switcher is the open menuitem.
    await this.page.getByRole('menuitem', { name: 'Events', exact: true }).click();
    await this.page.getByRole('link', { name: 'Event Types' }).click();
  }

  async goToAllWorkflows() {
    const search = this.page.getByRole('textbox', { name: 'Search Workflows' });
    // This route sometimes paints only the footer. Open it again until the grid search is there.
    for (let attempt = 1; attempt <= 3; attempt++) {
      await this.gotoApp('/pages/settings/workflow-all');
      const ready = await search.waitFor({ state: 'visible', timeout: 15_000 }).then(() => true).catch(() => false);
      if (ready) return;
      console.log(`[Workflows] page shell only, reload ${attempt}/3`);
    }
    await expect(search).toBeVisible({ timeout: 20_000 });
  }

  async goToAllEvents() {
    const search = this.page.getByRole('textbox', { name: 'Search Events' });
    const addEvent = this.page.getByRole('button', { name: /Add Event/i });
    for (let attempt = 1; attempt <= 3; attempt++) {
      await this.gotoApp('/pages/events/list');
      await this.page.getByText('Loading...', { exact: true }).waitFor({ state: 'hidden', timeout: 45_000 }).catch(() => undefined);
      const ready = await Promise.race([
        search.waitFor({ state: 'visible', timeout: 18_000 }).then(() => true).catch(() => false),
        addEvent.waitFor({ state: 'visible', timeout: 18_000 }).then(() => true).catch(() => false),
      ]);
      if (ready) {
        return;
      }
      console.log(`[Events list] page shell only, retry ${attempt}/3`);
    }
    await expect(search.or(addEvent).first()).toBeVisible({ timeout: 25_000 });
  }
}
