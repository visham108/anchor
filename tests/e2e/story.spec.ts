import { expect, test, type Page } from '@playwright/test'
import { unfold } from './fold'

/** A Tuesday, after Story time joined on 24 December 2026. */
test.beforeEach(async ({ page }) => {
  await page.clock.setSystemTime(new Date('2026-12-29T12:00:00'))
})

async function story(page: Page, date: string, minutes: number) {
  await page.goto(`/#/day/${date}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`${Number(date.slice(8))} `)
  await unfold(page)
  await page.getByLabel('Story time minutes').fill(String(minutes))
}

const box = (page: Page) => page.getByRole('listitem').filter({ hasText: 'Story time' }).first()

test('Story time sits in Family with 15 minutes, and counts in the day', async ({ page }) => {
  await story(page, '2026-12-28', 10)
  await expect(box(page)).toContainText('5m to go')
  await page.getByLabel('Story time minutes').fill('15')
  await expect(box(page)).toContainText('Minimum met')
  const family = page.locator('.cgroup').filter({ hasText: 'Story time' })
  await expect(family).toContainText('Family')
  await expect(family).toContainText('Teaching children')
})

test('a day from before it joined is not asked for it, but keeps time put there', async ({ page }) => {
  await page.goto('/#/day/2026-12-23')
  await unfold(page)
  await expect(box(page)).toContainText('Not asked for on this day')
  await page.getByLabel('Story time minutes').fill('20')
  await expect(box(page)).toContainText('20m given')
})

test('its time reaches Home, the Day lens and Catch up', async ({ page }) => {
  await story(page, '2026-12-26', 15)
  await story(page, '2026-12-28', 25)
  await page.goto('/#/')
  await expect(page.getByRole('heading', { name: 'Where the day goes' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Where the day goes' })).toContainText('Family1m')

  await page.goto('/#/insights?lens=day&over=7')
  await expect(page.locator('.ins')).toContainText('Story time')

  await page.getByRole('button', { name: 'Catch up', exact: true }).click()
  const row = page.locator('.cuRow').filter({ hasText: 'Story time' })
  // The 26th and 28th given, the 27th missed: the long day covers part of it.
  await expect(row).toContainText('1 of 3 days missed')
  await expect(row).toContainText('40mof 45m')
  await expect(row).toContainText('5mshort')
})

test('a record made before it existed is given the box, and told once', async ({ page }) => {
  await page.goto('/#/settings')
  await expect(page.getByLabel('Story time category')).toHaveValue('f')
  await page.waitForTimeout(900)
  // The record as an older Anchor left it: no such box, and never offered one.
  await page.evaluate(() => new Promise<void>((done, fail) => {
    const open = indexedDB.open('anchor')
    open.onerror = () => fail(open.error)
    open.onsuccess = () => {
      const tx = open.result.transaction('meta', 'readwrite')
      const meta = tx.objectStore('meta')
      const boxes = meta.get('activities')
      const config = meta.get('config')
      config.onsuccess = () => {
        meta.put((boxes.result as Array<{ id: string }>).filter((a) => a.id !== 'story'), 'activities')
        meta.put({ ...config.result, knownBoxes: config.result.knownBoxes.filter((id: string) => id !== 'story') }, 'config')
      }
      tx.oncomplete = () => { open.result.close(); done() }
    }
  }))
  await page.reload()
  await expect(page.getByText('New box added: Story time.')).toBeVisible()
  await expect(page.getByLabel('Story time category')).toHaveValue('f')
  await page.waitForTimeout(900)
  await page.reload()
  await expect(page.getByLabel('Story time category')).toHaveValue('f')
  await expect(page.getByText('New box added')).toHaveCount(0)
})
