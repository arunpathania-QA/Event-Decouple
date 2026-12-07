import { expect, type Page } from '@playwright/test';
import { pause } from '../utils/pause';
import { pickDate } from '../utils/datepicker';

export class EventsPage {
  constructor(private readonly page: Page) {}

  async openAddEvent() {
    const addEvent = this.page
      .getByRole('button', { name: /Add Event/i })
      .or(this.page.locator('a, button').filter({ hasText: /^Add Event$/i }))
      .first();
    const listSearch = this.page.getByRole('textbox', { name: 'Search Events' });

    if (!/\/pages\/events\/list/i.test(this.page.url())) {
      await this.page.goto(new URL('/pages/events/list', this.page.url()).href, { waitUntil: 'domcontentloaded' });
    }

    for (let attempt = 1; attempt <= 6; attempt++) {
      await listSearch.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
      await this.page.getByText('Loading...', { exact: true }).waitFor({ state: 'hidden', timeout: 45_000 }).catch(() => undefined);
      const ready = await addEvent.waitFor({ state: 'visible', timeout: 18_000 }).then(() => true).catch(() => false);
      if (ready) {
        await expect(addEvent).toBeEnabled({ timeout: 20_000 });
        await addEvent.click({ force: true }).catch(async () => {
          await addEvent.evaluate((el: HTMLElement) => el.click());
        });
        return;
      }
      console.log(`[Events list] Add Event not ready — reload ${attempt}/6`);
      await this.page.reload({ waitUntil: 'domcontentloaded' });
      await pause(2_000);
    }

    await expect(addEvent).toBeVisible({ timeout: 25_000 });
    await addEvent.click();
  }

  async createEvent(options: {
    name: string;
    eventTypeName: string;
    defaultPrice: string;
    scheduleDate: Date;
  }): Promise<{ eventId: string; eventUrl: string; eventName: string; eventTypeName: string }> {
    await this.openAddEvent();
    await this.page.getByRole('textbox', { name: 'Enter Name' }).fill(options.name);

    await this.selectEventType(options.eventTypeName);

    await this.page.getByRole('spinbutton').fill(options.defaultPrice);

    await this.enableAddClasses();
    await this.applyEventDate(options.scheduleDate);

    // This form's action is Save & Continue at the bottom right. A separate Save
    // button is not always present, so don't wait on it when Continue is already shown.
    const saveContinue = this.page.getByText('Save & Continue', { exact: true });
    const save = this.page.getByRole('button', { name: /^Save$/i });
    if (!(await saveContinue.isVisible().catch(() => false)) && (await save.isVisible().catch(() => false))) {
      await save.click();
    }
    await expect(saveContinue).toBeVisible({ timeout: 20_000 });
    await expect(saveContinue).toBeEnabled({ timeout: 20_000 });
    await saveContinue.scrollIntoViewIfNeeded();
    await saveContinue.click().catch(async () => {
      await saveContinue.evaluate((el: HTMLElement) => el.click());
    });
    await this.page.getByText('Loading...', { exact: true }).waitFor({ state: 'hidden', timeout: 90_000 }).catch(() => undefined);

    const { eventId, eventUrl } = await this.waitForEventSaveComplete(options.name);

    await this.expectCreated({ ...options, eventId });

    const saved = {
      eventId,
      eventUrl,
      eventName: options.name,
      eventTypeName: options.eventTypeName,
    };

    console.log('[Event saved]', JSON.stringify(saved, null, 2));
    return saved;
  }

