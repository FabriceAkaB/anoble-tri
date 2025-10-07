export const TEAM2_SUFFIX = '_2';

export const stripTeam2Suffix = (name = '') => {
  if (typeof name !== 'string') return '';
  return name.endsWith(TEAM2_SUFFIX) ? name.slice(0, -TEAM2_SUFFIX.length) : name;
};

export const normalizeTagInput = (name = '') => stripTeam2Suffix(String(name).trim());

export const toInternalTagName = (displayName = '', team = 'team1') => {
  const normalizedTeam = team === 'team2' ? 'team2' : 'team1';
  const base = normalizeTagInput(displayName);
  if (!base) return '';
  return normalizedTeam === 'team2' ? `${base}${TEAM2_SUFFIX}` : base;
};

export const fromInternalTagName = (internalName = '', fallbackTeam = 'team1') => {
  const trimmed = typeof internalName === 'string' ? internalName.trim() : '';
  if (!trimmed) {
    return {
      name: '',
      team: fallbackTeam === 'team2' ? 'team2' : 'team1',
    };
  }

  if (trimmed.endsWith(TEAM2_SUFFIX)) {
    return {
      name: trimmed.slice(0, -TEAM2_SUFFIX.length),
      team: 'team2',
    };
  }

  return {
    name: stripTeam2Suffix(trimmed),
    team: fallbackTeam === 'team2' ? 'team2' : 'team1',
  };
};

export const isSameTag = (tagA, tagB) => {
  if (!tagA || !tagB) return false;
  const teamA = tagA.team === 'team2' ? 'team2' : 'team1';
  const teamB = tagB.team === 'team2' ? 'team2' : 'team1';
  if (teamA !== teamB) return false;
  return normalizeTagInput(tagA.name).toLowerCase() === normalizeTagInput(tagB.name).toLowerCase();
};

export const formatDisplayTagName = (name = '', team = 'team1') => {
  const base = normalizeTagInput(name);
  if (!base) return '';
  return team === 'team2' ? `${base}_2` : base;
};

export const syncManifestTags = (manifest) => {
  if (!manifest) return manifest;

  const accumulator = new Map();

  const registerTag = (name, team = 'team1', usageCount = 0) => {
    const normalizedTeam = team === 'team2' ? 'team2' : 'team1';
    const displayName = normalizeTagInput(name);
    if (!displayName) return;
    const key = `${normalizedTeam}::${displayName.toLowerCase()}`;
    const existing = accumulator.get(key);
    const nextCount = Math.max(existing?.usageCount || 0, usageCount);
    accumulator.set(key, {
      name: displayName,
      team: normalizedTeam,
      usageCount: nextCount,
    });
  };

  const existingTags = Array.isArray(manifest.tags) ? manifest.tags : [];
  existingTags.forEach((tag) => {
    const team = tag?.team === 'team2' ? 'team2' : 'team1';
    const parsed = fromInternalTagName(tag?.name, team);
    registerTag(parsed.name, parsed.team, tag?.usageCount ?? 0);
  });

  const photos = Array.isArray(manifest.photos) ? manifest.photos : [];
  photos.forEach((photo) => {
    (photo?.tags || []).forEach((tag) => {
      const parsed = fromInternalTagName(tag);
      const displayName = normalizeTagInput(parsed.name);
      if (!displayName) return;
      const key = `${parsed.team}::${displayName.toLowerCase()}`;
      const current = accumulator.get(key) || {
        name: displayName,
        team: parsed.team,
        usageCount: 0,
      };
      current.usageCount += 1;
      accumulator.set(key, current);
    });
  });

  const tags = Array.from(accumulator.values())
    .map((entry) => ({
      name: toInternalTagName(entry.name, entry.team),
      team: entry.team,
      usageCount: entry.usageCount,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    ...manifest,
    tags,
  };
};
