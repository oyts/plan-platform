import { expect, type Page } from '@playwright/test';

export async function aiPanel(page: Page, name: '对话' | '草稿预览' | '导入与协作') {
  const tab = page.getByRole('tablist', { name: 'AI 工作区' }).getByRole('tab', { name: new RegExp('^' + name) });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

export async function aiDetails(page: Page) {
  await page.getByRole('button', { name: /^查看明细 ·/ }).first().click();
}

export async function aiPlanningInfo(page: Page) {
  await page.getByRole('button', { name: '查看规划信息', exact: true }).click();
}

export async function aiShelf(page: Page) {
  const toggle = page.getByRole('button', { name: /^(打开|收起)草稿箱$/ });
  await expect(toggle).toBeVisible();
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
}
