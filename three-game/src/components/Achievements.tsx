import { ACHIEVEMENTS, type AchievementId, type AchievementUnlocks } from '../game/achievements';
import { useLocale } from '../i18n';
import LobbyDialog from './LobbyDialog';
import firstExtractIcon from '../assets/achievements/achievement-first-extract.webp?inline';
import quickExtractIcon from '../assets/achievements/achievement-quickextract.webp?inline';
import singleItemIcon from '../assets/achievements/achievement-singleitem.webp?inline';
import lowHealthIcon from '../assets/achievements/achievement-lowhealth.webp?inline';
import emptyLoadoutIcon from '../assets/achievements/achievement-emptyloadout.webp?inline';
import noKillsIcon from '../assets/achievements/achievement-nokills.webp?inline';
import redLootIcon from '../assets/achievements/achievement-redloot.webp?inline';
import bossExtractIcon from '../assets/achievements/achievement-bossExtract.webp?inline';

const icons: Record<AchievementId, string> = {
  'first-extract': firstExtractIcon,
  'quick-extract': quickExtractIcon,
  'single-item': singleItemIcon,
  'low-health': lowHealthIcon,
  'empty-loadout': emptyLoadoutIcon,
  'no-kills': noKillsIcon,
  'red-loot': redLootIcon,
  'boss-extract': bossExtractIcon,
};

export function AchievementPanel({ unlocks, onClose }: { unlocks: AchievementUnlocks; onClose: () => void }) {
  const english = useLocale() === 'en';
  const unlocked = ACHIEVEMENTS.filter(({ id }) => unlocks[id]).length;
  const dateFormat = new Intl.DateTimeFormat(english ? 'en' : 'zh-CN', { dateStyle: 'medium' });
  return (
    <LobbyDialog title={english ? 'Achievements' : '成就'} onClose={onClose}>
      <div className="grid gap-3 p-4 sm:p-5">
        <p className="text-sm text-white/75">
          {english ? `${unlocked} of ${ACHIEVEMENTS.length} unlocked · Standard raids outside debug mode` : `已解锁 ${unlocked} / ${ACHIEVEMENTS.length} · 仅限正式行动，调试模式不计`}
        </p>
        <ul className="m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2">
          {ACHIEVEMENTS.map(({ id, name, description, enName, enDescription }) => {
            const earnedAt = unlocks[id];
            return (
              <li key={id} className="pl-achievement-card min-w-0 rounded-lg px-3 py-2.5" data-unlocked={!!earnedAt}>
                <img className="pl-achievement-icon" src={icons[id]} alt="" width={56} height={56} data-unlocked={!!earnedAt} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                    <h3 className="font-bold">{english ? enName : name}</h3>
                    <span className="pl-achievement-state text-xs">
                      {earnedAt ? dateFormat.format(earnedAt) : english ? 'Locked' : '未解锁'}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-white/80">{english ? enDescription : description}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </LobbyDialog>
  );
}

export function NewAchievements({ ids }: { ids?: readonly AchievementId[] }) {
  const english = useLocale() === 'en';
  if (!ids?.length) return null;
  return (
    <section aria-live="polite" className="pl-unlocks">
      <h3>{english ? 'Achievements unlocked' : '解锁成就'}</h3>
      <ul>
        {ACHIEVEMENTS.filter(({ id }) => ids.includes(id)).map(({ id, name, enName }) => <li key={id}>{english ? enName : name}</li>)}
      </ul>
    </section>
  );
}
