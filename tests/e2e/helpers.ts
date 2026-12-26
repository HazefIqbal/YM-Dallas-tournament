import { expect, type Page } from '@playwright/test'

export const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
export async function signIn(page: Page, email: string) {
  page.on('console', (m) => { if (m.type() === 'error') console.log(`[browser] ${m.text().slice(0, 600)}`) })
  await page.goto('./#/admin')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('password123')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Tournaments', exact: true })).toBeVisible()
}
export const tab = (page: Page, name: string) => page.getByRole('group', { name: 'Tournament sections' }).getByRole('button', { name }).click()
export const confirm = (page: Page, name: string) => page.getByRole('dialog').getByRole('button', { name, exact: true }).click()
export const tap = async (page: Page, name: string, times = 1) => { for (let i = 0; i < times; i++) await page.getByRole('dialog').getByRole('button', { name, exact: true }).click() }
/** The page body must never scroll sideways. */
export const noOverflow = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)

/** From an open "ready" match: start, score and finish. */
export async function play(page: Page, match: number, a: number, b: number) {
  await page.getByRole('button', { name: new RegExp(`^Match ${match},`) }).click()
  const d = page.getByRole('dialog')
  await d.getByRole('button', { name: 'Start game' }).click()
  const inputs = d.getByRole('textbox', { name: /score$/ })
  await inputs.nth(0).fill(String(a))
  await inputs.nth(1).fill(String(b))
  await d.getByRole('button', { name: /^Finish: / }).click()
  await expect(d).toBeHidden()
}
