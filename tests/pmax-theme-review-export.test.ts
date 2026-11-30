import { expect, it } from 'vitest';
import { exportThemeReview } from '@/lib/pmax/theme-review-export';
import type { ThemeGroup } from '@/lib/pmax/themes';
it('exports distinct theme signals and suggestions with scope, escaping and no false performance',()=>{
 const groups=[{campaignId:'123',assetGroupId:'456',themes:[{text:'=unsafe',resourceName:'r',offTopic:true}],suggestions:[{text:'hosting',source:'search',why:'99 conversions'}]}] as ThemeGroup[];
 const csv=exportThemeReview('MBC',groups);expect(csv).toContain("'=unsafe");expect(csv).toContain('existing_theme');expect(csv).toContain('suggested_theme');expect(csv).toContain('123');expect(csv).toContain('456');expect(csv).not.toMatch(/offTopic|99 conversions|match_type|CPC/);expect(csv).toContain('no per-theme performance verified');
});
