import { describe, expect, it } from 'vitest';
import { MAKER_RECALL_LINKS, findMakerRecallLink, orderedMakerRecallLinks } from '../../src/lib/recall-links';

describe('リコールを調べるページの案内', () => {
  it('車検証の車名からメーカーを見つける（カタカナ・漢字・英字・全角英字）', () => {
    expect(findMakerRecallLink('トヨタ')?.label).toBe('トヨタ');
    expect(findMakerRecallLink('ニッサン')?.label).toBe('日産');
    expect(findMakerRecallLink('本田')?.label).toBe('ホンダ');
    expect(findMakerRecallLink('ｓｕｂａｒｕ')?.label).toBe('スバル');
    expect(findMakerRecallLink('ミツビシ')?.label).toBe('三菱');
  });

  it('車名が空なら車両の名前で探し、どちらも当てはまらなければ null（推測しない）', () => {
    expect(findMakerRecallLink(null, 'マツダ CX-5')?.label).toBe('マツダ');
    expect(findMakerRecallLink('', '')).toBeNull();
    expect(findMakerRecallLink('プリウス')).toBeNull();
  });

  it('当てはまったメーカーを先頭にし、ほかは同じ順で全部出す', () => {
    const daihatsu = findMakerRecallLink('ダイハツ');
    const ordered = orderedMakerRecallLinks(daihatsu);
    expect(ordered[0].label).toBe('ダイハツ');
    expect(ordered).toHaveLength(MAKER_RECALL_LINKS.length);
    expect(orderedMakerRecallLinks(null)).toEqual([...MAKER_RECALL_LINKS]);
  });

  it('URL はすべて https', () => {
    for (const m of MAKER_RECALL_LINKS) expect(m.url.startsWith('https://')).toBe(true);
  });
});
