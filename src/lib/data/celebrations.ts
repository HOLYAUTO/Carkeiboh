/** お祝い・記念日の設定（誕生日の月日・お祝いの通知）。開発構想 2章・7章 */
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth';
import { unwrap } from '../db';
import { supabase } from '../supabase';

export interface CelebrationSettings {
  birthday_md: string | null;
  notify: boolean;
}

export function useCelebrationSettings() {
  const { session } = useAuth();
  const userId = session?.user.id;
  return useQuery({
    queryKey: ['celebrationSettings', userId],
    enabled: !!userId,
    // 登録していなければ、誕生日なし・通知オン
    queryFn: async (): Promise<CelebrationSettings> =>
      ((unwrap(await supabase.from('celebration_settings').select('birthday_md, notify').maybeSingle()) as CelebrationSettings | null) ?? {
        birthday_md: null,
        notify: true,
      }),
  });
}

export async function saveCelebrationSettings(userId: string, settings: CelebrationSettings) {
  unwrap(await supabase.from('celebration_settings').upsert({ user_id: userId, ...settings }));
}
