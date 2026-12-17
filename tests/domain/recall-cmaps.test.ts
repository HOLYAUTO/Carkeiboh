import { describe, expect, it } from 'vitest';
import { BUNDLED_CMAPS } from '../../supabase/functions/recall-import/cmaps';

describe('リコールの PDF を読むために同梱する CMap', () => {
  it('国交省の PDF で使われている日本語の CMap が入っている', () => {
    for (const name of ['90msp-RKSJ-H', '90ms-RKSJ-H', '90msp-RKSJ-V', '90ms-RKSJ-V']) {
      expect(Buffer.from(BUNDLED_CMAPS[name] ?? '', 'base64').length).toBeGreaterThan(100);
    }
  });
});