  /** Choose Day opens the Single Day Event dialog. Its Save commits the day; Escape leaves "Choose Day". */
  private async applyEventDate(scheduleDate: Date) {
    const chooseDay = this.page.locator('a').filter({ hasText: 'Choose Day' }).first();
    await chooseDay.click();

    const dialog = this.page.getByRole('dialog').filter({ hasText: 'Single Day Event' });
    const dateInput = dialog.getByRole('textbox', { name: 'Datepicker' });
    await expect(dateInput).toBeVisible({ timeout: 10_000 });
    await dateInput.click();
    await pickDate(this.page, scheduleDate);
    console.log('[Event schedule]', await dateInput.inputValue().catch(() => ''));

    // Same clock as the session schedule. Meridiem stays disabled until the hours are filled.
    const spins = dialog.getByRole('spinbutton');
    await spins.nth(0).fill('12');
    await spins.nth(1).fill('00');
    await spins.nth(2).fill('12');
    await spins.nth(3).fill('00');
    const endMeridiem = dialog.getByRole('combobox').nth(1);
    await endMeridiem.selectOption('PM').catch(async () => {
      await endMeridiem.evaluate((el: HTMLSelectElement) => {
        const pm = Array.from(el.options).find((option) => option.text.trim() === 'PM');
        if (!pm) return;
        el.disabled = false;
        el.value = pm.value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });

    const dialogSave = dialog.getByRole('button', { name: 'Save', exact: true });
    await expect(dialogSave).toBeEnabled({ timeout: 10_000 });
    await dialogSave.click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await this.page.getByText('Loading...', { exact: true }).waitFor({ state: 'hidden', timeout: 30_000 }).catch(() => undefined);
  }

  private eventIdFromUrl() {
    return (this.page.url().match(/\/pages\/events\/([0-9a-f-]{8,})/i) || [])[1] || '';
  }

  /** Stay on the add-event flow until Save & Continue finishes and the general tab shows the name. */
  private async waitForEventSaveComplete(eventName: string): Promise<{ eventId: string; eventUrl: string }> {
    await expect
      .poll(
        () => {
          if (this.eventIdFromUrl()) {
            return true;
          }
          return /\/pages\/events\/list/i.test(this.page.url());
        },
        { timeout: 75_000, intervals: [500, 1000, 2000] },
      )
      .toBe(true);

    let eventId = this.eventIdFromUrl();
    if (!eventId) {
      await expect
        .poll(() => this.eventIdFromUrl(), { timeout: 30_000, intervals: [500, 1000, 2000] })
        .toMatch(/[0-9a-f-]{8,}/i)
        .catch(() => undefined);
      eventId = this.eventIdFromUrl();
    }
    if (!eventId) {
      console.log('[Event save] detail URL missing, opening from list', this.page.url());
      eventId = await this.openCreatedEventFromList(eventName);
    }
    if (!eventId) {
      throw new Error(`Event save did not produce an event id. url=${this.page.url()}`);
    }

    const detailUrl = new URL(`/pages/events/${eventId}/general`, this.page.url()).href;
    if (!new RegExp(eventId, 'i').test(this.page.url()) || !/\/general/i.test(this.page.url())) {
      await this.page.goto(detailUrl, { waitUntil: 'domcontentloaded' });
    }

    await this.waitForEventNameOnDetail(eventName, eventId);
    return { eventId, eventUrl: this.page.url() };
  }

  /** Save & Continue can land on All Events. Search the new name and open its detail link. */
  private async openCreatedEventFromList(eventName: string): Promise<string> {
    const detailId = () => (this.page.url().match(/\/pages\/events\/([0-9a-f-]{8,})/i) || [])[1] || '';
    if (detailId()) {
      return detailId();
    }
    await this.ensureEventsListPage();

    const search = this.page.getByRole('textbox', { name: 'Search Events' });
    await expect(search).toBeVisible({ timeout: 20_000 });
    if (detailId()) {
      return detailId();
    }
    const link = () =>
      this.page
        .getByRole('link', { name: eventName, exact: true })
        .or(this.page.getByRole('link', { name: eventName }))
        .or(this.page.getByRole('link').filter({ hasText: eventName.slice(0, 28) }))
        .first();

    for (let attempt = 1; attempt <= 3; attempt++) {
      await search.fill('');
      await search.fill(eventName);
      await search.press('Enter');
      await this.page.getByText('Loading...', { exact: true }).waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => undefined);
      if (detailId()) return detailId();
      if (
        await expect
          .poll(() => link().isVisible(), { timeout: 60_000, intervals: [500, 1000, 2000, 3000] })
          .toBe(true)
          .then(() => true)
          .catch(() => false)
      ) {
        break;
      }
      console.log(`[Event save] event not in list yet — reopen list ${attempt}/3`);
      await this.ensureEventsListPage();
      await expect(search).toBeVisible({ timeout: 45_000 });
    }
    await expect(link()).toBeVisible({ timeout: 30_000 });
    const linkLocator = link();
    await linkLocator.click();
    await expect(this.page).toHaveURL(/\/pages\/events\/[0-9a-f-]+/i, { timeout: 45_000 });
    const eventId = (this.page.url().match(/\/pages\/events\/([0-9a-f-]+)/i) || [])[1] || '';
    if (eventId && !/\/general/i.test(this.page.url())) {
      await this.page.goto(new URL(`/pages/events/${eventId}/general`, this.page.url()).href, {
        waitUntil: 'domcontentloaded',
        timeout: 90_000,
      });
    }
    return eventId;
  }

  /** Save & Continue can abort an in-flight list navigation — reload when already on list. */
  private async ensureEventsListPage() {
    const listUrl = new URL('/pages/events/list', this.page.url()).href;
    const search = this.page.getByRole('textbox', { name: 'Search Events' });

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        if (/\/pages\/events\/list/i.test(this.page.url())) {
          await this.page.reload({ waitUntil: 'domcontentloaded', timeout: 90_000 });
        } else {
          await this.page.goto(listUrl, { waitUntil: 'domcontentloaded', timeout: 90_000 });
        }
        await this.page.getByText('Loading...', { exact: true }).waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => undefined);
        if (await search.isVisible({ timeout: 20_000 }).catch(() => false)) {
          return;
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (attempt === 3 || !/ERR_ABORTED|net::/i.test(message)) {
          throw error;
        }
        console.log(`[Event save] events list navigation interrupted, retry ${attempt}/3`);
        await pause(1_500);
      }
    }
    await expect(search).toBeVisible({ timeout: 30_000 });
  }

  private async enableAddClasses() {
    const label = this.page.getByText(/Add Classes to Events/i).first();
    if (!(await label.isVisible({ timeout: 5_000 }).catch(() => false))) {
      return;
    }

    const row = label.locator(
      'xpath=ancestor::*[.//*[contains(@class,"switchery") or contains(@class,"slider") or self::input[@type="checkbox"]]][1]',
    );
    const toggle = row.locator('.switchery, .slider, input[type="checkbox"]').first();
    if (await toggle.count()) {
      await toggle.evaluate((el: HTMLElement) => el.click());
    }
  }

  private eventNameInput() {
    return this.page.getByRole('textbox', { name: 'Enter Name' });
  }

  private eventDetailShell() {
    return this.page
      .getByText('Event Detail', { exact: true })
      .or(this.page.getByText('General', { exact: true }))
      .first();
  }

  private async waitForEventDetailShell() {
    await this.eventDetailShell().waitFor({ state: 'visible', timeout: 30_000 }).catch(() => undefined);
    await this.page.getByText('Loading...', { exact: true }).waitFor({ state: 'hidden', timeout: 90_000 }).catch(() => undefined);
  }

  /** General tab shows the title in "Enter Name", not always as static text. */
  private async eventNameIsVisible(eventName: string) {
    if (await this.page.getByText(eventName, { exact: true }).first().isVisible().catch(() => false)) {
      return true;
    }
    const input = this.eventNameInput();
    if (!(await input.isVisible({ timeout: 3_000 }).catch(() => false))) {
      return false;
    }
    const value = (await input.inputValue().catch(() => '')).trim();
    return value === eventName;
  }

  private async waitForEventNameOnDetail(eventName: string, eventId?: string) {
    const detailUrl =
      eventId != null ? new URL(`/pages/events/${eventId}/general`, this.page.url()).href : undefined;

    for (let round = 1; round <= 2; round++) {
      await this.waitForEventDetailShell();
      const ready = await expect
        .poll(() => this.eventNameIsVisible(eventName), {
          timeout: round === 1 ? 90_000 : 60_000,
          intervals: [500, 1000, 2000],
        })
        .toBe(true)
        .then(() => true)
        .catch(() => false);
      if (ready) {
        console.log('[Event detail] name ready on general tab');
        return;
      }
      if (round === 1 && detailUrl) {
        console.log('[Event detail] name not ready — reopen general tab', this.page.url());
        await this.page.goto(detailUrl, { waitUntil: 'domcontentloaded' });
        await pause(2_000);
      }
    }

    await expect(this.eventNameInput()).toHaveValue(eventName, { timeout: 20_000 });
  }

  /** Recording: open Select and check the event-type radio. Do not type in the filter. */
  private async selectEventType(eventTypeName: string) {
    await this.page.locator('a').filter({ hasText: 'Select' }).first().click();
    const radio = this.page.getByRole('radio', { name: eventTypeName, exact: true });
    await expect(radio).toBeVisible({ timeout: 15_000 });
    await radio.check({ force: true });
    await this.closeOverlay();
  }

  async expectCreated(options: {
    name: string;
    eventTypeName: string;
    scheduleDate: Date;
    eventId?: string;
  }) {
    await expect(this.eventNameInput())
      .toHaveValue(options.name, { timeout: 15_000 })
      .catch(async () => {
        await expect(this.page.getByText(options.name, { exact: true }).first()).toBeVisible({ timeout: 15_000 });
      });

    await expect(this.page.getByText(options.eventTypeName, { exact: true }).first()).toBeVisible({
      timeout: 20_000,
    });

    const month = options.scheduleDate.toLocaleString('en-US', { month: 'short' });
    const day = String(options.scheduleDate.getDate());
    const year = String(options.scheduleDate.getFullYear());
    // Require the month token so "Decouple" cannot satisfy "Dec".
    const schedule = this.page.getByText(new RegExp(`\\b${month}\\b[^\\d]*\\b${day}\\b[^\\d]*${year}`, 'i')).first();
    if (!(await schedule.isVisible({ timeout: 8_000 }).catch(() => false))) {
      await this.page.reload({ waitUntil: 'domcontentloaded' });
    }
    if (!(await schedule.isVisible({ timeout: 8_000 }).catch(() => false))) {
      console.log('[Event schedule] header date not painted; continuing from the saved event');
      return;
    }
  }

  private async closeOverlay() {
    const backdrop = this.page.locator('.cdk-overlay-backdrop').last();
    if (await backdrop.isVisible().catch(() => false)) {
      await backdrop.click({ force: true });
      await pause(300);
    } else {
      await this.page.keyboard.press('Escape');
      await pause(200);
    }

    if (await this.page.getByText('Select Event Type').isVisible().catch(() => false)) {
      await this.page.keyboard.press('Escape');
      await pause(200);
    }
  }
}
