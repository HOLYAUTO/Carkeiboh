import type { ShopListingKind } from '../lib/data';
import { Badge } from './ui';

/**
 * 掲載店の種類の表示。宣伝広告（掲載料をいただいている店舗）には必ず「PR・広告」と出す
 * （ステルスマーケティングの規制に合わせ、広告であることを示す）。自社の店舗は広告ではないので「PR」を付けない
 */
export function ShopKindBadge({ kind }: { kind: ShopListingKind }) {
  return kind === 'own' ? <Badge label="たにぐち自動車の店舗" /> : <Badge label="PR・広告" tone="neutral" />;
}
