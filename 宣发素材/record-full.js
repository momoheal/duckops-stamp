async (page) => {
  const url = 'https://duck-extraction-shooter.app.workbuddy.host/?sharecode=7C4ZEJSUQM';
  const canvasShot = (name) => page.screenshot({ path: 'C:/Users/admin/Documents/ChatGPT/duckex/duck-extraction-shooter-game/宣发素材/rec-' + name + '.png' });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);           // 冷启动，让 3D 演示局跑起来
  await canvasShot('00-menu');

  await page.getByRole('button', { name: '正式行动' }).first().click();
  await page.waitForTimeout(900);
  await page.getByRole('button', { name: /下一步/ }).first().click(); // 角色->装备
  await page.waitForTimeout(900);
  await canvasShot('01-equip');
  await page.getByRole('button', { name: /下一步/ }).first().click(); // 装备->战区
  await page.waitForTimeout(900);
  await canvasShot('02-map');
  await page.getByRole('button', { name: '开始行动' }).first().click(); // 进鸭鸭岛
  await page.waitForTimeout(3500);
  await canvasShot('03-raid-start');

  const canvas = page.locator('canvas').first();
  const box = await canvas.boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;

  // --- 一局真实操作：搜刮 -> 交火 -> 贪箱子翻车 -> 撤离 ---
  // 1) 向右侧的集装箱移动并搜索（WASD + E）
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(1600);
  await page.keyboard.up('KeyD');
  await canvasShot('04-move1');

  await page.keyboard.press('KeyE');        // 尝试搜索
  await page.waitForTimeout(1200);
  await canvasShot('05-loot');

  // 2) 鼠标瞄准+开火，打前方的小鸡/敌人
  await page.mouse.move(cx + 160, cy - 40);
  await page.mouse.down();
  await page.waitForTimeout(1800);
  await page.mouse.up();
  await canvasShot('06-fight');

  // 3) 贪箱子：继续往右冲，撞进敌人堆里（翻车镜头）
  await page.keyboard.down('KeyD');
  await page.mouse.move(cx + 260, cy + 20);
  await page.mouse.down();
  await page.waitForTimeout(2600);
  await page.mouse.up();
  await page.keyboard.up('KeyD');
  await canvasShot('07-ambush');

  // 4) 残血撤退：往左跑
  await page.keyboard.down('KeyA');
  await page.waitForTimeout(1500);
  await page.keyboard.up('KeyA');
  await canvasShot('08-retreat');

  // 5) 尝试治疗
  await page.keyboard.press('KeyH');
  await page.waitForTimeout(900);

  const finalInfo = await page.evaluate(() => ({
    txt: document.body.innerText.slice(0, 600),
    canvasCount: document.querySelectorAll('canvas').length
  }));
  await canvasShot('09-final');
  return { finalInfo, box };
}
