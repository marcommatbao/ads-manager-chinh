import { getCurrentUser } from '@/lib/auth';
import { ADMIN_LIKE_ROLES } from '@/lib/permissions';
import { authorizeDiscovery } from '@/lib/keyword-discovery/access';
import { discoveryStore } from '@/lib/keyword-discovery/persistence';
import { currentBinding } from '@/lib/keyword-discovery/sessions';
import { fail } from './model';
import { KeywordAuthority } from './store';
import { googleKeywordAdapter } from './google-adapter';
import { SupervisedKeywords } from './service';
let authority: KeywordAuthority | undefined;
export function keywordAuthority() { return authority ??= new KeywordAuthority(); }
export async function keywordActor(company: string) {
  const user = await getCurrentUser();
  if (!user) return fail('UNAUTHORIZED', 401);
  if (user.mustChangePassword || !ADMIN_LIKE_ROLES.includes(user.role) || user.id.startsWith('seo_')) fail('FORBIDDEN', 403);
  authorizeDiscovery(user, company); return user.id;
}
export function keywordService() {
  return new SupervisedKeywords({ store: keywordAuthority(), adapter: googleKeywordAdapter(), authorize: keywordActor, binding: currentBinding,
    session: (company, id, binding) => discoveryStore.get(company, id, binding),
    // No actual Ads test-account/coordinator/adapter evidence was verified. There is deliberately
    // no environment switch, API boolean, or policy field capable of manufacturing this evidence.
    gate: async () => null,
  });
}
