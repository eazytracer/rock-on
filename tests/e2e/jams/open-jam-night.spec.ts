/**
 * Open Jam night, end to end: one jam from hosting to the saved setlist, the way
 * a real Wednesday goes, through the UI on every device.
 *
 *   Host laptop (Eric) · Sarah's phone (account) · Dana's phone (no account)
 *   · the bar TV · the counter iPad (walk-up Frank)
 *
 * Each step saves a screenshot of every screen in play to
 * `test-results/open-jam-night/` (override with SHOTS_DIR), numbered in order,
 * so the run doubles as a picture of the night. Watch it with
 * `SLOWMO=400 npx playwright test open-jam-night --headed`.
 */
import { mkdirSync } from 'fs'
import { test, expect, type Browser, type Page } from '@playwright/test'
import { getSupabaseAdmin } from '../../fixtures/supabase'
import { SEED, clientAs, loginAs, rpc } from './liveSetup'
import { IPAD, PHONE, TV, resetRateLimits } from './guestSetup'

const SHOTS = process.env.SHOTS_DIR ?? 'test-results/open-jam-night'
const LAPTOP = { width: 1280, height: 860 }
const WAIT = { timeout: 30000 } // realtime, else the poll

test.use({ launchOptions: { slowMo: Number(process.env.SLOWMO ?? 0) } })
test.setTimeout(240_000)

interface State {
  jam: { status: string }
  people: { participant_id: string; name: string; via: string }[]
  items: {
    id: string
    title: string
    hands: { name: string; key: string }[]
  }[]
}

async function device(
  browser: Browser,
  viewport: { width: number; height: number },
  touch = false
) {
  const ctx = await browser.newContext({ viewport, hasTouch: touch })
  return { ctx, page: await ctx.newPage() }
}

/** Up next's cast parts: slots that no longer say Open. */
const filled = (page: Page) =>
  page
    .getByTestId('console-up-next')
    .locator('[data-testid^="slot-"]')
    .filter({ hasNotText: 'Open' })
    .count()

/**
 * From hands opens the first open part that has a hand: take the first hand,
 * n times, waiting for the console to count each one (it picks the part from
 * its current state, so a faster second tap reopens the part just filled).
 */
async function fillFromHands(page: Page, n: number) {
  for (let i = 0; i < n; i++) {
    const before = await filled(page)
    await page.getByTestId('console-from-hands').click()
    await page.locator('[data-testid^="fill-hand-"]').first().click()
    await expect.poll(() => filled(page)).toBe(before + 1)
  }
}

async function typePin(page: Page, pad: string, pin: string) {
  for (const d of pin) await page.getByTestId(`${pad}-key-${d}`).click()
}

