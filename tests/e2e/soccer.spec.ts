import { expect, test, type Browser } from '@playwright/test'
import { confirm, noOverflow, phone, play, signIn, tab, tap } from './helpers'

// These tests build on each other: one tournament from setup to correction.
test.describe.configure({ mode: 'serial' })

test('owner sets up soccer, and the public follows it live', async ({ browser }) => {
  const admin = await browser.newPage()
  const errors: string[] = []
  admin.on('pageerror', (e) => errors.push(e.message))
  await signIn(admin, 'owner@example.com')
  await admin.getByRole('link', { name: /NYE Soccer/ }).click()
  await tab(admin, 'Settings')
  await admin.getByLabel('Elimination').selectOption('single')
  await admin.getByLabel('Third-place game').check()
  await admin.getByRole('button', { name: 'Save settings' }).click()
  await expect(admin.getByText('Settings saved')).toBeVisible()
  await tab(admin, 'Teams')
  await admin.getByRole('button', { name: 'Paste a list' }).click()
  await admin.getByLabel(/One team per line/).fill('1. Falcons\nLions\nWolves\nComets\nKnights\nlions')
  await expect(admin.getByText('1 duplicate skipped.')).toBeVisible()
  await admin.getByRole('button', { name: 'Add 5 teams' }).click()
  await admin.getByRole('button', { name: 'Save teams' }).click()
  await expect(admin.getByText('Teams saved')).toBeVisible()

  await tab(admin, 'Bracket')
  await expect(admin.getByRole('heading', { name: 'Preview' })).toBeVisible()
  await expect(admin.getByRole('article')).toHaveCount(5)
  await admin.getByRole('button', { name: 'Use this bracket' }).click()
  await expect(admin.getByText('Bracket saved')).toBeVisible()

  await tab(admin, 'Schedule')
  await admin.getByLabel('First game').fill('2026-12-31T18:00')
  await admin.getByRole('button', { name: 'Fill times' }).click()
  await admin.getByRole('button', { name: 'Save schedule' }).click()
  await expect(admin.getByText('Schedule saved')).toBeVisible()

  // Unpublished: invisible to the public.
  const visitor = await (await browser.newContext(phone)).newPage()
  visitor.on('pageerror', (e) => errors.push(e.message))
  await visitor.goto('./#/t/nye-soccer')
  await expect(visitor.getByText('Tournament not found')).toBeVisible()
  await admin.getByRole('button', { name: 'Publish', exact: true }).click()
  await confirm(admin, 'Publish')
  await expect(admin.getByRole('button', { name: 'Unpublish' })).toBeVisible()

  await visitor.reload()
  await expect(visitor.getByRole('heading', { name: 'NYE Soccer' })).toBeVisible()
  await expect(visitor.getByText('Live updates on.')).toBeVisible()
  await expect(visitor.getByText('Match 1 · 6:00 PM · Soccer court')).toBeVisible()
  await noOverflow(visitor)

  // A score entered on the admin side reaches the visitor by push, well before the 60s poll.
  await tab(admin, 'Scores')
  await admin.getByRole('button', { name: /^Match 1,/ }).click()
  await tap(admin, 'Start game')
  await tap(admin, 'Add 1 for Comets', 2)
  const card = visitor.getByRole('article', { name: 'Match 1', exact: true })
  await expect(card).toContainText(/Comets\s*2/, { timeout: 5000 })
  await expect(card).toContainText('In progress')

  // A tie cannot finish without penalties.
  await tap(admin, 'Add 1 for Knights', 2)
  await expect(admin.getByRole('button', { name: 'Finish game' })).toBeDisabled()
  await admin.getByLabel('Comets penalties').fill('3')
  await admin.getByLabel('Knights penalties').fill('4')
  await admin.getByRole('button', { name: 'Finish: Knights wins' }).click()
  await expect(visitor.getByRole('article', { name: /^Match [23]$/ }).filter({ hasText: 'Knights' })).toHaveCount(1, { timeout: 5000 })
  expect(errors).toEqual([])
})

