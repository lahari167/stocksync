import { expect, test } from '@playwright/test'
import { addProduct, createWorkspace, expectStock, openProduct, signInDemo, startOrder } from './helpers'

test('register, stock a product, sell it, invoice it and audit an adjustment', async ({ page }) => {
  await createWorkspace(page)
  await addProduct(page, { name: 'Stoneware Mug', sku: 'MUG-1', price: '18.00', cost: '6.00', stock: '10' })
  await expectStock(page, { 'On hand': 10, Reserved: 0, Available: 10 })

  await startOrder(page, 'Olivia Chen', 'Stoneware Mug', '3')
  await page.getByRole('button', { name: 'Create order' }).click()
  await expect(page.getByRole('heading', { name: /SO-1001/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: /Pending/ })).toBeVisible()

  await openProduct(page, 'Stoneware Mug')
  await expectStock(page, { 'On hand': 10, Reserved: 3, Available: 7 })

  await page.getByRole('link', { name: 'Orders', exact: true }).click()
  await page.getByRole('link', { name: 'SO-1001' }).click()
  await page.getByRole('button', { name: 'Confirm order' }).click()
  await page.getByRole('button', { name: 'Mark fulfilled' }).click()
  await expect(page.getByRole('heading', { name: /Fulfilled/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancel order' })).toHaveCount(0)

  await page.getByRole('link', { name: 'Invoice' }).click()
  await expect(page.getByRole('heading', { name: 'Invoice' })).toBeVisible()
  await expect(page.getByRole('article')).toContainText('$54.00')
  await expect(page.getByRole('button', { name: 'Print or save PDF' })).toBeVisible()
  await page.getByRole('link', { name: /Back to SO-1001/ }).click()

  await openProduct(page, 'Stoneware Mug')
  await expectStock(page, { 'On hand': 7, Reserved: 0, Available: 7, Sold: 3 })

  await page.getByRole('button', { name: 'Adjust stock' }).click()
  const dialog = page.getByRole('dialog', { name: 'Adjust stock' })
  await dialog.getByRole('spinbutton', { name: 'Quantity' }).fill('2')
  await expect(dialog.getByRole('button', { name: 'Save adjustment' })).toBeDisabled() // reason is mandatory
  await dialog.getByRole('combobox', { name: /Reason/ }).selectOption('damaged')
  await dialog.getByRole('button', { name: 'Save adjustment' }).click()
  await expectStock(page, { 'On hand': 5, Available: 5 })
  await expect(page.getByRole('table', { name: 'Stock history' })).toContainText('Damaged')

  await page.getByRole('link', { name: 'Audit log' }).click()
  await expect(page.getByRole('table', { name: 'Audit log' })).toContainText('Adjusted MUG-1 by -2')

  await page.getByRole('link', { name: 'Overview' }).click()
  await expect(page.getByRole('region', { name: 'Key figures' })).toContainText('$54.00')
  await expect(page.getByRole('region', { name: 'Key figures' })).toContainText('$36.00') // gross profit

  // The session survives a reload through the refresh cookie.
  await page.reload()
  await expect(page.getByRole('heading', { name: /Good to see you/ })).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.goto('/app')
  await expect(page.getByRole('heading', { name: 'Sign in to StockSync' })).toBeVisible()
})

test('overselling is refused and cancelling releases reserved stock', async ({ page }) => {
  await createWorkspace(page)
  await addProduct(page, { name: 'Walnut Board', sku: 'BRD-1', price: '85.00', cost: '38.00', stock: '2' })

  await startOrder(page, 'Marcus Hill', 'Walnut Board', '3')
  await expect(page.getByText('not enough stock', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Create order' }).click()
  await expect(page.getByRole('alert')).toContainText('Not enough stock')

  await page.getByRole('spinbutton', { name: 'Quantity for Walnut Board' }).fill('2')
  await page.getByRole('button', { name: 'Create order' }).click()
  await expect(page.getByRole('heading', { name: /SO-1001/ })).toBeVisible()

  await openProduct(page, 'Walnut Board')
  await expectStock(page, { Reserved: 2, Available: 0 })

  await page.getByRole('link', { name: 'Orders', exact: true }).click()
  await page.getByRole('link', { name: 'SO-1001' }).click()
  await page.getByRole('button', { name: 'Cancel order' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Reason' }).fill('Customer changed their mind')
  await dialog.getByRole('button', { name: 'Cancel order' }).click()
  await expect(page.getByRole('heading', { name: /Cancelled/ })).toBeVisible()

  await openProduct(page, 'Walnut Board')
  await expectStock(page, { 'On hand': 2, Reserved: 0, Available: 2 })
})

test('supplier, purchase order and partial then full receiving', async ({ page }) => {
  await createWorkspace(page)
  await addProduct(page, { name: 'Linen Towel', sku: 'TWL-1', price: '22.00', cost: '7.00', stock: '0' })

  await page.getByRole('link', { name: 'Suppliers', exact: true }).click()
  await page.getByRole('link', { name: 'Add supplier' }).first().click()
  await page.getByRole('textbox', { name: /^Supplier name/ }).fill('Northfield Textiles')
  await page.getByRole('button', { name: 'Add supplier' }).click()
  await expect(page.getByRole('heading', { name: 'Northfield Textiles' })).toBeVisible()

  await page.getByRole('link', { name: 'New purchase order' }).click()
  await page.getByRole('combobox', { name: 'Add product' }).fill('Linen')
  await page.getByRole('option', { name: /Linen Towel/ }).click()
  await page.getByRole('spinbutton', { name: 'Quantity for Linen Towel' }).fill('10')
  await page.getByRole('button', { name: 'Place order' }).click()
  await expect(page.getByRole('heading', { name: /PO-00001/ })).toBeVisible()

  const qty = page.getByRole('spinbutton', { name: 'Receive quantity for Linen Towel' })
  await qty.fill('11')
  await expect(page.getByRole('button', { name: 'Receive 11 units' })).toBeDisabled()
  await qty.fill('4')
  await page.getByRole('button', { name: 'Receive 4 units' }).click()
  await expect(page.getByRole('heading', { name: /Partially received/ })).toBeVisible()
  await expect(page.getByText('of 6 outstanding')).toBeVisible()

  await page.getByRole('button', { name: 'Fill all outstanding' }).click()
  await page.getByRole('button', { name: 'Receive 6 units' }).click()
  await expect(page.getByRole('heading', { name: /PO-00001.*Received/ })).toBeVisible()

  await openProduct(page, 'Linen Towel')
  await expectStock(page, { 'On hand': 10, Available: 10 })
  await page.getByRole('link', { name: 'Suppliers', exact: true }).click()
  await expect(page.getByRole('table', { name: 'Suppliers' })).toContainText('$70.00')
})

test('CSV import, search, export and archive', async ({ page }) => {
  await createWorkspace(page)
  await page.getByRole('link', { name: 'Products', exact: true }).click()
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  const dialog = page.getByRole('dialog')

  await dialog.getByLabel('CSV file').setInputFiles({
    name: 'bad.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('sku,name,unit_price,unit_cost\nA-1,,x,1\n'),
  })
  await dialog.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('Nothing was imported')

  await dialog.getByLabel('CSV file').setInputFiles({
    name: 'good.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'sku,name,category,unit_price,unit_cost,quantity\nA-1,Candle,Home,34,11.5,20\nA-2,Notebook,Paper,19,5.6,3\n',
    ),
  })
  await dialog.getByRole('button', { name: 'Import', exact: true }).click()
  const table = page.getByRole('table', { name: 'Products' })
  await expect(table.getByRole('link', { name: /Candle/ })).toBeVisible()

  await page.getByRole('searchbox', { name: 'Search products' }).fill('note')
  await expect(table.getByRole('link', { name: /Candle/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Clear search' }).click()
  await page.getByRole('radio', { name: 'Low' }).click()
  await expect(table.getByRole('link', { name: /Notebook/ })).toBeVisible()
  await expect(table.getByRole('link', { name: /Candle/ })).toHaveCount(0)
  await page.getByRole('radio', { name: 'All' }).click()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export' }).click()
  expect((await downloadPromise).suggestedFilename()).toMatch(/stocksync-products-\d{8}\.csv/)

  await table.getByRole('link', { name: /Candle/ }).click()
  await page.getByRole('button', { name: 'Archive' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Archive product' }).click()
  await expect(page.getByRole('button', { name: 'Restore' })).toBeVisible()
  await page.getByRole('button', { name: 'Restore' }).click()
  await expect(page.getByRole('button', { name: 'Archive' })).toBeVisible()
})

test('owner adds a team member and edits settings', async ({ page }) => {
  await createWorkspace(page)
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('textbox', { name: 'Tax ID' }).fill('TX-99')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Organization settings saved')).toBeVisible()

  await page.getByRole('tab', { name: 'Team' }).click()
  await page.getByRole('button', { name: 'Add member' }).click()
  const dialog = page.getByRole('dialog')
  const email = `staff-${Date.now()}@example.com`
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Sam Staff')
  await dialog.getByRole('textbox', { name: 'Email' }).fill(email)
  await dialog.getByLabel('Temporary password').fill('copper-meadow-signal-7')
  await dialog.getByRole('button', { name: 'Add member' }).click()
  await expect(page.getByRole('combobox', { name: 'Role for Sam Staff' })).toHaveValue('staff')

  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('copper-meadow-signal-7')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Good to see you, Sam/ })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Audit log' })).toHaveCount(0)
})

test('staff role is limited in the UI and by direct URL', async ({ page }) => {
  await signInDemo(page, 'Staff')
  await expect(page.getByRole('link', { name: 'Audit log' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Products', exact: true }).click()
  await expect(page.getByRole('table', { name: 'Products' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Add product' })).toHaveCount(0)
  await page.goto('/app/products/new')
  await expect(page.getByText('You don’t have access to this page')).toBeVisible()
})

test('demo store can be opened from the landing page', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore the demo store' }).click()
  await expect(page.getByRole('heading', { name: /Good to see you, Maya/ })).toBeVisible()
  await page.getByRole('link', { name: 'Analytics' }).click()
  await page.getByRole('radio', { name: '90 days' }).click()
  await expect(page.getByRole('img', { name: /Revenue and gross profit by week/ })).toBeVisible()
})
