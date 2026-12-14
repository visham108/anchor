import { expect, type Page } from '@playwright/test'

/**
 * Today opens with every card folded. A test that types into the day opens
 * them all first, as a person would tap each one they need.
 */
export async function unfold(page: Page) {
  await expect(page.locator('.fold').first()).toBeVisible()
  const shut = page.locator('.fold .cToggle[aria-expanded="false"]')
  for (let n = await shut.count(); n > 0; n = await shut.count()) {
    await shut.first().click()
  }
}
