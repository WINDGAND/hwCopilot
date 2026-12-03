import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('onboarding creates a library and reaches the main app', async () => {
  const userData = mkdtempSync(join(tmpdir(), 'se-e2e-'));
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, SE_USER_DATA_DIR: userData }
  });

  try {
    const window = await app.firstWindow();
    await expect(window.getByRole('heading', { name: /把答案/ })).toBeVisible();

    await window.getByLabel('Base URL').fill('https://example.invalid/v1');
    await window.getByLabel('API Key').fill('sk-test');
    await window.getByLabel('聊天模型').fill('chat-model');
    await window.getByLabel('视觉模型').fill('vision-model');
    await window.getByLabel('Embedding 模型').fill('embed-model');

    await window.getByLabel('资料库名称').fill('测试库');
    await window.getByRole('button', { name: '创建', exact: true }).click();
    await expect(window.getByText('资料库已创建')).toBeVisible();

    await window.getByRole('button', { name: '保存并进入' }).click();

    await expect(window.getByText('把问题框进来。')).toBeVisible();
    await expect(window.getByRole('button', { name: /聊天/ })).toBeVisible();
    await expect(window.getByRole('button', { name: /资料库/ })).toBeVisible();
    await expect(window.getByRole('button', { name: /设置/ })).toBeVisible();

    // The floating orb is gone; there is no second always-on-top window.
    expect(app.windows().some((page) => page.url().includes('orb.html'))).toBe(false);
  } finally {
    await app.close();
    rmSync(userData, { recursive: true, force: true });
  }
});
