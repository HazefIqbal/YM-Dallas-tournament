import { expect, test } from '@playwright/test'
import { play, signIn } from './helpers'

test('double elimination demo plays through to a champion', async ({ browser }) => {
  test.setTimeout(90_000)
  const page = await browser.newPage()
  await signIn(page, 'owner@example.com')
  await page.getByRole('button', { name: 'Create demo' }).click()
  await expect(page.getByRole('heading', { name: 'Demo tournament' })).toBeVisible()
  for (let n = 1; n <= 12; n++) await play(page, n, n === 12 ? 10 : 21, 15)
  await expect(page.getByText('Champion', { exact: true })).toHaveCount(0)
  await play(page, 13, 30, 28) // deciding final
  await expect(page.getByText('Champion', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'View page' }).click()
  await expect(page.getByText('Only organizers can see this.', { exact: false })).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(13)
  for (const [view, count] of [["Winners'", 6], ["Losers'", 5], ['Finals', 2]] as const) {
    await page.getByRole('button', { name: view, exact: true }).click()
    await expect(page.getByRole('article')).toHaveCount(count)
  }
  await page.getByRole('button', { name: 'Matches', exact: true }).click()
  await expect(page.getByText('Deciding final', { exact: false })).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export' }).click()
  expect((await download).suggestedFilename()).toBe('demo-matches.csv')
})
