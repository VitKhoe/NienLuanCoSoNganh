// Kiểm tra bổ sung: (1) vì sao nút "Lưu dự án" không bấm được, (2) tìm kiếm khớp ở duan.html
import { test } from '@playwright/test';
import fs from 'node:fs';

test.use({ baseURL: process.env.BASE_URL || 'https://localhost:8089', ignoreHTTPSErrors: true });

test('probe', async ({ page }) => {
  const user = { email: 'grader_2892464@test.local', password: 'TestPass@2026' };
  fs.mkdirSync('grading-output', { recursive: true });
  await page.request.post('/login', { data: { email: user.email, password: user.password } });
  const out = {};
  for (const vp of [{ width: 1366, height: 768 }, { width: 375, height: 812 }]) {
    await page.setViewportSize(vp);
    await page.goto('/');
    await page.waitForTimeout(600);
    await page.goto('/pj_detail.html');
    await page.waitForTimeout(1500);
    await page.click('#btnOpenCreateModal');
    await page.waitForTimeout(400);
    out[`saveButton_${vp.width}`] = await page.evaluate(() => {
      const btn = document.querySelector('#formCreateProject [type=submit]');
      const r = btn.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const top = document.elementFromPoint(Math.min(Math.max(cx, 0), innerWidth - 1), Math.min(Math.max(cy, 0), innerHeight - 1));
      const modal = document.getElementById('createProjectModal');
      const ms = getComputedStyle(modal);
      return {
        rect: { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), width: Math.round(r.width) },
        viewportHeight: innerHeight,
        insideViewport: r.top >= 0 && r.bottom <= innerHeight,
        elementOnTop: top ? `${top.tagName.toLowerCase()}${top.id ? '#' + top.id : ''}.${String(top.className).split(' ').slice(0, 2).join('.')}` : null,
        modalStyle: { display: ms.display, opacity: ms.opacity, overflowY: ms.overflowY, position: ms.position },
        modalAnimations: modal.getAnimations({ subtree: true }).length
      };
    });
    out[`scrollToButton_${vp.width}`] = await page.locator('#formCreateProject [type=submit]').click({ trial: true, timeout: 3000 })
      .then(() => 'clickable after auto-scroll').catch((e) => 'NOT clickable: ' + String(e.message).split('\n').slice(0, 6).join(' | ').replace(/\u001b\[\d+m/g, ''));
  }

  // Tìm kiếm ở duan.html với tên dự án đang có
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/duan.html');
  await page.waitForTimeout(1800);
  const names = await page.locator('#projectList .project-item .project-title').allInnerTexts();
  const target = names[0] || '';
  const kw = target.split(' ').slice(0, 2).join(' ');
  await page.fill('#searchProjectInput', kw);
  await page.waitForTimeout(500);
  const after = await page.locator('#projectList .project-item').allInnerTexts();
  out.search_duan = { totalBefore: names.length, keyword: kw, resultCount: after.length, allResultsContainKeyword: after.every((t) => t.toLowerCase().includes(kw.toLowerCase())) };
  fs.writeFileSync('grading-output/probe.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
});
