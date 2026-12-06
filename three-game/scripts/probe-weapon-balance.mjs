import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const result = await build({
  stdin: { resolveDir: root, contents: `
    import assert from 'node:assert/strict';
    import { Game } from './src/game/game';
    import { LOOT, ITEM_BANDAGE, RARITY_COLORS, WEAPONS, weaponCritical, weaponPassive, weaponItem, lootShotDamage } from './src/game/data';
    import { changeStock, changeWeaponMods, gearSellPrice, modSlots, modsKey, TUNE_TYPES, tuningPrice, tunesForWeapon, WEAPON_CACHE_LOOT } from './src/game/warehouse';
    import { buildGunModel } from './src/game/gun-models';

    for (const id of Object.keys(WEAPONS)) {
      const mods = tunesForWeapon(id);
      assert.equal(new Set(mods.map(mod => tuningPrice(weaponItem(id), mod))).size, mods.length, id);
      assert.equal(modSlots(id), WEAPONS[id].rarity >= 4 ? 3 : 2);
    }
    const sniper = { id: 'w_sniper', tuned: false };
    assert.equal(changeWeaponMods(sniper, { type: 'tune', gear: sniper, mod: 'drum' }), undefined);
    const tuned = changeWeaponMods(sniper, { type: 'tune', gear: sniper, mod: 'mag' });
    assert.equal(modsKey(tuned.mods), 'mag');
    assert.deepEqual(changeStock(changeStock([{ ...sniper, count: 2 }], sniper, -1), tuned, 1).map(row => row.count), [1, 1]);
    assert.equal(gearSellPrice(tuned), (88000 + 15900) / 2);
    assert.deepEqual(weaponCritical(weaponPassive('dmr')), { rate: .15, mult: 3 });
    assert.deepEqual(weaponCritical(weaponPassive('sniper')), { rate: .24, mult: 2.2 });
    const models = ['glock', 'magnum', 'blackstar', 'scraplauncher', 'aug', 'famas', 'qbz'];
    for (const id of models) {
      assert.ok(buildGunModel(id).muzzle);
    }
    for (const mod of TUNE_TYPES) {
      const id = Object.keys(WEAPONS).find(id => tunesForWeapon(id).includes(mod));
      assert.ok(buildGunModel(id, [mod]).group.getObjectByName('tuning:' + mod)?.children.length ||
        (mod === 'mag' && buildGunModel(id, [mod]).group.getObjectByName('tuning:mag')), mod);
    }

    const game = new Game({ play() {} }, {});
    game.startRange();
    const shot = (id, mods) => {
      const weapon = game.makeWeapon(id, mods);
      game.playerFire(weapon);
      return game.bullets.at(-1);
    };
    // Force a crit, then pass through the real target damage calculation while stunned.
    const random = Math.random;
    const captain = game.spawnEnemy('harborBoss', 500, 500);
    captain.special = 'stun';
    captain.armor = 0;
    Math.random = () => 0;
    const crit = shot('barrett', ['damage', 'match']);
    Math.random = random;
    assert.equal(crit.crit, true);
    game.damageEnemy(captain, crit.dmg, 1, 0, true, captain.x, captain.y, false, 0, 'weapon', crit);
    assert.equal(captain.hp, 704 * .6);

    const target = game.spawnEnemy('elite', 600, 600);
    const ember = shot('glock');
    game.damageEnemy(target, 1, 1, 0, false, target.x, target.y, false, 0, 'weapon', ember);
    const hp = target.hp, armor = target.armor;
    game.updateEnemy(target, 1);
    const burnOneSecond = hp - target.hp;
    assert.ok(Math.abs(burnOneSecond - 8) < 1e-8);
    assert.equal(target.armor, armor);
    game.damageEnemy(target, 1, 1, 0, false, target.x, target.y, false, 0, 'weapon', ember);
    assert.equal(target.burnT, 2.5);
    const red = shot('blackstar');
    game.damageEnemy(target, 1, 1, 0, false, target.x, target.y, false, 0, 'weapon', red);
    assert.equal(target.burnT, 3);
    assert.equal(target.radT, 3);
    game.damageEnemy(target, 1, 1, 0, false, target.x, target.y, false, 0, 'weapon', ember);
    assert.equal(target.burnHit, red);
    const shooter = game.spawnEnemy('bandit', game.player.x, game.player.y);
    game.damageEnemy(shooter, 1, 1, 0, false, shooter.x, shooter.y, false, 0, 'weapon', shot('magnum'));
    shooter.canSee = true; shooter.cd = 0; shooter.burst = 2; shooter.aim = 0;
    game.enemyShoot(shooter, .016, 1, 0);
    assert.equal(game.bullets.at(-1).src, shooter);
    assert.equal(game.bullets.at(-1).dmg, shooter.weapon.dmg * shooter.def.dmgMul * .8);
    const kills = game.stats.kills;
    target.hp = 1;
    game.updateEnemy(target, .25);
    assert.equal(target.dead, true);
    assert.equal(game.stats.kills, kills + 1);

    const low = LOOT.find(item => item.id === 'sock'), high = LOOT.find(item => item.id === 'heart');
    const wrap = def => ({ def, revealed: true, taken: true, at: 0 });
    game.player.backpack = [wrap(high), wrap({ ...ITEM_BANDAGE, value: 1 }), wrap(low)];
    const scrap = shot('scraplauncher');
    assert.equal(scrap.cargo.id, 'sock');
    assert.equal(scrap.color, RARITY_COLORS[0]);
    assert.deepEqual(game.player.backpack.map(item => item.def.id), ['heart', 'bandage']);
    assert.equal(shot('scraplauncher', ['damage']).dmg, 180);
    const count = game.bullets.length, empty = game.makeWeapon('scraplauncher');
    game.playerFire(empty);
    assert.equal(game.bullets.length, count);
    assert.equal(empty.ammo, 3);
    assert.deepEqual(game.player.backpack.map(item => item.def.id), ['bandage']);
    assert.ok(['glock', 'magnum', 'scraplauncher'].every(id => WEAPON_CACHE_LOOT.some(([weapon]) => weapon === id)));
    const king = game.spawnEnemy('duckKing', 600, 600);
    assert.ok(game.rollBody(king).some(item => item.def.weapon === 'blackstar'));
    console.log(JSON.stringify({
      weapons: Object.keys(WEAPONS).length, models, barrettCritVsCaptain: 704 - captain.hp,
      burnOneSecond, radiationShotMultiplier: game.bullets.find(bullet => bullet.src === shooter).dmg / (shooter.weapon.dmg * shooter.def.dmgMul),
      lootDamage: [600, 1500, 6000, 12000, 980000].map(value => [value, lootShotDamage(value)]),
      prices: ['sniper', 'lmg', 'm1911', 'rifle'].map(id => [id, Object.fromEntries(tunesForWeapon(id).map(mod => [mod, tuningPrice(weaponItem(id), mod)]))]),
    }, null, 2));
  ` },
  bundle: true, write: false, platform: 'node', format: 'esm', logLevel: 'silent',
});
await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'));
