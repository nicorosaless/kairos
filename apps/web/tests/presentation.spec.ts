import { test, expect } from '@playwright/test'

test('Presentació interactiva sense modificar l’agenda', async ({ page, request }, info) => {
  const before = await (await request.get('/api/state')).json()
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.setViewportSize({ width: 1366, height: 768 })
  const key = (value: string) => page.keyboard.press(value)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const capture = async (name: string) => {
    await page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' })
    for (const [width, height] of [
      [1366, 768],
      [1280, 720],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height })
      const overflow = await page
        .locator('.show-stage,.kim-root,.mx,.review-list')
        .evaluateAll((nodes) =>
          nodes.map((el) => [
            el.className,
            el.scrollWidth - el.clientWidth,
            el.scrollHeight - el.clientHeight,
          ]),
        )
      for (const [label, x, y] of overflow) {
        expect.soft(x, name + ' width ' + label).toBeLessThanOrEqual(1)
        expect.soft(y, name + ' height ' + width + ' ' + label).toBeLessThanOrEqual(1)
      }
    }
    await page.setViewportSize({ width: 1366, height: 768 })
  }
  await page.goto('/')
  await page.getByRole('link', { name: 'Mode presentació' }).click()
  await expect(page.getByRole('heading', { name: 'Menys viatges a l’hospital.' })).toBeVisible()
  await capture('repte')
  await key('ArrowRight')
  await expect(page.getByRole('heading', { name: 'Comptem dies, no cites.' })).toBeVisible()
  await capture('metrica')
  await key('ArrowRight')
  await expect(page.getByRole('heading', { name: 'Un model, no regles a mà.' })).toBeVisible()
  await capture('model')
  await key('PageDown')
  await expect(page.getByRole('heading', { name: /46 dies-persona/ })).toBeVisible()
  await capture('plan')
  await key('ArrowRight')
  await expect(page.getByRole('slider')).toHaveValue('5')
  await capture('capacity')
  await page.getByRole('slider').press('ArrowLeft')
  await expect(page.getByRole('slider')).toHaveValue('4')
  await page.getByRole('link', { name: /Passa a la demo/ }).click()
  await expect(page.locator('.top > b')).toHaveText('Calendari')
  expect(await (await request.get('/api/state')).json()).toEqual(before)
  expect(errors).toEqual([])
})
