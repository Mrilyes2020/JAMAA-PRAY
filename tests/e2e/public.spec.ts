import { expect, test } from '@playwright/test'

test('Arabic and RTL with a usable registration link and no horizontal page overflow', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar')
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('لنُقم الصلاة معًا')
  await expect(page.getByText('مثال توضيحي')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.getByRole('link', { name: 'انضم الآن' }).click()
  await expect(page).toHaveURL(/\/register$/)
  await expect(page.getByLabel('الاسم واللقب')).toBeVisible()
})
test('anonymous access to staff and prayer deep links goes to login', async ({ page }) => {
  for (const path of ['/admin/users', '/moderator/live', '/app/current']) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/login$/)
  }
  await expect(page.getByLabel('اسم المستخدم', { exact: true })).toBeVisible()
})
test('keyboard focus can reach the FAQ toggle', async ({ page }) => {
  await page.goto('/')
  const question = page.getByText('هل استخدام الموقع مجاني؟', { exact: true })
  await question.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('نعم، استخدام جماعة مجاني.')).toBeVisible()
})
test('built PWA opens an Arabic fallback when it is offline', async ({ page, context }) => {
  test.skip(!process.env.CI || !!process.env.JAMAA_E2E_URL, 'The test requires the CI production preview.')
  await page.goto('/')
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await context.setOffline(true)
  await page.goto('/help')
  await expect(page.getByRole('heading', { name: 'أنت غير متصل بالإنترنت' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
})
test('hosted member persists after reload and can log out', async ({ page }) => {
  const username = process.env.JAMAA_E2E_USERNAME
  const password = process.env.JAMAA_E2E_PASSWORD
  test.skip(!process.env.JAMAA_E2E_URL || !username || !password, 'A configured test backend and dedicated test account are required.')
  await page.goto('/login')
  await page.getByLabel('اسم المستخدم', { exact: true }).fill(username!)
  await page.getByLabel('كلمة المرور', { exact: true }).fill(password!)
  await page.getByRole('button', { name: 'تسجيل الدخول', exact: true }).click()
  await expect(page).toHaveURL(/\/app$/)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'السلام عليكم ورحمة الله وبركاته' })).toBeVisible()
  await page.goto('/app/profile')
  await page.getByRole('button', { name: 'تسجيل الخروج' }).click()
  await expect(page).toHaveURL(/\/login$/)
})
