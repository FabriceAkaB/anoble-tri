import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  BarChart3,
  BookmarkPlus,
  Filter,
  Grid,
  Image as ImageIcon,
  List as ListIcon,
  PlayCircle,
  RefreshCw,
  ShieldAlert,
  Tags,
  Trash2,
  X,
} from 'lucide-react';
import LoadingSpinner from '../LoadingSpinner/LoadingSpinner';
import './MatchDetail.css';
import {
  fromInternalTagName,
  toInternalTagName,
  normalizeTagInput,
  syncManifestTags,
  formatDisplayTagName,
} from '../../utils/tagUtils';

const STATUS_FILTERS = [
  { value: 'all', label: 'Toutes (hors supprimées)' },
  { value: 'a_trier', label: 'À trier' },
  { value: 'triee', label: 'Triées' },
  { value: 'soft_deleted', label: 'Supprimées (soft)' },
  { value: 'hard_deleted', label: 'Supprimées définitives' },
];

const PAGE_SIZE = 60;

const SUPPORTED_THUMB_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.bmp',
  '.tif',
  '.tiff',
  '.heic',
  '.heif',
];

const isSupportedImageName = (name = '') => {
  const lower = name.toLowerCase();
  return SUPPORTED_THUMB_EXTENSIONS.some((ext) => lower.endsWith(ext));
};

const normalizePhoto = (matchId, photo) => {
  if (!photo) return null;
  const key = photo.key || `${matchId}/${photo.filename}`;
  const filename = photo.filename || key.split('/').pop();
  const thumbnailKey = photo.thumbnailKey || null;
  const tags = Array.isArray(photo.tags)
    ? Array.from(new Set(photo.tags.filter(Boolean)))
    : [];
  const status = photo.status || 'incomplete';
  const display = photo.display !== false;
  return {
    ...photo,
    key,
    filename,
    thumbnailKey,
    tags,
    status,
    display,
  };
};

const computeSummary = (photos = []) => {
  let processed = 0;
  let remaining = 0;
  let softDeleted = 0;
  let hardDeleted = 0;
  let untagged = 0;

  photos.forEach((photo) => {
    const status = photo.status || 'incomplete';
    if (!photo.tags || photo.tags.length === 0) {
      untagged += 1;
    }

    if (status === 'complete') {
      processed += 1;
      return;
    }

    if (status === 'deleted') {
      softDeleted += 1;
      return;
    }

    if (status === 'hard_deleted') {
      hardDeleted += 1;
      return;
    }

    remaining += 1;
  });

  const total = photos.length;
  const progressPercent = total === 0 ? 0 : Math.round((processed / total) * 100);

  return {
    total,
    processed,
    remaining,
    softDeleted,
    hardDeleted,
    untagged,
    progressPercent,
  };
};

const extractTagStats = (photos = []) => {
  const counts = new Map();
  photos.forEach((photo) => {
    (photo.tags || []).forEach((tag) => {
      if (!tag) return;
      const parsed = fromInternalTagName(tag);
      const normalized = normalizeTagInput(parsed.name);
      if (!normalized) return;
      const key = `${parsed.team}::${normalized.toLowerCase()}`;
      const current = counts.get(key) || {
        name: normalized,
        team: parsed.team,
        count: 0,
      };
      current.count += 1;
      counts.set(key, current);
    });
  });

  return Array.from(counts.values()).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name)
  );
};

const buildTagFilterKey = (name, team = 'team1') => {
  const normalizedTeam = team === 'team2' ? 'team2' : 'team1';
  const normalizedName = normalizeTagInput(name);
  if (!normalizedName) return null;
  return `${normalizedTeam}::${normalizedName.toLowerCase()}`;
};

