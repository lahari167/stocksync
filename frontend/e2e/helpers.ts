import { expect, type Page } from '@playwright/test'

export const DEMO_PASSWORD = 'stocksync-demo'

let n = 0
export function unique(prefix: string) {
  n += 1
  return `${prefix}-${Date.now().toString(36)}-${n}`
}

export async function signInDemo(page: Page, role: 'Owner' | 'Manager' | 'Staff') {
  await page.goto('/login')
  await page.getByRole('button', { name: role, exact: true }).click()
  await expect(page.getByRole('heading', { name: /Good to see you/ })).toBeVisible()
}

/** Register a fresh workspace and walk through onboarding. */
export async function createWorkspace(page: Page) {
  const id = unique('shop')
  await page.goto('/register')
  await page.getByLabel('Business name').fill(`Test ${id}`)
  await page.getByLabel('Your name').fill('Robin Vale')
  await page.getByLabel('Work email').fill(`${id}@example.com`)
  await page.getByLabel('Password').fill('quiet-harbor-lantern-42')
  await page.getByRole('button', { name: 'Create workspace' }).click()
  await expect(page.getByRole('heading', { name: 'Tell us about your business' })).toBeVisible()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Category name').fill('Kitchen')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Remove Kitchen' })).toBeVisible()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Go to StockSync' }).click()
  await expect(page.getByRole('heading', { name: /Good to see you, Robin/ })).toBeVisible()
}

export async function addProduct(
  page: Page,
  product: { name: string; sku: string; price: string; cost: string; stock: string },
) {
  await page.getByRole('link', { name: 'Products', exact: true }).click()
  await page.getByRole('link', { name: 'Add product' }).first().click()
  await page.getByRole('textbox', { name: /^Name/ }).fill(product.name)
  await page.getByRole('textbox', { name: /^SKU/ }).fill(product.sku)
  await page.getByRole('spinbutton', { name: /^Price/ }).fill(product.price)
  await page.getByRole('spinbutton', { name: /^Unit cost/ }).fill(product.cost)
  await page.getByRole('spinbutton', { name: 'Opening stock' }).fill(product.stock)
  await page.getByRole('button', { name: 'Create product' }).click()
  await expect(page.getByRole('heading', { name: new RegExp(product.name) })).toBeVisible()
}

/** Reads the On hand / Reserved / Available / Sold strip on a product page. */
export async function expectStock(page: Page, values: Partial<Record<'On hand' | 'Reserved' | 'Available' | 'Sold', number>>) {
  const strip = page.getByRole('region', { name: 'Stock position' })
  for (const [label, value] of Object.entries(values)) {
    const cell = strip.locator('div').filter({ has: page.getByText(label, { exact: true }) }).last()
    await expect(cell.locator('p').nth(1)).toHaveText(String(value))
  }
}

export async function openProduct(page: Page, name: string) {
  await page.getByRole('link', { name: 'Products', exact: true }).click()
  await page.getByRole('searchbox', { name: 'Search products' }).fill(name)
  await page.getByRole('table', { name: 'Products' }).getByRole('link', { name: new RegExp(name) }).click()
}

export async function startOrder(page: Page, customer: string, productName: string, quantity: string) {
  await page.getByRole('link', { name: 'Orders', exact: true }).click()
  await page.getByRole('link', { name: 'New order' }).click()
  await page.getByRole('combobox', { name: 'Add product' }).fill(productName)
  await page.getByRole('option', { name: new RegExp(productName) }).click()
  await page.getByRole('spinbutton', { name: `Quantity for ${productName}` }).fill(quantity)
  await page.getByRole('textbox', { name: /^Name/ }).fill(customer)
}