test('correcting a result warns before clearing later games', async ({ browser }) => {
  const admin = await (await browser.newContext(phone)).newPage()
  await signIn(admin, 'scores@example.com')
  await expect(admin.getByRole('link', { name: 'New tournament' })).toHaveCount(0)
  await admin.getByRole('link', { name: /NYE Soccer/ }).click()
  await expect(admin.getByRole('button', { name: 'Settings' })).toHaveCount(0)
  await noOverflow(admin)
  for (const [n, a, b] of [[2, 1, 0], [3, 2, 0], [4, 3, 1], [5, 1, 0]] as const) await play(admin, n, a, b)
  await expect(admin.getByText('Champion', { exact: true })).toBeVisible()

  await admin.getByRole('button', { name: /^Match 2,/ }).click()
  const d = admin.getByRole('dialog')
  await d.getByRole('textbox', { name: /score$/ }).nth(1).fill('4')
  await d.getByRole('button', { name: 'Save correction' }).click()
  await expect(d.getByText('This changes games that were already played')).toBeVisible()
  await d.getByRole('button', { name: 'Clear and correct' }).click()
  await expect(d).toBeHidden()
  await expect(admin.getByText('Champion', { exact: true })).toHaveCount(0)
  await tab(admin, 'Log')
  await expect(admin.getByText('Corrected: Match 2')).toBeVisible()
  await expect(admin.getByText('Cleared by an earlier correction', { exact: false }).first()).toBeVisible()
})

test('two people scoring one game cannot overwrite each other', async ({ browser }) => {
  const open = async (b: Browser, email: string) => {
    const page = await (await b.newContext(phone)).newPage()
    await signIn(page, email)
    await page.getByRole('link', { name: /NYE Soccer/ }).click()
    await page.getByRole('button', { name: /Ready to start|^Match [45],/ }).first().click()
    return page
  }
  const one = await open(browser, 'owner@example.com')
  const two = await open(browser, 'scores@example.com')
  await tap(one, 'Start game')
  await expect(one.getByText('Each tap saves automatically').or(one.getByText('Saved'))).toBeVisible()
  // The second phone picks up the started game by itself.
  await expect(two.getByRole('dialog').getByRole('textbox').first()).toBeVisible({ timeout: 5000 })
  // Block live refresh on the second phone, then create a real conflict.
  await two.route('**/rpc/get_tournament', (r) => r.abort())
  const score = one.getByRole('dialog').getByRole('textbox', { name: /score$/ }).first()
  await score.fill('5')
  await expect(one.getByText('Saved')).toBeVisible()
  await one.waitForTimeout(700)
  await two.getByRole('dialog').getByRole('button', { name: /^Add 1/ }).first().click()
  await expect(two.getByText('Someone else just updated this match', { exact: false })).toBeVisible()
  await two.unroute('**/rpc/get_tournament')
  await two.getByRole('button', { name: 'Load latest' }).click()
  await expect(two.getByRole('dialog').getByRole('textbox', { name: /score$/ }).first()).toHaveValue('5')
})

test('public pages work on phones, and bad sign-ins are refused', async ({ browser }) => {
  const page = await (await browser.newContext(phone)).newPage()
  for (const [path, heading] of [['./', 'NYE Bash'], ['./#/live', 'Scores'], ['./#/history', 'History'], ['./#/t/nye-soccer?view=matches', 'NYE Soccer'], ['./#/t/nye-soccer?view=teams', 'NYE Soccer']] as const) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: heading, exact: true }).first()).toBeVisible()
    await noOverflow(page)
  }
  await page.goto('./#/admin')
  await page.getByLabel('Email').fill('owner@example.com')
  await page.getByLabel('Password').fill('wrong')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('That email and password do not match.')).toBeVisible()
})
