import type { RaidResult } from './game';

export const SPEEDRUN_SECONDS = 3 * 60;
export const LOW_HEALTH_PERCENT = 10;

export const ACHIEVEMENTS = [
  { id: 'first-extract', name: '第一次回家', description: '首次从正式战区成功撤离。', enName: 'Home at Last', enDescription: 'Extract from a standard raid for the first time.', qualifies: () => true },
  { id: 'quick-extract', name: '速战速撤', description: `在 ${SPEEDRUN_SECONDS / 60} 分钟内成功撤离。`, enName: 'In and Out', enDescription: `Extract within ${SPEEDRUN_SECONDS / 60} minutes.`, qualifies: (r: RaidResult) => r.time <= SPEEDRUN_SECONDS },
  { id: 'single-item', name: '只此一件', description: '结算时恰好带出 1 件战利品。', enName: 'Just the One', enDescription: 'Extract with exactly one piece of loot on the results screen.', qualifies: (r: RaidResult) => r.items.length === 1 },
  { id: 'low-health', name: '命悬一线', description: `以 ${LOW_HEALTH_PERCENT}% 或更低的生命值成功撤离。`, enName: 'By a Feather', enDescription: `Extract with ${LOW_HEALTH_PERCENT}% health or less.`, qualifies: (r: RaidResult) => !!r.extraction && r.extraction.healthRatio > 0 && r.extraction.healthRatio <= LOW_HEALTH_PERCENT / 100 },
  { id: 'empty-loadout', name: '空手起家', description: '选择零装备出击并成功撤离，途中可以拾取装备。', enName: 'Empty-Handed', enDescription: 'Deploy with no equipment and extract. You may pick up gear during the raid.', qualifies: (r: RaidResult) => r.startedWithoutGear },
  { id: 'no-kills', name: '和平撤离', description: '在击杀数为 0 的情况下成功撤离。', enName: 'No Feathers Ruffled', enDescription: 'Extract with zero kills.', qualifies: (r: RaidResult) => r.extraction?.kills === 0 },
  { id: 'red-loot', name: '大红到手', description: '至少带出 1 件最高稀有度的红色战利品。', enName: 'Seeing Red', enDescription: 'Extract with at least one top-rarity red item.', qualifies: (r: RaidResult) => r.items.some((item) => item.rarity === 5) },
  { id: 'boss-extract', name: '首领猎手', description: '击败至少一名首领，并从同一局成功撤离。', enName: 'Boss Hunter', enDescription: 'Defeat a boss and extract in the same raid.', qualifies: (r: RaidResult) => (r.extraction?.bossKills ?? 0) > 0 },
] as const;

export type AchievementId = (typeof ACHIEVEMENTS)[number]['id'];
export type AchievementUnlocks = Partial<Record<AchievementId, number>>;

export function normalizeAchievements(value: unknown): AchievementUnlocks {
  const unlocks: AchievementUnlocks = {};
  if (!value || typeof value !== 'object') return unlocks;
  const saved = value as Record<string, unknown>;
  for (const { id } of ACHIEVEMENTS) {
    const earnedAt = saved[id];
    if (typeof earnedAt === 'number' && Number.isFinite(earnedAt) && earnedAt > 0 && earnedAt <= 8.64e15) unlocks[id] = earnedAt;
  }
  return unlocks;
}

export function achievementsForRaid(result: RaidResult, existing: AchievementUnlocks, debugMode: boolean): AchievementId[] {
  if (debugMode || result.mode !== 'raid' || result.training || result.outcome !== 'extract') return [];
  return ACHIEVEMENTS.filter(({ id, qualifies }) => !existing[id] && qualifies(result)).map(({ id }) => id);
}
