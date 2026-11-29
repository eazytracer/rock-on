/**
 * Home dates a practice by its planned time. Opening the live view records a
 * start time, which can fall days earlier (a peek the night before); Home must
 * not move the practice to that day.
 */
import { test, expect } from '@playwright/test'
import { deleteTestUser } from '../../fixtures/auth'
import { getSupabaseAdmin } from '../../fixtures/supabase'
import {
  seedCalendar,
  daysOut,
  type CalendarSeed,
} from '../../helpers/calendarSeed'

test.describe('Home practice date', () => {
  let seed: CalendarSeed | undefined
  test.afterEach(async () => {
    if (seed) await deleteTestUser(seed.userId)
    seed = undefined
  })

  test('an early start keeps the practice on its planned day', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 })
    seed = await seedCalendar(page)
    const admin = await getSupabaseAdmin()
    await admin
      .from('practice_sessions')
      .update({ start_time: daysOut(-1).toISOString() })
      .eq('id', seed.practice)

    const planned = daysOut(2)
    const weekday = planned.toLocaleDateString(undefined, { weekday: 'long' })
    await page.goto('/')

    const card = page.getByTestId('home-next-practice')
    await expect(card).toContainText(`${weekday} practice`)
    const row = page.getByTestId(`home-upcoming-practice-${seed.practice}`)
    await expect(row).toContainText(`${weekday} practice`)
    await expect(row).toContainText(String(planned.getDate()))
  })
})
