import { knownTags } from '../../state/tags.mjs';

export function chronicleRecords(profile) {
  const withAttachments = item => ({
    ...item, links:[...(item.links ?? []), ...(profile.chronicleAttachments?.[chronicleKey(item)] ?? [])]
  });
  return [
    ...(profile.sessions ?? []).map(item => ({ ...profile.sessionDetails?.[item.id], ...item, kind: 'session' })),
    ...(profile.chronicleEvents ?? []).map(item => ({ ...item, kind: 'event' }))
  ].map(withAttachments);
}

export const chronicleKey = item => item.kind + '-' + item.id;

export function chronicleTags(profile) {
  return [...knownTags([{ tags:profile.chronicleTags ?? [] }, ...chronicleRecords(profile).map(row => ({ tags:row.tags ?? [] }))]).values()];
}
