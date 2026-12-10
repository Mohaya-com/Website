import { expect, type Page } from '@playwright/test';

/** يفتح شاشة ويتأكد من عدم وجود أخطاء في وحدة التحكم. */
export async function open(page: Page, path: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/EventSource|net::ERR_ABORTED/.test(m.text())) errors.push(m.text());
  });
  await page.goto(path);
  return errors;
}

export async function expectPressed(page: Page, group: string, name: string) {
  const g = page.getByRole('group', { name: group });
  await expect(g.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
  for (const b of await g.getByRole('button').all()) {
    const label = (await b.textContent())?.trim();
    if (label !== name) await expect(b).toHaveAttribute('aria-pressed', 'false');
  }
}
