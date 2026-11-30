"use client";
import { useT } from '@/lib/i18n/client';
import type { MessageKey } from '@/lib/i18n/messages';
import { KeywordApprovalPanel, type KeywordApprovalLabels } from './KeywordApprovalPanel';
export function useKeywordApprovalLabels(): KeywordApprovalLabels {
  const t = useT();
  const label = (key: string) => t(`google.keywordApproval.${key}` as MessageKey);
  return {
    title: label('title'),
    preflight: label('preflight'),
    approve: label('approve'),
    revoke: label('revoke'),
    execute: label('execute'),
    reconcile: label('reconcile'),
    undo: label('undo'),
    confirmApproval: label('confirmApproval'),
    confirmUndo: label('confirmUndo'),
    irreversibleWarning: label('irreversibleWarning'),
    blockedWarning: label('blockedWarning'),
    loading: label('loading'),
    company: label('company'),
    account: label('account'),
    campaign: label('campaign'),
    adGroup: label('adGroup'),
    revision: label('revision'),
    expires: label('expires'),
    hash: label('hash'),
    text: label('text'),
    match: label('match'),
    status: label('status'),
    positive: label('positive'),
    resources: label('resources'),
    unavailable: label('unavailable'),
    states: {validated: label('states.validated'),approved: label('states.approved'),revoked: label('states.revoked'),claimed: label('states.claimed'),unknown: label('states.unknown'),verified: label('states.verified'),undo_claimed: label('states.undo_claimed'),undo_unknown: label('states.undo_unknown'),undone: label('states.undone')},
    errors: {EXECUTION_COORDINATION_UNVERIFIED: label('errors.EXECUTION_COORDINATION_UNVERIFIED'),APPROVAL_EXPIRED: label('errors.APPROVAL_EXPIRED'),FORBIDDEN: label('errors.FORBIDDEN'),UNAUTHORIZED: label('errors.UNAUTHORIZED'),POLICY_REVISION_CONFLICT: label('errors.POLICY_REVISION_CONFLICT'),REVISION_CONFLICT: label('errors.REVISION_CONFLICT'),NEGATIVE_CONFLICT: label('errors.NEGATIVE_CONFLICT'),POLICY_BLOCKED: label('errors.POLICY_BLOCKED'),CURRENT_EVIDENCE_INCOMPLETE: label('errors.CURRENT_EVIDENCE_INCOMPLETE'),INVALID_INPUT: label('errors.INVALID_INPUT')},
  };
}
export function KeywordApprovalEntry({ company, sessionId, revision, savedIds, selectedIds, hidden = false }: {
  company: string; sessionId?: string; revision?: number; savedIds: readonly string[]; selectedIds: readonly string[]; hidden?: boolean;
}) {
  const labels = useKeywordApprovalLabels();
  if (hidden || !sessionId || !revision || !savedIds.length || savedIds.length !== selectedIds.length || savedIds.some(id => !selectedIds.includes(id))) return null;
  return <KeywordApprovalPanel key={`${company}:${sessionId}:${revision}`} company={company} sessionId={sessionId} revision={revision} labels={labels} />;
}
