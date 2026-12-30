import { expect, type Page } from '@playwright/test'

/**
 * Today opens with every card folded. A test that types into the day opens
 * them all first, as a person would tap each one they need.
 *
 * A past day is locked; a test that types into one opens it for the visit
 * first, as a person would tap the lock. Pass keepLocked to leave it shut.
 */
export async function unfold(page: Page, { keepLocked = false } = {}) {
  await expect(page.locator('.fold').first()).toBeVisible()
  if (!keepLocked) await unlock(page)
  const shut = page.locator('.fold .cToggle[aria-expanded="false"]')
  for (let n = await shut.count(); n > 0; n = await shut.count()) {
    await shut.first().click()
  }
}

/** Opens a locked day for this visit, as a tap on the lock does. */
export async function unlock(page: Page) {
  const lock = page.getByRole('button', { name: 'Lock this day' })
  await expect(lock).toBeVisible()
  if ((await lock.getAttribute('aria-pressed')) === 'true') {
    await lock.click()
    await expect(lock).toHaveAttribute('aria-pressed', 'false')
  }
}

/** Opens a chapter of the Sādhana view, folded to its finding until it is asked for. */
export async function openChapter(page: Page, name: string) {
  const chapter = page.locator('details.chap', { has: page.getByRole('heading', { name, exact: true, level: 2 }) })
  await chapter.locator('> summary').click()
  await expect(chapter).toHaveAttribute('open', '')
}

/**
 * Settings lists each box as one line where the room is narrow; a tap opens
 * its fields. Where the fields are all in view there is nothing to open.
 */
export async function openBox(page: Page, name: string) {
  const line = page.getByRole('button', { name: new RegExp(`^Change ${name}`) })
  await expect(page.locator('.boxes .on').first()).toBeVisible()
  if ((await line.isVisible()) && (await line.getAttribute('aria-expanded')) === 'false') await line.click()
}
