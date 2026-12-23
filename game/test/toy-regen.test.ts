import assert from 'node:assert/strict';
import test from 'node:test';
import { heroStats } from '../engine/heroes.ts';
import { launchPool } from '../engine/roster.ts';
import { ChallengeSession } from '../engine/toy/session.ts';

function setup(hero = 'Lux', level = 1) {
  const w = new ChallengeSession('regen');
  const slot = w.addPlayer({ peerId: 1, name: hero, hero, team: 0, bot: false }, level);
  const u = w.heroOf(1)!;
  slot.gold = 30000;
  u.autoAttack = false;
  u.order = 'hold';
  const buy = (...items: string[]) => {
    for (const id of items) assert.ok(w.buy(1, id), id);
  };
  const run = (frames: number) => {
    for (let i = 0; i < frames; ++i) w.advanceFrame();
  };
  return { w, u, buy, run };
}

function close(actual: number | undefined, expected: number) {
  assert.ok(actual !== undefined && Math.abs(actual - expected) < 1e-6, actual + ' ≠ ' + expected);
}

// Data Dragon 16.24.1。3 级的成长系数为 2 × (0.7025 + 0.0175 × 2)。
test('世界按实际秒数恢复，升级实时生效，帧长受上限约束', () => {
  const { w, u, run } = setup();
  for (const [level, factor] of [[1, 0], [3, 1.475], [18, 17]] as const) {
    w.setLevel(1, level);
    u.hp = 100;
    u.mp = 0;
    run(250);
    close(u.hp, 100 + 5.5 + .55 * factor);
    close(u.mp, 9 + .8 * factor);
    close(u.hpRegenPerSecond, (u.hp - 100) / 5);
    close(u.mpRegenPerSecond, u.mp! / 5);
  }
  u.hp = 100;
  u.mp = 0;
  const start = w.time;
  w.tick(5);
  close(u.hp, 100 + (5.5 + .55 * 17) * (w.time - start) / 5);
  close(u.mp, (9 + .8 * 17) * (w.time - start) / 5);
  u.hp = u.maxHp - .001;
  u.mp = u.maxMp! - .001;
  run(2);
  assert.equal(u.hp, u.maxHp);
  assert.equal(u.mp, u.maxMp);
});

test('旧自定义房非首发英雄使用原始每秒值，不重复除以五', () => {
  const { u, run } = setup('Galio', 3);
  u.hp = 100;
  u.mp = 0;
  run(50);
  close(u.hp, 100 + 1.6 + .16 * 1.475);
  close(u.mp, 1.9 + .14 * 1.475);
});

test('首发英雄均能读取恢复属性，生命和资源池独立结算', () => {
  for (const id of launchPool) {
    const { w, u } = setup(id);
    const h = heroStats(id);
    assert.ok(typeof h.hpRegen === 'number' && h.hpRegen > 0, id);
    if (!u.noMana) assert.ok(typeof h.mpRegen === 'number' && h.mpRegen > 0, id);
    u.hp = 100;
    u.mp = 0;
    w.tick(.1);
    close(u.hp, 100 + h.hpRegen / 50);
    close(u.mp, u.noMana ? 0 : h.mpRegen! / 50);
  }
});

test('实际施法扣蓝后继续恢复，机器人和玩家共用世界步长，防御塔不参与', () => {
  const { w, u, run } = setup();
  w.addPlayer({ peerId: 2, name: 'Ashe', hero: 'Ashe', team: 0, bot: true }, 1);
  const bot = w.heroOf(2)!;
  bot._botCd = 60;
  bot._ice!.earned = 4;
  bot.hp = 100;
  bot.mp = 0;
  const tower = w.units.find(v => v.kind === 'tower')!;
  tower.hp = 100;
  w.cast(1, 0, u.x + 100, u.y);
  const spent = u.mp!;
  assert.ok(spent < u.maxMp!);
  run(250);
  close(u.mp, spent + 9);
  close(bot.hp, 100 + 3.5);
  close(bot.mp, 7);
  assert.equal(tower.hp, 100);
});