const MatchDetail = ({
  match,
  onBack,
  onStartSort,
  onRefreshMatches,
}) => {
  const matchId = match?.id;
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [manifest, setManifest] = useState(null);
  const [error, setError] = useState(null);
  const [filters, setFilters] = useState({
    status: 'all',
    tags: [],
    search: '',
  });
  const [selectedKeys, setSelectedKeys] = useState(new Set());
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState('grid');
  const [tagSearch, setTagSearch] = useState('');
  const [showUsedOnly, setShowUsedOnly] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const preloadCacheRef = useRef(new Map());
  const [signedUrls, setSignedUrls] = useState({});
  const [thumbnailTask, setThumbnailTask] = useState({
    active: false,
    status: 'idle',
    processed: 0,
    total: 0,
    message: null,
  });
  const thumbnailSourceRef = useRef(null);

  const loadManifest = useCallback(async () => {
    if (!matchId) return;

    try {
      setLoading(true);
      setError(null);
      const response = await fetch(`/api/match/${matchId}/manifest`);
      if (!response.ok) {
        throw new Error('Impossible de charger le manifest du match');
      }

      const data = await response.json();
      const hydrated = syncManifestTags(data.manifest);
      setManifest(hydrated);
      setPage(1);
      setSelectedKeys(new Set());
      if (onRefreshMatches) {
        onRefreshMatches();
      }

      const photos = Array.isArray(hydrated.photos) ? hydrated.photos : [];
      const missingThumbs = photos.filter((photo) => {
        if (!photo) return false;
        if (photo.status === 'hard_deleted') return false;
        if (photo.display === false) return false;
        if (photo.thumbnailKey) return false;
        const filename = photo.filename || photo.key;
        return isSupportedImageName(filename);
      }).length;

      if (missingThumbs > 0) {
        setThumbnailTask((prev) => {
          if (prev.status === 'running') {
            return prev;
          }
          return {
            active: true,
            status: 'pending',
            processed: 0,
            total: missingThumbs,
            message: null,
          };
        });
      } else {
        setThumbnailTask((prev) =>
          prev.status === 'running'
            ? prev
            : { active: false, status: 'idle', processed: 0, total: 0, message: null }
        );
      }
    } catch (err) {
      console.error('Erreur manifest:', err);
      setError(err.message || 'Erreur inconnue');
    } finally {
      setLoading(false);
    }
  }, [matchId, onRefreshMatches]);

  useEffect(() => {
    loadManifest();
  }, [loadManifest]);

  const photos = useMemo(() => {
    if (!manifest?.photos) return [];
    return manifest.photos
      .map((photo) => normalizePhoto(matchId, photo))
      .filter(Boolean);
  }, [manifest, matchId]);

  const summary = useMemo(() => computeSummary(photos), [photos]);

  const tagStats = useMemo(() => extractTagStats(photos), [photos]);
  const topTags = useMemo(() => tagStats.slice(0, 5), [tagStats]);

  const filteredTagStats = useMemo(() => {
    return tagStats.filter((tag) => {
      if (showUsedOnly && tag.count === 0) return false;
      if (!tagSearch) return true;
      return tag.name.toLowerCase().includes(tagSearch.toLowerCase());
    });
  }, [tagStats, tagSearch, showUsedOnly]);

  const filteredPhotos = useMemo(() => {
    return photos.filter((photo) => {
      if (!photo) return false;

      const displayTags = (photo.tags || []).map((tag) => {
        const parsed = fromInternalTagName(tag);
        return formatDisplayTagName(parsed.name, parsed.team);
      });

      if (filters.search) {
        const haystack = `${photo.filename} ${displayTags.join(' ')}`.toLowerCase();
        if (!haystack.includes(filters.search.toLowerCase())) {
          return false;
        }
      }

      if (filters.tags.length > 0) {
        const photoTagKeys = new Set(
          (photo.tags || []).map((tag) => {
            const parsed = fromInternalTagName(tag);
            return buildTagFilterKey(parsed.name, parsed.team);
          })
        );
        const matchesAll = filters.tags.every((tag) => photoTagKeys.has(tag));
        if (!matchesAll) return false;
      }

      switch (filters.status) {
        case 'a_trier':
          return !['complete', 'deleted', 'hard_deleted'].includes(photo.status);
        case 'triee':
          return photo.status === 'complete';
        case 'soft_deleted':
          return photo.status === 'deleted';
        case 'hard_deleted':
          return photo.status === 'hard_deleted';
        case 'all':
        default:
          return photo.status !== 'hard_deleted' && photo.status !== 'deleted';
      }
    });
  }, [photos, filters]);

  const visiblePhotos = useMemo(() => {
    return filteredPhotos.slice(0, page * PAGE_SIZE);
  }, [filteredPhotos, page]);

  useEffect(() => {
    setSelectedKeys(new Set());
    setPage(1);
  }, [filters.status, filters.tags.join('|'), filters.search]);

  const ensureSignedUrls = useCallback(
    async (keys) => {
      const unique = Array.from(new Set(keys.filter(Boolean)));
      const missing = unique.filter(
        (key) => !preloadCacheRef.current.has(key) && !signedUrls[key]
      );

      if (missing.length === 0) return;

      try {
        const response = await fetch('/api/signed-urls', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ keys: missing, expiresIn: 3600 }),
        });

        if (!response.ok) return;
        const { urls } = await response.json();
        const additions = {};
        urls.forEach(({ key, signedUrl }) => {
          preloadCacheRef.current.set(key, signedUrl);
          additions[key] = signedUrl;
        });
        if (Object.keys(additions).length > 0) {
          setSignedUrls((prev) => ({ ...prev, ...additions }));
        }
      } catch (err) {
        console.warn('Impossible de générer les URLs signées', err);
      }
    },
    [signedUrls]
  );

  useEffect(() => {
    const keys = visiblePhotos.map((photo) => photo.thumbnailKey || photo.key);
    if (keys.length > 0) {
      ensureSignedUrls(keys);
    }
  }, [visiblePhotos, ensureSignedUrls]);

  useEffect(() => {
    if (!matchId) return;
    if (!thumbnailTask.active || (thumbnailTask.status !== 'pending' && thumbnailTask.status !== 'retry')) {
      return;
    }

    const source = new EventSource(`/api/match/${encodeURIComponent(matchId)}/thumbnails/stream`);
    thumbnailSourceRef.current = source;

    setThumbnailTask((prev) => ({ ...prev, status: 'running', message: null }));

    source.onmessage = (event) => {
      try {
        if (!event.data || event.data.trim().length === 0) {
          return;
        }
        const payload = JSON.parse(event.data);
        if (!payload || typeof payload !== 'object') return;
        console.debug('Thumbnail progress', payload);

        const total = typeof payload.total === 'number' ? payload.total : Number(payload.total ?? NaN);
        const processed = typeof payload.processed === 'number' ? payload.processed : Number(payload.processed ?? NaN);

        if (payload.status === 'start') {
          setThumbnailTask((prev) => ({
            ...prev,
            active: true,
            status: 'running',
            total: Number.isFinite(total) ? total : prev.total,
            processed: Number.isFinite(processed) ? processed : prev.processed,
          }));
          return;
        }

        if (payload.status === 'progress') {
          setThumbnailTask((prev) => ({
            ...prev,
            active: true,
            status: 'running',
            total: Number.isFinite(total) ? total : prev.total,
            processed: Number.isFinite(processed) ? processed : prev.processed,
          }));
          return;
        }

        if (payload.status === 'done') {
          setThumbnailTask((prev) => ({
            active: false,
            status: 'completed',
            processed: Number.isFinite(processed) ? processed : prev.processed,
            total: Number.isFinite(total) ? total : prev.total,
            message: null,
          }));
          source.close();
          thumbnailSourceRef.current = null;
          loadManifest();
          return;
        }

        if (payload.status === 'error') {
          const message = payload.message || 'Erreur pendant la génération des vignettes';
          setThumbnailTask({
            active: false,
            status: 'error',
            processed: 0,
            total: 0,
            message,
          });
          setError(message);
          source.close();
          thumbnailSourceRef.current = null;
        }
      } catch (err) {
        console.warn('Malformed thumbnail progress payload', err);
      }
    };

    source.onerror = () => {
      setThumbnailTask({
        active: false,
        status: 'error',
        processed: 0,
        total: 0,
        message: 'La connexion de génération des vignettes a été interrompue.',
      });
      setError('La connexion de génération des vignettes a été interrompue.');
      source.close();
      thumbnailSourceRef.current = null;
    };

    return () => {
      source.close();
      thumbnailSourceRef.current = null;
    };
  }, [thumbnailTask.active, thumbnailTask.status, matchId, loadManifest]);

  useEffect(() => {
    if (!historyOpen) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setHistoryOpen(false);
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [historyOpen]);

  const persistManifest = useCallback(
    async (nextManifest, message) => {
      if (!matchId) return;
      setSaving(true);
      setError(null);
      try {
        const response = await fetch(`/api/match/${matchId}/manifest`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(nextManifest),
        });

        if (!response.ok) {
          throw new Error('Échec de l’enregistrement du manifest');
        }

        const data = await response.json();
        setManifest(syncManifestTags(data.manifest || nextManifest));
        if (message) {
          console.info(message);
        }
      } catch (err) {
        console.error('Erreur de sauvegarde manifest', err);
        setError(err.message || 'Erreur lors de la sauvegarde');
      } finally {
        setSaving(false);
      }
    },
    [matchId]
  );

  const updatePhotosInManifest = useCallback(
    (keys, updater, message) => {
      if (!manifest || keys.length === 0) return;
      const keySet = new Set(keys);
      const nextPhotos = manifest.photos.map((photo) => {
        const normalized = normalizePhoto(matchId, photo);
        if (!normalized || !keySet.has(normalized.key)) return photo;
        const updated = updater(normalized);
        return {
          ...photo,
          ...updated,
          key: normalized.key,
          filename: normalized.filename,
          thumbnailKey: normalized.thumbnailKey,
          updatedAt: new Date().toISOString(),
        };
      });

      const nextManifest = syncManifestTags({
        ...manifest,
        photos: nextPhotos,
        updatedAt: new Date().toISOString(),
      });

      persistManifest(nextManifest, message);
      setSelectedKeys(new Set());
    },
    [manifest, matchId, persistManifest]
  );

  const resolveInputTagInternalNames = useCallback(
    (inputName) => {
      const normalized = normalizeTagInput(inputName);
      if (!normalized) return [];
      const normalizedLower = normalized.toLowerCase();
      const internals = new Set();

      (manifest?.photos || []).forEach((photo) => {
        (photo?.tags || []).forEach((tag) => {
          const parsed = fromInternalTagName(tag);
          if (normalizeTagInput(parsed.name).toLowerCase() === normalizedLower) {
            internals.add(tag);
          }
        });
      });

      if (internals.size === 0) {
        internals.add(toInternalTagName(normalized, 'team1'));
      }

      return Array.from(internals);
    },
    [manifest]
  );

  const handleCreateTag = useCallback(
    (event) => {
      event.preventDefault();
      const value = newTagName.trim();
      if (!value) return;
      if (tagStats.some((tag) => tag.name.toLowerCase() === value.toLowerCase())) {
        setNewTagName('');
        return;
      }

      const nextManifest = syncManifestTags({
        ...manifest,
        tags: [...(manifest?.tags || []), { name: value }],
        updatedAt: new Date().toISOString(),
      });

      persistManifest(nextManifest, 'Tag créé');
      setNewTagName('');
    },
    [manifest, newTagName, persistManifest, tagStats]
  );

  const renameTag = useCallback(
    (oldName) => {
      const newName = window.prompt('Nouveau nom du tag', oldName);
      if (!newName) return;
      const trimmed = newName.trim();
      if (!trimmed || trimmed === oldName) return;
      const sanitized = normalizeTagInput(trimmed);
      if (!sanitized || sanitized === normalizeTagInput(oldName)) return;
      if (tagStats.some((tag) => tag.name.toLowerCase() === sanitized.toLowerCase())) {
        window.alert('Un tag portant ce nom existe déjà.');
        return;
      }

      const internals = resolveInputTagInternalNames(oldName);
      if (internals.length === 0) {
        return;
      }

      const replacements = internals.map((internal) => {
        const parsed = fromInternalTagName(internal);
        return {
          from: internal,
          to: toInternalTagName(sanitized, parsed.team),
        };
      });

      const lookup = new Map(replacements.map((entry) => [entry.from, entry.to]));
      const internalSet = new Set(internals);

      updatePhotosInManifest(
        photos
          .filter((photo) => (photo.tags || []).some((tag) => internalSet.has(tag)))
          .map((photo) => photo.key),
        (photo) => ({
          ...photo,
          tags: Array.isArray(photo.tags)
            ? photo.tags.map((tag) => lookup.get(tag) || tag)
            : photo.tags,
        }),
        'Tag renommé'
      );
    },
    [photos, tagStats, updatePhotosInManifest, resolveInputTagInternalNames]
  );

  const mergeTag = useCallback(
    (source) => {
      if (tagStats.length < 2) return;
      const target = window.prompt(
        `Fusionner « ${source} » vers quel tag ? (saisir un nom de tag existant)`
      );
      if (!target) return;
      const trimmed = target.trim();
      if (!trimmed || trimmed === source) return;
      const sanitizedTarget = normalizeTagInput(trimmed);
      const sanitizedSource = normalizeTagInput(source);
      if (!sanitizedTarget || sanitizedTarget === sanitizedSource) return;
      if (!tagStats.some((tag) => tag.name === sanitizedTarget)) {
        window.alert('Tag cible introuvable.');
        return;
      }

      const internals = resolveInputTagInternalNames(source);
      if (internals.length === 0) {
        return;
      }

      const internalSet = new Set(internals);
      const replacements = internals.map((internal) => {
        const parsed = fromInternalTagName(internal);
        return {
          from: internal,
          to: toInternalTagName(sanitizedTarget, parsed.team),
        };
      });

      const lookup = new Map(replacements.map((entry) => [entry.from, entry.to]));

      updatePhotosInManifest(
        photos
          .filter((photo) => (photo.tags || []).some((tag) => internalSet.has(tag)))
          .map((photo) => photo.key),
        (photo) => {
          const nextTags = new Set(
            Array.isArray(photo.tags)
              ? photo.tags.map((tag) => lookup.get(tag) || tag)
              : []
          );
          return { ...photo, tags: Array.from(nextTags) };
        },
        'Tags fusionnés'
      );
    },
    [photos, tagStats, updatePhotosInManifest, resolveInputTagInternalNames]
  );

  const deleteTag = useCallback(
    (tagName) => {
      const removePhotos = window.confirm(
        `Supprimer également les photos qui portent le tag « ${tagName} » ?`
      );
      const sanitized = normalizeTagInput(tagName);
      if (!sanitized) return;
      const internals = resolveInputTagInternalNames(tagName);
      if (internals.length === 0) return;
      const internalSet = new Set(internals);
      const confirm = window.confirm(
        removePhotos
          ? `Confirmer la suppression du tag ET des photos associées (${tagStats.find((tag) => tag.name === sanitized)?.count || 0})`
          : `Confirmer la suppression du tag « ${tagName} »`
      );
      if (!confirm) return;

      updatePhotosInManifest(
        photos
          .filter((photo) => (photo.tags || []).some((tag) => internalSet.has(tag)))
          .map((photo) => photo.key),
        (photo) => {
          const filteredTags = (photo.tags || []).filter((tag) => !internalSet.has(tag));
          if (removePhotos) {
            return {
              ...photo,
              tags: filteredTags,
              status: 'hard_deleted',
              display: false,
            };
          }
          return {
            ...photo,
            tags: filteredTags,
          };
        },
        'Tag supprimé'
      );
    },
    [photos, tagStats, updatePhotosInManifest, resolveInputTagInternalNames]
  );

  const toggleTagFilter = useCallback((tagName, team = 'team1') => {
    const key = buildTagFilterKey(tagName, team);
    if (!key) return;
    setFilters((prev) => {
      const exists = prev.tags.includes(key);
      const nextTags = exists ? [] : [key];
      return { ...prev, tags: nextTags };
    });
  }, []);

  const toggleSelection = useCallback((key) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  const selectAllVisible = useCallback(() => {
    setSelectedKeys(new Set(visiblePhotos.map((photo) => photo.key)));
  }, [visiblePhotos]);

  const clearSelection = useCallback(() => {
    setSelectedKeys(new Set());
  }, []);

  const handleBulkAddTags = useCallback(() => {
    if (selectedKeys.size === 0) return;
    const input = window.prompt('Tags à ajouter (séparés par des virgules)');
    if (!input) return;
    const tagsToAdd = Array.from(new Set(
      input
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean)
    ));

    if (tagsToAdd.length === 0) return;

    const internalsToAdd = new Set();
    tagsToAdd.forEach((tag) => {
      resolveInputTagInternalNames(tag).forEach((internal) => internalsToAdd.add(internal));
    });
    if (internalsToAdd.size === 0) return;

    updatePhotosInManifest(
      Array.from(selectedKeys),
      (photo) => {
        const merged = new Set(photo.tags || []);
        internalsToAdd.forEach((internal) => merged.add(internal));
        return {
          ...photo,
          tags: Array.from(merged),
        };
      },
      'Tags ajoutés'
    );
  }, [selectedKeys, updatePhotosInManifest, resolveInputTagInternalNames]);

  const handleBulkRemoveTags = useCallback(() => {
    if (selectedKeys.size === 0) return;
    const input = window.prompt(
      'Tags à retirer des photos sélectionnées (séparés par des virgules). Laisser vide pour retirer tous les tags.'
    );
    const tagsToRemove = input
      ? input
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean)
      : null;

    const internalsToRemove = tagsToRemove
      ? new Set(
          tagsToRemove.flatMap((tag) => resolveInputTagInternalNames(tag))
        )
      : null;

    updatePhotosInManifest(
      Array.from(selectedKeys),
      (photo) => {
        if (!Array.isArray(photo.tags) || photo.tags.length === 0) return photo;
        if (!tagsToRemove) {
          return { ...photo, tags: [] };
        }
        if (!internalsToRemove || internalsToRemove.size === 0) {
          return photo;
        }
        const remaining = photo.tags.filter((tag) => !internalsToRemove.has(tag));
        return { ...photo, tags: remaining };
      },
      'Tags retirés'
    );
  }, [selectedKeys, updatePhotosInManifest, resolveInputTagInternalNames]);

  const handleSoftDelete = useCallback(() => {
    if (selectedKeys.size === 0) return;
    const count = selectedKeys.size;
    const confirm = window.confirm(`Soft delete de ${count} photo(s) ?`);
    if (!confirm) return;
    updatePhotosInManifest(
      Array.from(selectedKeys),
      (photo) => ({
        ...photo,
        status: 'deleted',
        display: false,
      }),
      'Photos supprimées (soft)'
    );
  }, [selectedKeys, updatePhotosInManifest]);

  const handleRestore = useCallback(() => {
    if (selectedKeys.size === 0) return;
    updatePhotosInManifest(
      Array.from(selectedKeys),
      (photo) => ({
        ...photo,
        status: 'incomplete',
        display: true,
      }),
      'Photos restaurées'
    );
  }, [selectedKeys, updatePhotosInManifest]);

  const handleHardDelete = useCallback(() => {
    if (selectedKeys.size === 0) return;
    const count = selectedKeys.size;
    const confirm = window.confirm(
      `Supprimer définitivement ${count} photo(s) ? Cette action est irréversible.`
    );
    if (!confirm) return;

    updatePhotosInManifest(
      Array.from(selectedKeys),
      (photo) => ({
        ...photo,
        status: 'hard_deleted',
        display: false,
      }),
      'Photos supprimées définitivement'
    );
  }, [selectedKeys, updatePhotosInManifest]);

  const libraryActionsVisible = selectedKeys.size > 0;

  const recentHistory = useMemo(() => {
    if (!manifest?.photos) return [];
    const entries = [];
    manifest.photos.forEach((photo) => {
      const history = Array.isArray(photo.history) ? photo.history : [];
      history.forEach((entry) => {
        entries.push({
          ...entry,
          photoKey: photo.key || photo.filename,
          filename: photo.filename,
        });
      });
    });

    return entries
      .sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0))
      .slice(0, 20);
  }, [manifest]);

  const handleStatusChange = (value) => {
    setFilters((prev) => ({ ...prev, status: value }));
  };

  if (!matchId) {
    return null;
  }

  return (
    <div className="match-detail">
      {(loading || saving) && <LoadingSpinner />}
      {['pending', 'running'].includes(thumbnailTask.status) && (
        <div className="thumbnail-banner" role="status" aria-live="polite">
          <div className="thumbnail-banner__spinner" />
          <div className="thumbnail-banner__content">
            <strong>Création des aperçus…</strong>
            <span>
              {thumbnailTask.processed}/{thumbnailTask.total || '?'} images traitées
            </span>
            <div className="thumbnail-banner__progress">
              <div
                className="thumbnail-banner__progress-fill"
                style={{
                  width: `${thumbnailTask.total > 0
                    ? Math.min(
                        100,
                        Math.round((thumbnailTask.processed / thumbnailTask.total) * 100)
                      )
                    : thumbnailTask.processed > 0
                      ? 100
                      : 0}%`,
                }}
              />
            </div>
          </div>
        </div>
      )}

      <header className="match-detail__header">
        <button className="match-detail__back" onClick={onBack}>
          <ArrowLeft size={18} />
          Retour
        </button>
        <div className="match-detail__title">
          <h1>{match?.displayName || matchId}</h1>
          <p>{matchId}</p>
        </div>
        <div className="match-detail__actions">
          <button onClick={() => onStartSort(matchId)}>
            <PlayCircle size={18} />
            Commencer à trier
          </button>
          <button onClick={() => setHistoryOpen((prev) => !prev)}>
            <BarChart3 size={18} />
            Détails & Historique
          </button>
          <button onClick={loadManifest}>
            <RefreshCw size={18} />
            Rafraîchir
          </button>
        </div>
      </header>

      {error && (
        <div className="match-detail__error">
          <ShieldAlert size={18} />
          <span>{error}</span>
        </div>
      )}

      <section className="match-detail__content">
        <aside className="match-detail__sidebar">
          <div className="sidebar-section">
            <div className="sidebar-section__header">
              <h2>
                <Tags size={16} /> Tags
              </h2>
              <label className="chip-toggle">
                <input
                  type="checkbox"
                  checked={showUsedOnly}
                  onChange={(event) => setShowUsedOnly(event.target.checked)}
                />
                Utilisés seulement
              </label>
            </div>
            <div className="sidebar-section__search">
              <input
                type="text"
                placeholder="Rechercher un tag"
                value={tagSearch}
                onChange={(event) => setTagSearch(event.target.value)}
              />
            </div>
            <form className="sidebar-section__create" onSubmit={handleCreateTag}>
              <input
                type="text"
                placeholder="Nouveau tag"
                value={newTagName}
                onChange={(event) => setNewTagName(event.target.value)}
              />
              <button type="submit">
                <BookmarkPlus size={16} />
              </button>
            </form>
            <div className="sidebar-section__list">
              {filteredTagStats.length === 0 ? (
                <p className="empty">
                  Aucun tag
                </p>
              ) : (
                filteredTagStats.map((tag) => {
                  const filterKey = buildTagFilterKey(tag.name, tag.team);
                  const active = filterKey ? filters.tags.includes(filterKey) : false;
                  const displayName = formatDisplayTagName(tag.name, tag.team);
                  return (
                    <div
                      key={`${tag.team}-${tag.name}`}
                      className={`tag-row ${active ? 'active' : ''}`}
                    >
                      <button
                        type="button"
                        className="tag-row__label"
                        onClick={() => toggleTagFilter(tag.name, tag.team)}
                      >
                        <span>{displayName}</span>
                        <span className="tag-row__count">{tag.count}</span>
                      </button>
                      <div className="tag-row__actions">
                        <button
                          type="button"
                          onClick={() => renameTag(tag.name)}
                          title="Renommer"
                        >
                          R
                        </button>
                        <button
                          type="button"
                          onClick={() => mergeTag(tag.name)}
                          title="Fusionner"
                        >
                          F
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteTag(tag.name)}
                          title="Supprimer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

        </aside>

        <main className="match-detail__library">
          <div className="library-toolbar">
            <div className="library-toolbar__filters">
              <div className="status-filter">
                {STATUS_FILTERS.map((option) => (
                  <button
                    key={option.value}
                    className={option.value === filters.status ? 'active' : ''}
                    onClick={() => handleStatusChange(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <div className="search-filter">
                <input
                  type="text"
                  placeholder="Rechercher par nom ou tag"
                  value={filters.search}
                  onChange={(event) =>
                    setFilters((prev) => ({ ...prev, search: event.target.value }))
                  }
                />
              </div>
            </div>
            <div className="library-toolbar__view">
              <button
                className={viewMode === 'grid' ? 'active' : ''}
                onClick={() => setViewMode('grid')}
              >
                <Grid size={16} />
              </button>
              <button
                className={viewMode === 'list' ? 'active' : ''}
                onClick={() => setViewMode('list')}
              >
                <ListIcon size={16} />
              </button>
            </div>
          </div>

          {libraryActionsVisible && (
            <div className="library-actions">
              <span>{selectedKeys.size} sélection(s)</span>
              <div className="library-actions__buttons">
                <button onClick={handleBulkAddTags}>Ajouter des tags</button>
                <button onClick={handleBulkRemoveTags}>Retirer des tags</button>
                <button onClick={handleSoftDelete}>Soft delete</button>
                <button onClick={handleRestore}>Restaurer</button>
                <button className="danger" onClick={handleHardDelete}>
                  Hard delete
                </button>
                <button onClick={clearSelection}>Tout désélectionner</button>
              </div>
            </div>
          )}

          <div className={`library-grid library-grid--${viewMode}`}>
            {visiblePhotos.length === 0 ? (
              <div className="library-empty">
                <p>Aucune photo ne correspond aux filtres</p>
              </div>
            ) : (
              visiblePhotos.map((photo) => {
                const isSelected = selectedKeys.has(photo.key);
                const previewKey = photo.thumbnailKey || photo.key;
                const url =
                  preloadCacheRef.current.get(previewKey) ||
                  signedUrls[previewKey] ||
                  preloadCacheRef.current.get(photo.key) ||
                  signedUrls[photo.key];
                const softDeleted = photo.status === 'deleted';
                const hardDeleted = photo.status === 'hard_deleted';
                const untagged = !photo.tags || photo.tags.length === 0;

                return (
                  <div
                    key={photo.key}
                    className={`library-card ${isSelected ? 'selected' : ''} ${softDeleted ? 'soft-deleted' : ''} ${hardDeleted ? 'hard-deleted' : ''}`}
                  >
                    <label className="library-card__select">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelection(photo.key)}
                      />
                    </label>
                    <div className="library-card__thumbnail" onClick={() => toggleSelection(photo.key)}>
                      {url ? (
                        <img src={url} alt={photo.filename} />
                      ) : (
                        <div className="placeholder">Prévisualisation…</div>
                      )}
                    </div>
                    <div className="library-card__meta">
                      <strong>{photo.filename}</strong>
                      <div className="badges">
                        {softDeleted && <span className="badge badge--warn">Soft deleted</span>}
                        {hardDeleted && <span className="badge badge--danger">Hard deleted</span>}
                        {untagged && <span className="badge badge--info">Non taguée</span>}
                        {photo.status === 'complete' && (
                          <span className="badge badge--success">Triée</span>
                        )}
                      </div>
                      <div className="tags">
                        {(photo.tags || []).map((tag) => {
                          const parsed = fromInternalTagName(tag);
                          const displayTag = formatDisplayTagName(parsed.name, parsed.team);
                          return (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => toggleTagFilter(parsed.name, parsed.team)}
                            >
                              #{displayTag}
                            </button>
                          );
                        })}
                        {(photo.tags || []).length === 0 && (
                          <span className="tags__empty">Aucun tag</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {visiblePhotos.length < filteredPhotos.length && (
            <div className="library-load-more">
              <button onClick={() => setPage((prev) => prev + 1)}>
                Charger plus
              </button>
            </div>
          )}

      {!libraryActionsVisible && visiblePhotos.length > 0 && (
        <div className="library-selection-controls">
          <button onClick={selectAllVisible}>Tout sélectionner</button>
          <button onClick={clearSelection}>Effacer la sélection</button>
        </div>
      )}
    </main>
  </section>

      {historyOpen && (
        <div className="match-detail__modal" role="dialog" aria-modal="true">
          <div
            className="match-detail__modal-backdrop"
            onClick={() => setHistoryOpen(false)}
          />
          <div className="match-detail__modal-window">
            <div className="match-detail__modal-header">
              <h2>Détails & Historique</h2>
              <button
                type="button"
                className="match-detail__modal-close"
                onClick={() => setHistoryOpen(false)}
                aria-label="Fermer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="match-detail__modal-body">
              <div className="match-detail__summary match-detail__summary--modal">
                <div className="summary-card summary-card--progress">
                  <div className="summary-card__title">Progression</div>
                  <div className="progress-bar">
                    <div
                      className="progress-bar__fill"
                      style={{ width: `${summary.progressPercent}%` }}
                    />
                  </div>
                  <div className="summary-card__metrics">
                    <span>{summary.processed} traitées</span>
                    <span>{summary.remaining} restantes</span>
                    <span>{summary.progressPercent}%</span>
                  </div>
                </div>
                <div className="summary-card">
                  <div className="summary-card__icon">
                    <ImageIcon size={18} />
                  </div>
                  <div className="summary-card__content">
                    <span>Total</span>
                    <strong>{summary.total}</strong>
                  </div>
                </div>
                <div className="summary-card">
                  <div className="summary-card__icon">
                    <PlayCircle size={18} />
                  </div>
                  <div className="summary-card__content">
                    <span>Triées</span>
                    <strong>{summary.processed}</strong>
                  </div>
                </div>
                <div className="summary-card">
                  <div className="summary-card__icon">
                    <Filter size={18} />
                  </div>
                  <div className="summary-card__content">
                    <span>Non taguées</span>
                    <strong>{summary.untagged}</strong>
                  </div>
                </div>
                <div className="summary-card">
                  <div className="summary-card__icon summary-card__icon--warn">
                    <Trash2 size={18} />
                  </div>
                  <div className="summary-card__content">
                    <span>Supprimées (soft)</span>
                    <strong>{summary.softDeleted}</strong>
                  </div>
                </div>
                <div className="summary-card">
                  <div className="summary-card__icon summary-card__icon--danger">
                    <Trash2 size={18} />
                  </div>
                  <div className="summary-card__content">
                    <span>Supprimées (hard)</span>
                    <strong>{summary.hardDeleted}</strong>
                  </div>
                </div>
          <div className="summary-card summary-card--top-tags">
            <div className="summary-card__title">Top tags</div>
            <ul>
              {topTags.map((tag) => (
                <li key={`${tag.team}-${tag.name}`}>
                  <span>{formatDisplayTagName(tag.name, tag.team)}</span>
                  <span>{tag.count}</span>
                </li>
              ))}
              {topTags.length === 0 && <li>Aucun tag</li>}
            </ul>
                </div>
              </div>

              <div className="match-detail__modal-history">
                <h3>Historique récent</h3>
                <ul>
                  {recentHistory.length === 0 && <li>Aucune activité récente</li>}
                  {recentHistory.map((entry) => (
                    <li key={entry.id || `${entry.photoKey}-${entry.timestamp}`}>
                      <span>{entry.action}</span>
                      <small>
                        {entry.filename || entry.photoKey} ·{' '}
                        {entry.timestamp
                          ? new Date(entry.timestamp).toLocaleString()
                          : 'Date inconnue'}
                      </small>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MatchDetail;
