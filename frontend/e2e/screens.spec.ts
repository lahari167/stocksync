/**
 * Visits every screen at phone, tablet and desktop sizes against the seeded
 * demo store, saves screenshots to e2e/screenshots, and fails on horizontal
 * page overflow or console errors.
 */
import { expect, test, type Page } from '@playwright/test'
import { signInDemo } from './helpers'

const VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'desktop', width: 1440, height: 900 },
]

function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('console', (m) => {
    // The silent session probe on public pages answers 401 by design.
    if (m.type() === 'error' && !m.text().includes('status of 401')) errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  return errors
}

async function capture(page: Page, viewport: string, name: string) {
  await page.waitForLoadState('networkidle')
  await expect(page.locator('.animate-pulse')).toHaveCount(0)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect.soft(overflow, `${name} @ ${viewport} scrolls horizontally`).toBeLessThanOrEqual(0)
  await page.screenshot({ path: `e2e/screenshots/${viewport}-${name}.png`, fullPage: true })
}

async function firstHref(page: Page, apiPath: string): Promise<number> {
  const token = await page.evaluate(async () => {
    const r = await fetch('/api/auth/refresh', { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest' } })
    return (await r.json()).access as string
  })
  const res = await page.request.get(`/api${apiPath}`, { headers: { Authorization: `Bearer ${token}` } })
  return (await res.json()).results[0].id as number
}

for (const vp of VIEWPORTS) {
  test(`screens at ${vp.name}`, async ({ page }) => {
    test.setTimeout(180_000)
    await page.setViewportSize({ width: vp.width, height: vp.height })
    const errors = watchErrors(page)

    for (const [name, url] of [
      ['landing', '/'],
      ['login', '/login'],
      ['register', '/register'],
    ] as const) {
      await page.goto(url)
      await expect(page.getByRole('heading').first()).toBeVisible()
      await capture(page, vp.name, name)
    }

    await signInDemo(page, 'Owner')
    await capture(page, vp.name, 'dashboard')

    const product = await firstHref(page, '/products?ordering=-sold')
    const order = await firstHref(page, '/orders?status=fulfilled')
    const supplier = await firstHref(page, '/suppliers?ordering=name')
    const po = await firstHref(page, '/purchase-orders?status=partially_received')

    for (const [name, url] of [
      ['products', '/app/products'],
      ['product-detail', `/app/products/${product}`],
      ['product-new', '/app/products/new'],
      ['product-edit', `/app/products/${product}/edit`],
      ['orders', '/app/orders'],
      ['order-new', '/app/orders/new'],
      ['order-detail', `/app/orders/${order}`],
      ['invoice', `/app/orders/${order}/invoice`],
      ['suppliers', '/app/suppliers'],
      ['supplier-detail', `/app/suppliers/${supplier}`],
      ['purchase-orders', '/app/purchase-orders'],
      ['purchase-order-new', '/app/purchase-orders/new'],
      ['purchase-order-receive', `/app/purchase-orders/${po}`],
      ['analytics', '/app/analytics'],
      ['audit', '/app/audit'],
      ['settings', '/app/settings'],
      ['settings-team', '/app/settings?tab=team'],
    ] as const) {
      await page.goto(url)
      await expect(page.getByRole('heading').first()).toBeVisible()
      await capture(page, vp.name, name)
    }

    if (vp.name === 'mobile') {
      await page.goto('/app')
      await page.getByRole('button', { name: 'Open navigation' }).click()
      await expect(page.getByRole('dialog', { name: 'Navigation' })).toBeVisible()
      await page.screenshot({ path: 'e2e/screenshots/mobile-navigation.png' })
    }
    expect(errors).toEqual([])
  })
}