test('Open Jam night: host, two phones, the TV and the counter iPad', async ({
  browser,
}) => {
  mkdirSync(SHOTS, { recursive: true })
  await resetRateLimits()
  let n = 0
  const shot = async (page: Page, name: string, settle = 300) => {
    n += 1
    await page.waitForTimeout(settle) // let toasts and sheets settle
    await page.screenshot({
      path: `${SHOTS}/${String(n).padStart(2, '0')}-${name}.png`,
    })
  }

  const eric = await clientAs(SEED.eric)
  const host = await device(browser, LAPTOP)
  const sarah = await device(browser, PHONE, true)
  const dana = await device(browser, PHONE, true)
  const tv = await device(browser, TV)
  const ipad = await device(browser, IPAD, true)
  const all = [host, sarah, dana, tv, ipad]
  const name = `Wednesday Open Jam ${Date.now().toString(36)}`
  let jamId = ''
  let code = ''
  let setlistId = ''
  const state = () => rpc<State>(eric, 'jam_state', { p_event: jamId })
  const item = async (title: string) =>
    (await state()).items.find(i => i.title === title)!.id

  try {
    await test.step('Host plans the jam from the hub', async () => {
      const p = host.page
      await loginAs(p, SEED.eric)
      await p.goto('/jam')
      await p.getByTestId('jam-host-button').click()
      await p.getByTestId('jam-new-name-input').fill(name)
      await p.getByTestId('jam-new-where-input').fill('The Anchor')
      await shot(p, 'host-new-jam')
      await p.getByTestId('jam-new-create').click()
      await expect(p).toHaveURL(/\/jam\/[0-9a-f-]{36}$/)
      await expect(p.getByTestId('jam-title')).toHaveText(name)
      jamId = p.url().split('/').pop()!
      code = (await p.getByTestId('jam-share-code').textContent())!.trim()
      expect(code).toMatch(/[A-Z0-9]/)
    })

    await test.step('Host adds the night’s songs', async () => {
      const p = host.page
      await p.getByTestId('jam-add-songs').click()
      for (const title of ['Plush', 'Zombie', 'Creep']) {
        await p.getByTestId('browser-search-input').fill(title)
        // In the catalog already: add that song. Otherwise add the typed title.
        const row = p.locator('[data-testid^="browser-song-"]').first()
        const typed = p.getByTestId('browser-add-title')
        await expect(row.or(typed)).toBeVisible()
        await ((await typed.isVisible()) ? typed : row).click()
      }
      await expect(p.getByTestId('browser-added-count')).toHaveText('3 added')
      await p.getByTestId('browser-done').click()
      await expect(p.getByTestId('jam-lineup').locator('li')).toHaveCount(3)
      await shot(p, 'host-planned-jam')
    })

    await test.step('Sarah joins with the code on her phone', async () => {
      const p = sarah.page
      await loginAs(p, SEED.sarah)
      await p.goto(`/j/${code}`)
      await shot(p, 'sarah-jam-preview')
      await p.getByTestId('jam-join-button').click()
      await p.getByTestId('jam-join-parts-bass').click()
      await p.getByTestId('jam-join-parts-next').click()
      // Her jam songs, if she has some (share them), else skip.
      const confirm = p.getByTestId('jam-join-confirm')
      const skip = p.getByTestId('jam-join-skip')
      await expect(confirm.or(skip)).toBeVisible()
      await ((await confirm.isVisible()) ? confirm : skip).click()
      await expect(p).toHaveURL(new RegExp(`/jam/${jamId}$`))
      await shot(p, 'sarah-in-the-jam')
    })

    await test.step('Host goes live and puts the jam on the bar TV', async () => {
      const p = host.page
      await p.goto(`/jam/${jamId}/live`)
      await expect(p.getByTestId('jam-console-page')).toBeVisible()
      await p.getByTestId('console-go-live').click()
      await p.getByTestId('confirm-dialog-confirm').click()
      await expect(p.getByTestId('console-up-next-title')).toHaveText('Plush')
      await shot(p, 'host-console-live')

      await tv.page.goto(`/j/${code}/tv`)
      await expect(tv.page.getByTestId('jam-tv-page')).toBeVisible()
      await expect(tv.page.getByTestId('jam-tv-code')).toBeVisible()
      await shot(tv.page, 'tv-come-play')
    })

    await test.step('Dana joins from her phone without an account', async () => {
      const p = dana.page
      await p.goto(`/j/${code}`)
      await expect(p.getByTestId('web-guest-arriving')).toBeVisible()
      await p.getByTestId('web-guest-name-input').fill('Dana')
      await p.getByTestId('web-guest-parts-guitar').click()
      await shot(p, 'dana-join')
      await p.getByTestId('web-guest-join-button').click()
      await expect(p.getByTestId('web-guest-me')).toContainText("You're Dana")

      const zombie = p.getByTestId(
        `guest-song-${await item('Zombie')}-hand-guitar`
      )
      await zombie.click()
      await expect(zombie).toHaveText(/Hand up · Guitar/)

      await p.getByTestId('web-guest-request-button').click()
      await p.getByTestId('web-guest-pitch-title-input').fill('Gimme Shelter')
      await p
        .getByTestId('web-guest-pitch-artist-input')
        .fill('The Rolling Stones')
      await p.getByTestId('web-guest-pitch-send').click()
      await expect(p.locator('[data-title="Gimme Shelter"]')).toBeVisible()
      await shot(p, 'dana-hand-and-pitch')
    })

    await test.step('Host pairs the counter iPad; Frank walks up', async () => {
      const p = host.page
      await p.getByTestId('jam-start-kiosk').click()
      const pairing = (await p
        .getByTestId('kiosk-pairing-code')
        .textContent())!.trim()
      await shot(p, 'host-kiosk-pairing')
      await p.getByTestId('kiosk-start-done').click()

      const i = ipad.page
      await i.goto('/kiosk')
      await i.getByTestId('kiosk-pairing-input').fill(pairing)
      await i.getByTestId('kiosk-pairing-submit').click()
      await typePin(i, 'kiosk-set-pin-pad', '1234')
      await typePin(i, 'kiosk-set-pin-pad', '1234')
      await expect(i.getByTestId('kiosk-jam-name')).toHaveText(name)
      await shot(i, 'ipad-sign-up')
      await i.getByTestId('kiosk-name-input').fill('Frank')
      await i.getByTestId('kiosk-parts-vox').click()
      await i.getByTestId('kiosk-next').click()
      await i.getByTestId(`kiosk-song-${await item('Plush')}-raise`).click()
      await i.getByTestId('kiosk-done-button').click()
      await expect(i.getByTestId('kiosk-done')).toContainText(
        "You're on, Frank."
      )
      await shot(i, 'ipad-youre-on')
    })

    await test.step('Host approves Dana’s pitch and queues it', async () => {
      const p = host.page
      const pitch = p
        .getByTestId('console-pitches')
        .locator('li', { hasText: 'Gimme Shelter' })
      await expect(pitch).toBeVisible(WAIT)
      await pitch.getByTestId('pitch-approve').click()
      await pitch.getByTestId('pitch-queue').click()
      await expect(
        p.getByTestId('console-after').locator('[data-item-id] b')
      ).toContainText(['Gimme Shelter'])
    })

    await test.step('Host asks the room; Sarah says I’m in', async () => {
      const p = host.page
      // Sarah's phone on the jam's Tonight view.
      await sarah.page.goto(`/jam/${jamId}`)
      await expect(sarah.page.getByTestId('jam-tonight')).toBeVisible()
      await p.getByTestId('console-ask-room').click()
      const nudge = sarah.page.getByTestId('tonight-nudge')
      await expect(nudge).toContainText('Plush needs', WAIT)
      await shot(sarah.page, 'sarah-nudge')
      await nudge.getByTestId('nudge-in').click()
      await expect(p.getByTestId('console-hands')).toContainText('Sarah', WAIT)
    })

    await test.step('Host casts Plush from the hands and calls it up', async () => {
      const p = host.page
      const card = p.getByTestId('console-up-next')
      await fillFromHands(p, 2)
      await expect(card).toContainText('Sarah')
      await expect(card).toContainText('Frank')
      await shot(p, 'host-up-next-cast')
      await p.getByTestId('console-call-up').click()
      await expect(p.getByTestId('console-on-stage-title')).toHaveText('Plush')
      await expect(p.getByTestId('console-up-next-title')).toHaveText('Zombie')
      await shot(p, 'host-plush-on-stage')

      await expect(tv.page.getByTestId('jam-tv-stage-title')).toHaveText(
        'Plush',
        WAIT
      )
      await expect(tv.page.getByTestId('jam-tv-page')).not.toContainText('@')
      await expect(tv.page.getByTestId('jam-tv-stage-title')).toBeVisible(WAIT)
      await shot(tv.page, 'tv-on-stage', 0)
    })

    await test.step('Next up: Zombie with Dana on guitar', async () => {
      const p = host.page
      await fillFromHands(p, 1)
      await expect(p.getByTestId('console-up-next')).toContainText('Dana')
      await p.getByTestId('console-call-up').click()
      await expect(p.getByTestId('console-on-stage-title')).toHaveText('Zombie')
      await expect(tv.page.getByTestId('jam-tv-stage-title')).toHaveText(
        'Zombie',
        WAIT
      )
      await shot(dana.page, 'dana-on-stage')
      await expect(tv.page.getByTestId('jam-tv-stage-title')).toBeVisible(WAIT)
      await shot(tv.page, 'tv-zombie', 0)
    })

    await test.step('Host ends the night; guest names are gone', async () => {
      const p = host.page
      await p.getByTestId('console-end').click()
      await p.getByTestId('confirm-dialog-confirm').click()
      await expect(p).toHaveURL(new RegExp(`/jam/${jamId}$`))
      await expect(p.getByTestId('jam-ended-summary')).toContainText('played')
      await shot(p, 'host-jam-ended')

      await expect(dana.page.getByTestId('web-guest-ended')).toBeVisible(WAIT)
      await expect(dana.page.getByText('Dana')).toHaveCount(0)
      await shot(dana.page, 'dana-jam-ended')
      await expect(tv.page.getByTestId('jam-tv-ended')).toBeVisible(WAIT)
      await shot(tv.page, 'tv-ended')

      const names = (await state()).people.map(x => x.name ?? '')
      expect(names.join(' ')).not.toMatch(/Dana|Frank/)
    })

    await test.step('Host saves tonight as a setlist', async () => {
      const p = host.page
      await expect(p.getByTestId('jam-played')).toContainText('Plush')
      await p.getByTestId('jam-save-setlist').click()
      await p.getByTestId('jam-save-setlist-personal').click()
      await expect(p).toHaveURL(/\/setlists\/[0-9a-f-]{36}$/)
      setlistId = p.url().split('/').pop()!
      await expect(p.getByText('Plush').first()).toBeVisible()
      await shot(p, 'host-tonight-setlist')
    })
  } finally {
    for (const d of all) await d.ctx.close()
    const admin = await getSupabaseAdmin()
    if (setlistId) await admin.from('setlists').delete().eq('id', setlistId)
    if (jamId) await admin.from('events').delete().eq('id', jamId)
  }
})