test('装备固定值与基础回复百分比独立，出售和撤销不漂移', () => {
  const { w, u, buy, run } = setup();
  u.hp = 100;
  u.mp = 0;
  buy('2051', '1006', '1004');
  assert.equal(u.hp, 100);
  assert.equal(u.mp, 0);
  run(250);
  close(u.hp, 100 + 5.5 * 2 + 20);
  close(u.mp, 9 * 1.5);
  close(u.itemRegen, 5.5 / 5 + 4);
  close(u.itemManaRegen, 9 / 5 * .5);
  assert.ok(w.sell(1, 1));
  run(250);
  close(u.hp, 131 + 5.5 + 20);
  assert.ok(w.undo(1));
  run(250);
  close(u.hp, 156.5 + 31);
  close(u.mp, 9 * 1.5 * 3);
});

test('和谐只折算一次，失谐禁用转换，百分比不放大固定值', () => {
  const { u, buy, run } = setup();
  buy('3107', '3222', '1054');
  u.hp = 100;
  u.mp = 0;
  run(250);
  close(u.hp, 100 + 5.5 * 3 + 4);
  close(u.mp, 9 * 3);
  buy('6620');
  run(250);
  close(u.hp, 120.5 + 5.5 + 4);
  close(u.mp, 27 + 9 * 4.25);
});

test('控制期间基础回复、药水与限时技能各结算一次，结束对局后停止', () => {
  const { w, u, buy, run } = setup();
  buy('2003');
  u.hp = 100;
  u.mp = 0;
  assert.ok(w.useItem(1, 0));
  u.stun = 2;
  u._regen = { until: w.time + .25, perSecond: 12 };
  run(50);
  close(u.hp, 100 + 5.5 / 5 + 8 + 12 * .25);
  close(u.mp, 9 / 5);
  assert.equal(u._regen, undefined);
  const hp = u.hp, mp = u.mp;
  w.winner = 0;
  w.tick(.1);
  assert.equal(u.hp, hp);
  assert.equal(u.mp, mp);
});

test('无蓝、能量英雄不吃法力回复，守护者法球改回生命', () => {
  for (const [id, hp5] of [['Yasuo', 6.5], ['LeeSin', 7.5], ['Zed', 7], ['Akali', 9]] as const) {
    const { u, buy, run } = setup(id);
    buy('1004', '3112');
    u.hp = 100;
    u.mp = 0;
    run(250);
    close(u.hp, 100 + hp5 + 15);
    close(u.mp, id === 'Yasuo' ? 0 : 50);
    close(u.itemManaRegen, 0);
  }
});

test('守护者法球只给蓝量英雄回蓝，多兰之戒按命中刷新并在满蓝时回生命', () => {
  const { w, u, buy, run } = setup();
  buy('3112', '1056');
  w.addPlayer({ peerId: 2, name: 'Ashe', hero: 'Ashe', team: 1, bot: false });
  u.hp = 100;
  u.mp = 0;
  run(250);
  close(u.mp, 9 + 10 + 5);
  close(u.hp, 105.5);
  w.applyDamage(w.heroOf(2)!, 10, 'true', u);
  run(1);
  const mp = u.mp!;
  run(250);
  close(u.mp, mp + 9 + 10 + 10);
  u.mp = u.maxMp;
  const hp = u.hp;
  run(250);
  close(u.hp, hp + 5.5 + 5 * .45);
});

test('死亡与死歌灵体暂停恢复，复活按当前装备补满，复活后正常恢复', () => {
  for (const id of ['Lux', 'Karthus', 'Yasuo', 'Zed']) {
    const { w, u, buy, run } = setup(id);
    u.mp = 0;
    w.applyDamage(u, u.maxHp * 2, 'true');
    run(1);
    assert.equal(u.alive, false);
    const mp = u.mp;
    buy('2051');
    run(50);
    assert.equal(u.hp, 0);
    assert.equal(u.mp, mp);
    while (!u.alive && w.time < 35) run(1);
    assert.equal(u.alive, true);
    assert.equal(u.hp, u.maxHp);
    assert.equal(u.mp, u.maxMp);
    u.hp -= 50;
    u.mp = 0;
    run(1);
    assert.ok(u.hp > u.maxHp - 50);
    assert.equal(u.mp! > 0, id !== 'Yasuo');
  }
});
