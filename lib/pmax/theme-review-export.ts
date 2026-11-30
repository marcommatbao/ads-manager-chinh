import type { ThemeGroup } from '@/lib/pmax/themes';
import { csvCell } from '@/lib/keyword-discovery/export';
/** No query performance is attributed to a theme. The legacy offTopic heuristic is not exported as fact. */
export function exportThemeReview(company: string, groups: ThemeGroup[]): string {
  const rows: unknown[][] = [['company','campaign_id','asset_group_id','kind','text','source','limitation']];
  for (const group of groups) {
    for (const theme of group.themes) rows.push([company,group.campaignId,group.assetGroupId,'existing_theme',theme.text,'asset_group_signal','Search theme signal, not Search keyword targeting; no per-theme performance verified']);
    for (const suggestion of group.suggestions) rows.push([company,group.campaignId,group.assetGroupId,'suggested_theme',suggestion.text,suggestion.source,'Candidate only; query outcomes do not establish theme performance or incremental demand']);
  }
  return '﻿'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
}
