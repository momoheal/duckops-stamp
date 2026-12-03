async (page) => {
  const url = 'https://duck-extraction-shooter.app.workbuddy.host/?sharecode=7C4ZEJSUQM';
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(url, { waitUntil: 'domcontentloaded' });

  // 冷启动 + 演示局
  await page.waitForTimeout(4000);

  // 正式行动三步向导
  await page.getByRole('button', { name: '正式行动' }).first().click();
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: /下一步/ }).first().click();
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: /下一步/ }).first().click();
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: '开始行动' }).first().click();
  await page.waitForTimeout(4500);   // 进入战局，等教程提示消失

  const canvas = page.locator('canvas').first();
  const box = await canvas.boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;

  // 1) 搜刮：向右移动靠近箱子，按 E 搜索
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(1800);
  await page.keyboard.up('KeyD');
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(1400);
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(1200);

  // 2) 交火：鼠标瞄准 + 开火
  await page.mouse.move(cx + 170, cy - 30);
  await page.mouse.down();
  await page.waitForTimeout(2200);
  await page.mouse.up();
  await page.waitForTimeout(600);

  // 3) 贪箱子翻车：冲向右侧箱子堆，边冲边打，停留挨打
  await page.keyboard.down('KeyD');
  await page.mouse.move(cx + 280, cy + 40);
  await page.mouse.down();
  await page.waitForTimeout(3000);
  await page.mouse.up();
  await page.keyboard.up('KeyD');
  // 停留挨打（翻车感）
  await page.waitForTimeout(2500);

  // 4) 残血撤退：向左跑 + 翻滚
  await page.keyboard.down('KeyA');
  await page.waitForTimeout(2000);
  await page.keyboard.up('KeyA');
  await page.keyboard.press('Space');
  await page.waitForTimeout(800);

  // 5) 治疗尝试（H）
  await page.keyboard.press('KeyH');
  await page.waitForTimeout(1200);

  // 6) 向撤离点方向（右侧 B 点）冲
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(2600);
  await page.keyboard.up('KeyD');
  await page.waitForTimeout(1500);

  const finalInfo = await page.evaluate(() => ({ txt: document.body.innerText.slice(0, 400) }));
  return finalInfo;
}
