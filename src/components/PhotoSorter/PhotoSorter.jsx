import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import TopBar from '../TopBar/TopBar';
import ImageViewer from '../ImageViewer/ImageViewer';
import TagGalleryModal from '../TagGalleryModal/TagGalleryModal';
import SwipeHandler from '../SwipeHandler/SwipeHandler';
import {
  normalizeTagInput,
  toInternalTagName,
  fromInternalTagName,
  isSameTag,
  syncManifestTags,
  formatDisplayTagName,
} from '../../utils/tagUtils';
import './PhotoSorter.css';

const buildFileList = (matchId, manifest, { hideCompleted = false } = {}) => {
  if (!manifest?.photos) return [];

  const visiblePhotos = manifest.photos.filter((photo) => {
    if (!photo) return false;
    if (photo.status === 'deleted' || photo.status === 'hard_deleted') return false;
    if (hideCompleted && photo.status === 'complete') return false;
    if (photo.display === false) return false;
    return true;
  });

  return visiblePhotos.map((photo, index) => {
    const key = photo.key || `${matchId}/${photo.filename}`;
    const filename = photo.filename || key.split('/').pop();

    return {
      key,
      thumbnailKey: photo.thumbnailKey || null,
      index,
      filename,
      status: photo.status || 'incomplete',
      tags: Array.isArray(photo.tags)
        ? photo.tags.map((tag) => {
            const parsed = fromInternalTagName(tag);
            return formatDisplayTagName(parsed.name, parsed.team);
          })
        : [],
      selectionState: photo.selectionState || 'none',
    };
  });
};

const findPhotoEntry = (manifest, key) =>
  manifest?.photos?.find(
    (photo) =>
      photo &&
      (photo.key === key ||
        photo.path === key ||
        `${manifest.match || ''}/${photo.filename}` === key)
  );

const PhotoSorter = ({ prefix, mode = 'standard', onBack, onLoading, onError }) => {
  const [files, setFiles] = useState([]);
  const [manifest, setManifest] = useState(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [tags, setTags] = useState([]);
  const [selectedTags, setSelectedTags] = useState([]);
  const [teamNames, setTeamNames] = useState({ team1: 'Équipe 1', team2: 'Équipe 2' });
  const [signedUrls, setSignedUrls] = useState({});
  const [thumbnailUrls, setThumbnailUrls] = useState({});
  const [loading, setLoading] = useState(true);
  const [actionMessage, setActionMessage] = useState(null);
  const [tagGallery, setTagGallery] = useState({ tag: null, items: [], loading: false, error: null });
  const [infoPanelExpanded, setInfoPanelExpanded] = useState(false);
  const preloadCacheRef = useRef(new Map());
  const thumbnailCacheRef = useRef(new Map());
  const viewerAnchorRef = useRef(null);
  const [viewerAnimation, setViewerAnimation] = useState(null);
  const pendingActionRef = useRef(null);
  const actionLockRef = useRef(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hideCompleted, setHideCompleted] = useState(true);
  const numberSequenceRef = useRef({
    active: false,
    digits: [],
    startedAt: 0,
    team: 'team1',
    append: false,
    source: null,
  });
  const filesRef = useRef([]);
  const hiResCacheRef = useRef(new Set());
  const persistQueueRef = useRef(Promise.resolve());

  const applyManifest = useCallback((incomingManifest, fileListOverride) => {
    if (!incomingManifest) return;

    const manifestTags = Array.isArray(incomingManifest.tags)
      ? incomingManifest.tags
      : [];

    const seenTags = new Set();
    const normalizedTags = [];

    manifestTags.forEach((tag) => {
      if (!tag) return;
      const team = tag?.team === 'team2' ? 'team2' : 'team1';
      const rawName = typeof tag?.name === 'string' ? tag.name : '';
      const parsed = fromInternalTagName(rawName, team);
      const displayName = normalizeTagInput(parsed.name);
      if (!displayName) return;
      const key = `${team}::${displayName.toLowerCase()}`;
      if (seenTags.has(key)) return;
      seenTags.add(key);
      normalizedTags.push({ name: displayName, team });
    });

    const updatedTeamNames = {
      team1: incomingManifest?.tagTeams?.team1?.name?.trim() || 'Équipe 1',
      team2: incomingManifest?.tagTeams?.team2?.name?.trim() || 'Équipe 2',
    };

    setManifest(incomingManifest);
    setTeamNames(updatedTeamNames);
    setTags(normalizedTags);
    setSelectedTags((prev) => {
      if (!Array.isArray(prev) || prev.length === 0) return [];
      return prev
        .map((tag) => normalizedTags.find((candidate) => isSameTag(candidate, tag)))
        .filter(Boolean);
    });

    const nextFiles = fileListOverride || buildFileList(prefix, incomingManifest, { hideCompleted });
    setFiles(nextFiles);
  }, [prefix, hideCompleted]);

  const resolveThumbnailUrl = useCallback((thumbnailKey) => {
    if (!thumbnailKey) return null;
    if (thumbnailCacheRef.current.has(thumbnailKey)) {
      return thumbnailCacheRef.current.get(thumbnailKey);
    }
    if (thumbnailUrls[thumbnailKey]) {
      return thumbnailUrls[thumbnailKey];
    }
    return null;
  }, [thumbnailUrls]);

  const ensureThumbnailUrls = useCallback(async (entries = []) => {
    const keys = entries
      .map((entry) => {
        if (!entry) return null;
        if (typeof entry === 'string') return entry;
        return entry.thumbnailKey || null;
      })
      .filter(Boolean);

    if (keys.length === 0) {
      return {};
    }

    const uniqueKeys = Array.from(new Set(keys));
    const missingKeys = uniqueKeys.filter(
      (key) => !thumbnailCacheRef.current.has(key)
    );

    const fetchedUrls = {};

    if (missingKeys.length > 0) {
      const chunkSize = 50;
      for (let i = 0; i < missingKeys.length; i += chunkSize) {
        const chunk = missingKeys.slice(i, i + chunkSize);

        try {
          const response = await fetch('/api/signed-urls', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ keys: chunk, expiresIn: 7200 }),
          });

          if (response.ok) {
            const { urls } = await response.json();
            urls.forEach(({ key, signedUrl }) => {
              thumbnailCacheRef.current.set(key, signedUrl);
              fetchedUrls[key] = signedUrl;
            });

            if (urls.length > 0) {
              setThumbnailUrls((prev) => ({ ...prev, ...fetchedUrls }));
            }
          }
        } catch (error) {
          console.warn('Failed to fetch thumbnail URLs:', error);
        }
      }
    }

    const resolved = {};
    uniqueKeys.forEach((key) => {
      if (thumbnailCacheRef.current.has(key)) {
        resolved[key] = thumbnailCacheRef.current.get(key);
      } else if (fetchedUrls[key]) {
        resolved[key] = fetchedUrls[key];
      }
    });

    return resolved;
  }, []);

  const PRELOAD_BUFFER = 10; // Number of images to preload ahead and behind
  const PREVIEW_STRIP_WINDOW = 12;

  const prefetchAllThumbnails = useCallback((list) => {
    const keys = list
      .map((file) => file?.thumbnailKey)
      .filter(Boolean);

    if (keys.length === 0) {
      return;
    }

    const BATCH_SIZE = 80;
    let index = 0;

    const fetchNextBatch = async () => {
      if (index >= keys.length) {
        return;
      }

      const batch = keys.slice(index, index + BATCH_SIZE);
      index += BATCH_SIZE;
      await ensureThumbnailUrls(batch);

      if (index < keys.length) {
        setTimeout(fetchNextBatch, 0);
      }
    };

    fetchNextBatch();
  }, [ensureThumbnailUrls]);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      onLoading(true);

      preloadCacheRef.current.clear();
      thumbnailCacheRef.current.clear();
      setSignedUrls({});
      setThumbnailUrls({});

      const response = await fetch(`/api/match/${prefix}/manifest`);
      if (!response.ok) {
        throw new Error('Failed to load match manifest');
      }

      const data = await response.json();
      const loadedManifest = data.manifest;

      const fileList = buildFileList(prefix, loadedManifest, { hideCompleted });

      applyManifest(loadedManifest, fileList);

      const maxIndex = Math.max(0, fileList.length - 1);
      const startIndex = Math.min(loadedManifest?.progress?.lastIndex || 0, maxIndex);
      setCurrentIndex(startIndex);
      const thumbWindowStart = Math.max(0, startIndex - PRELOAD_BUFFER);
      const thumbWindowEnd = Math.min(fileList.length, startIndex + PREVIEW_STRIP_WINDOW);
      await ensureThumbnailUrls(fileList.slice(thumbWindowStart, thumbWindowEnd));
      setTimeout(() => {
        prefetchAllThumbnails(fileList);
      }, 0);
    } catch (error) {
      console.error('Error loading data:', error);
      onError(error.message);
    } finally {
      setLoading(false);
      onLoading(false);
    }
  }, [prefix, onLoading, onError, ensureThumbnailUrls, prefetchAllThumbnails, applyManifest]);

  const preloadImages = useCallback(async () => {
    if (files.length === 0) return;

    const startIndex = Math.max(0, currentIndex - PRELOAD_BUFFER);
    const endIndex = Math.min(files.length - 1, currentIndex + PRELOAD_BUFFER);
    const imagesToPreload = [];
    const thumbnailsToPreload = new Set();

    for (let i = startIndex; i <= endIndex; i++) {
      const file = files[i];
      if (!preloadCacheRef.current.has(file.key)) {
        imagesToPreload.push(file.key);
      }

      if (file.thumbnailKey && !thumbnailCacheRef.current.has(file.thumbnailKey)) {
        thumbnailsToPreload.add(file.thumbnailKey);
      }
    }

    if (imagesToPreload.length > 0) {
      try {
        const response = await fetch('/api/signed-urls', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            keys: imagesToPreload,
            expiresIn: 7200 // 2 hours
          })
        });

        if (response.ok) {
          const { urls } = await response.json();
          const newUrls = {};

          urls.forEach(({ key, signedUrl }) => {
            newUrls[key] = signedUrl;
            preloadCacheRef.current.set(key, signedUrl);

            // Preload the image
            const img = new Image();
            img.src = signedUrl;
          });

          setSignedUrls(prev => ({ ...prev, ...newUrls }));
        }
      } catch (error) {
        console.warn('Failed to preload images:', error);
      }
    }

    if (thumbnailsToPreload.size > 0) {
      ensureThumbnailUrls(Array.from(thumbnailsToPreload));
    }
  }, [currentIndex, files, ensureThumbnailUrls]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (files.length > 0) {
      preloadImages();
    }
  }, [preloadImages, files.length]);

  const ensureSignedUrls = useCallback(async (keys) => {
    if (keys.length === 0) {
      return {};
    }

    const uniqueKeys = Array.from(new Set(keys));
    const missingKeys = uniqueKeys.filter(key =>
      !preloadCacheRef.current.has(key) && !signedUrls[key]
    );

    let fetchedUrls = {};

    if (missingKeys.length > 0) {
      try {
        const response = await fetch('/api/signed-urls', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ keys: missingKeys, expiresIn: 7200 })
        });

        if (response.ok) {
          const { urls } = await response.json();
          urls.forEach(({ key, signedUrl }) => {
            fetchedUrls[key] = signedUrl;
            preloadCacheRef.current.set(key, signedUrl);
          });

          if (Object.keys(fetchedUrls).length > 0) {
            setSignedUrls(prev => ({ ...prev, ...fetchedUrls }));
          }
        }
      } catch (error) {
        console.error('Failed to fetch signed URLs:', error);
      }
    }

    const resolvedUrls = {};
    uniqueKeys.forEach((key) => {
      if (preloadCacheRef.current.has(key)) {
        resolvedUrls[key] = preloadCacheRef.current.get(key);
      } else if (signedUrls[key]) {
        resolvedUrls[key] = signedUrls[key];
      } else if (fetchedUrls[key]) {
        resolvedUrls[key] = fetchedUrls[key];
      }
    });

    return resolvedUrls;
  }, [signedUrls]);

  const persistManifest = useCallback(async (nextManifest, options = {}) => {
    const { reuseFileList = true } = options;
    try {
      const response = await fetch(`/api/match/${prefix}/manifest`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextManifest)
      });

      if (!response.ok) {
        throw new Error('Failed to update manifest');
      }

      const data = await response.json();
      const savedManifest = data.manifest || nextManifest;
      applyManifest(savedManifest, reuseFileList ? filesRef.current : undefined);
    } catch (error) {
      console.error('Error updating manifest:', error);
      onError('Failed to save changes');
    }
  }, [prefix, onError, applyManifest]);

  const schedulePersist = useCallback((nextManifest) => {
    persistQueueRef.current = persistQueueRef.current
      .then(() => persistManifest(nextManifest, { reuseFileList: true }))
      .catch((error) => {
        console.error('Persist queue error:', error);
      });
  }, [persistManifest]);

  const executeAction = useCallback(async (action) => {
    if (!manifest || files.length === 0) return;

    const currentFile = files[currentIndex];
    if (!currentFile) return;

    const requiresTags = action === 'right' || action === 'up';

    if (requiresTags && selectedTags.length === 0) {
      setActionMessage('Select at least one tag before applying this action.');
      return;
    }

    const manifestPhotoIndex = manifest.photos.findIndex((photo) =>
      photo && (photo.key === currentFile.key || photo.path === currentFile.key)
    );

    if (manifestPhotoIndex === -1) {
      onError('Photo not found in manifest');
      return;
    }

    try {
      setLoading(true);
      setActionMessage(null);

      const timestamp = new Date().toISOString();
      const nextManifest = { ...manifest, photos: [...manifest.photos] };
      const photoEntry = { ...nextManifest.photos[manifestPhotoIndex] };
      const key = photoEntry.key || currentFile.key;
      const beforeState = {
        tags: Array.isArray(photoEntry.tags) ? [...photoEntry.tags] : [],
        status: photoEntry.status || 'incomplete',
        display: photoEntry.display !== false,
        selected: photoEntry.selected === true,
        selectionState: photoEntry.selectionState || 'none',
      };

      const appliedTags = requiresTags
        ? selectedTags.map((tag) => toInternalTagName(tag.name, tag.team))
        : Array.isArray(photoEntry.tags)
          ? [...photoEntry.tags]
          : [];

      let status = photoEntry.status || 'incomplete';
      let selectionState = photoEntry.selectionState || 'none';
      let display = photoEntry.display !== false;
      let selected = photoEntry.selected === true;
      let historyAction = 'update';

      switch (action) {
        case 'right':
          status = 'complete';
          selectionState = 'complete';
          selected = true;
          display = true;
          historyAction = 'tag_complete';
          break;
        case 'up':
          status = 'incomplete';
          selectionState = 'partial';
          selected = true;
          display = true;
          historyAction = 'tag_partial';
          break;
        case 'left':
          status = 'to_review';
          selectionState = 'none';
          selected = false;
          historyAction = 'mark_review';
          break;
        case 'down':
          status = 'deleted';
          selectionState = 'none';
          selected = false;
          display = false;
          historyAction = 'mark_deleted';
          break;
        default:
          return;
      }

      photoEntry.tags = appliedTags;
      photoEntry.status = status;
      photoEntry.display = display;
      photoEntry.selected = selected;
      photoEntry.selectionState = selectionState;
      photoEntry.updatedAt = timestamp;
      photoEntry.key = key;

      const afterState = {
        tags: [...photoEntry.tags],
        status: photoEntry.status,
        display: photoEntry.display,
        selected: photoEntry.selected,
        selectionState: photoEntry.selectionState,
      };

      photoEntry.history = Array.isArray(photoEntry.history)
        ? [...photoEntry.history]
        : [];
      photoEntry.history.push({
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        action: historyAction,
        before: beforeState,
        after: afterState,
        timestamp,
        user: 'system',
      });

      nextManifest.photos[manifestPhotoIndex] = photoEntry;
      nextManifest.progress = {
        ...nextManifest.progress,
        lastIndex: currentIndex,
      };

      // Sync tags collection while preserving team ownership
      const tagAccumulator = new Map();
      const registerTag = (tag, fallbackTeam = 'team1') => {
        if (!tag) return;

        let displayName = '';
        let resolvedTeam = fallbackTeam === 'team2' ? 'team2' : 'team1';

        if (typeof tag === 'string') {
          const parsed = fromInternalTagName(tag, fallbackTeam);
          displayName = normalizeTagInput(parsed.name);
          resolvedTeam = parsed.team;
        } else {
          resolvedTeam = tag.team === 'team2' ? 'team2' : fallbackTeam;
          displayName = normalizeTagInput(tag.name || '');
        }

        if (!displayName) return;
        const key = `${resolvedTeam}::${displayName.toLowerCase()}`;
        if (!tagAccumulator.has(key)) {
          tagAccumulator.set(key, { name: displayName, team: resolvedTeam });
        }
      };

      (Array.isArray(tags) ? tags : []).forEach((tag) => registerTag(tag));
      (Array.isArray(manifest?.tags) ? manifest.tags : []).forEach((tag) => registerTag(tag));
      (Array.isArray(selectedTags) ? selectedTags : []).forEach((tag) =>
        registerTag(tag, 'team1')
      );
      (Array.isArray(photoEntry.tags) ? photoEntry.tags : []).forEach((tag) =>
        registerTag(tag, 'team1')
      );

      const manifestTagsSnapshot = Array.from(tagAccumulator.values());

      const manifestForPersist = {
        ...nextManifest,
        tags: manifestTagsSnapshot.map((tag) => ({
          name: toInternalTagName(tag.name, tag.team),
          team: tag.team,
        })),
        tagTeams: {
          team1: { name: teamNames.team1 },
          team2: { name: teamNames.team2 },
        },
      };

      setManifest(syncManifestTags(manifestForPersist));
      setTags(manifestTagsSnapshot);

      await persistManifest(manifestForPersist);

      const updatedFiles = buildFileList(prefix, manifestForPersist, { hideCompleted });
      setFiles(updatedFiles);

      if (action === 'down' || action === 'right') {
        if (updatedFiles.length === 0) {
          setCurrentIndex(0);
        } else if (currentIndex >= updatedFiles.length) {
          setCurrentIndex(updatedFiles.length - 1);
        } else {
          setCurrentIndex(currentIndex);
        }
      } else if (currentIndex < updatedFiles.length - 1) {
        setCurrentIndex(currentIndex + 1);
      }
    } catch (error) {
      console.error('Error performing action:', error);
      onError(error.message);
    } finally {
      setLoading(false);
    }
  }, [manifest, files, currentIndex, selectedTags, onError, persistManifest, prefix, tags, teamNames]);

  const handleAction = async (action) => {
    if (!manifest || files.length === 0 || loading || actionLockRef.current) return;

    if (action === 'down') {
      actionLockRef.current = true;
      pendingActionRef.current = 'down';
      setViewerAnimation('slide-down');
      return;
    }

    actionLockRef.current = true;
    try {
      await executeAction(action);
    } finally {
      actionLockRef.current = false;
    }
  };

  const handleViewerAnimationEnd = useCallback(async () => {
    setViewerAnimation(null);
    const pending = pendingActionRef.current;
    if (!pending) {
      actionLockRef.current = false;
      return;
    }

    pendingActionRef.current = null;

    try {
      await executeAction(pending);
    } finally {
      actionLockRef.current = false;
    }
  }, [executeAction]);



  const handleUndo = async () => {
    if (!manifest) return;

    try {
      setLoading(true);

      const nextManifest = {
        ...manifest,
        photos: manifest.photos.map((photo) => ({
          ...photo,
          history: Array.isArray(photo.history) ? [...photo.history] : [],
        })),
      };

      let latestIndex = -1;
      let latestTimestamp = 0;

      nextManifest.photos.forEach((photo, index) => {
        const history = Array.isArray(photo.history) ? photo.history : [];
        if (history.length === 0) return;
        const lastEntry = history[history.length - 1];
        const entryTime = new Date(lastEntry?.timestamp || 0).getTime();
        if (Number.isFinite(entryTime) && entryTime >= latestTimestamp) {
          latestTimestamp = entryTime;
          latestIndex = index;
        }
      });

      if (latestIndex === -1) {
        setActionMessage('No action to undo');
        setLoading(false);
        return;
      }

      const photoEntry = nextManifest.photos[latestIndex];
      const history = photoEntry.history;
      const lastEntry = history.pop();
      const fallbackState = {
        tags: [],
        status: 'incomplete',
        display: true,
        selected: false,
        selectionState: 'none',
      };
      const previousState = lastEntry?.before || fallbackState;

      photoEntry.tags = Array.isArray(previousState.tags) ? [...previousState.tags] : [];
      photoEntry.status = previousState.status || 'incomplete';
      photoEntry.display = previousState.display !== false;
      photoEntry.selected = previousState.selected === true;
      photoEntry.selectionState = previousState.selectionState || 'none';
      photoEntry.updatedAt = new Date().toISOString();

      nextManifest.tags = tags.map((tag) => ({ name: tag.name, team: tag.team }));
      nextManifest.tagTeams = {
        team1: { name: teamNames.team1 },
        team2: { name: teamNames.team2 },
      };

      setManifest(nextManifest);

      await persistManifest(nextManifest);

      const updatedFiles = buildFileList(prefix, nextManifest, { hideCompleted });
      setFiles(updatedFiles);

      const focusIndex = updatedFiles.findIndex((file) => file.key === photoEntry.key);
      if (focusIndex >= 0) {
        setCurrentIndex(focusIndex);
      } else if (updatedFiles.length > 0) {
        setCurrentIndex(Math.min(currentIndex, updatedFiles.length - 1));
      } else {
        setCurrentIndex(0);
      }
    } catch (error) {
      console.error('Error undoing:', error);
      onError(error.message || 'Failed to undo last action');
    } finally {
      setLoading(false);
    }
  };

  const handleTagCreate = useCallback(async (tagName, teamKey = 'team1', options = {}) => {
    const trimmed = (tagName || '').trim();
    if (!trimmed) {
      return;
    }

    const normalizedTeam = teamKey === 'team2' ? 'team2' : 'team1';
    const normalizedName = normalizeTagInput(trimmed);
    if (!normalizedName) {
      return;
    }

    const updatedTeamNames = {
      ...teamNames,
    };

    if (options?.teamName && options.teamName.trim().length > 0) {
      updatedTeamNames[normalizedTeam] = options.teamName.trim();
    }

    let tagAlreadyExists = false;
    let updatedTagsSnapshot = null;

    setTags((prev) => {
      if (
        prev.find(
          (tag) =>
            tag.team === normalizedTeam &&
            normalizeTagInput(tag.name).toLowerCase() === normalizedName.toLowerCase()
        )
      ) {
        tagAlreadyExists = true;
        return prev;
      }
      const updated = [...prev, { name: normalizedName, team: normalizedTeam }];
      updatedTagsSnapshot = updated;
      return updated;
    });

    if (tagAlreadyExists) {
      onError('Tag already exists');
      return;
    }

    const tagsForPersist = (updatedTagsSnapshot || [
      ...tags,
      { name: normalizedName, team: normalizedTeam },
    ]);

    setTeamNames(updatedTeamNames);

    const nextManifest = {
      ...(manifest || { photos: [], tags: [], progress: { lastIndex: 0, pass: 1 } }),
      tags: tagsForPersist.map((tag) => ({
        name: toInternalTagName(tag.name, tag.team),
        team: tag.team,
      })),
      tagTeams: {
        team1: { name: updatedTeamNames.team1 },
        team2: { name: updatedTeamNames.team2 },
      },
    };

    setManifest(syncManifestTags(nextManifest));
    await persistManifest(nextManifest);
  }, [teamNames, tags, manifest, persistManifest, onError]);

  const handleQuickTagCreate = useCallback(() => {
    const tagName = window.prompt('Nom du nouveau tag ?');
    if (!tagName) return;

    const defaultPrompt = `Equipe ? (1 = ${teamNames.team1}, 2 = ${teamNames.team2}). Option : "1:Nouveau nom" pour renommer.`;
    const teamInput = window.prompt(defaultPrompt);
    if (!teamInput) return;

    const raw = teamInput.trim();
    if (!raw) return;

    let normalizedTeam = null;
    let customName = null;

    const [teamPart, namePart] = raw.split(':');
    const teamSpecifier = teamPart.trim().toLowerCase();

    if (teamSpecifier === '1' || teamSpecifier === teamNames.team1.toLowerCase()) {
      normalizedTeam = 'team1';
    } else if (teamSpecifier === '2' || teamSpecifier === teamNames.team2.toLowerCase()) {
      normalizedTeam = 'team2';
    }

    if (!normalizedTeam) {
      onError('Equipe inconnue. Entrez 1 ou 2.');
      return;
    }

    if (namePart && namePart.trim().length > 0) {
      customName = namePart.trim();
    }

    handleTagCreate(tagName, normalizedTeam, { teamName: customName });
  }, [teamNames, handleTagCreate, onError]);

  const handleTagShortcut = useCallback((teamKey, index, append = false) => {
    const normalizedTeam = teamKey === 'team2' ? 'team2' : 'team1';
    if (index <= 0) return;

    const teamTags = tags.filter((tag) => tag.team === normalizedTeam);
    const targetTag = teamTags[index - 1];

    if (!targetTag) {
      return;
    }

    setSelectedTags((prev) => {
      const match = (tag) => isSameTag(tag, targetTag);
      const existing = prev?.find(match);

      if (append) {
        if (existing) {
          return prev.filter((tag) => !match(tag));
        }
        return Array.isArray(prev) ? [...prev, targetTag] : [targetTag];
      }

      if (existing) {
        return prev.filter((tag) => !match(tag));
      }

      return [targetTag];
    });
  }, [tags]);

  const handleToggleFullscreen = useCallback((nextState) => {
    const hasFile = files[currentIndex];
    const desired = typeof nextState === 'boolean' ? nextState : undefined;

    if (!hasFile && desired !== false) {
      return;
    }

    setIsFullscreen((prev) => {
      if (typeof nextState === 'boolean') {
        return nextState;
      }
      return !prev;
    });
  }, [files, currentIndex]);

  const handleTeamRename = async (teamKey, newName) => {
    const normalizedTeam = teamKey === 'team2' ? 'team2' : 'team1';
    const trimmedName = (newName || '').trim();
    if (!trimmedName) return;

    const updatedTeamNames = {
      ...teamNames,
      [normalizedTeam]: trimmedName,
    };

    setTeamNames(updatedTeamNames);

    if (!manifest) return;

    const nextManifest = {
      ...manifest,
      tagTeams: {
        team1: { name: updatedTeamNames.team1 },
        team2: { name: updatedTeamNames.team2 },
      },
    };

    setManifest(nextManifest);
    await persistManifest(nextManifest);
  };

  const toggleHideCompleted = () => {
    setHideCompleted((prev) => !prev);
  };

  useEffect(() => {
    setSelectedTags((prev) => {
      if (!Array.isArray(prev) || prev.length === 0) return prev;
      return prev
        .map((tag) => tags.find((candidate) => isSameTag(candidate, tag)))
        .filter(Boolean);
    });
  }, [tags]);

  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  const markHiResCached = useCallback((key) => {
    if (!key) return;
    hiResCacheRef.current.add(key);
  }, []);

  const isHiResCached = useCallback((key) => {
    if (!key) return false;
    return hiResCacheRef.current.has(key);
  }, []);

  const handleTagReorder = useCallback(
    async (nextOrder) => {
      if (!Array.isArray(nextOrder)) {
        return;
      }

      const sanitized = nextOrder
        .map((tag) => ({
          name: normalizeTagInput(tag?.name || ''),
          team: tag?.team === 'team2' ? 'team2' : 'team1',
        }))
        .filter((tag) => tag.name.length > 0);

      setTags(sanitized);
      setSelectedTags((prev) => {
        if (!Array.isArray(prev) || prev.length === 0) return prev;
        return prev
          .map((tag) => sanitized.find((candidate) => isSameTag(candidate, tag)))
          .filter(Boolean);
      });

      const baseManifest = manifest || {
        photos: [],
        tags: [],
        progress: { lastIndex: 0, pass: 1 },
      };

      const nextManifest = {
        ...baseManifest,
        tags: sanitized.map((tag) => ({
          name: toInternalTagName(tag.name, tag.team),
          team: tag.team,
        })),
        tagTeams: {
          team1: { name: teamNames.team1 },
          team2: { name: teamNames.team2 },
        },
      };

      setManifest(syncManifestTags(nextManifest));
      await persistManifest(nextManifest);
    },
    [manifest, persistManifest, teamNames]
  );

  const handleTagRename = useCallback(
    async (tagToRename, nextName) => {
      if (!tagToRename) {
        return;
      }

      const trimmed = (nextName || '').trim();
      if (trimmed.length === 0) {
        onError('Le nom du tag ne peut pas être vide');
        return;
      }

      const normalizedTeam = tagToRename.team === 'team2' ? 'team2' : 'team1';
      const sanitizedName = normalizeTagInput(trimmed);
      if (!sanitizedName) {
        onError('Le nom du tag ne peut pas être vide');
        return;
      }

      const exists = tags.some(
        (candidate) =>
          candidate.team === normalizedTeam &&
          normalizeTagInput(candidate.name).toLowerCase() === sanitizedName.toLowerCase() &&
          !isSameTag(candidate, tagToRename)
      );

      if (exists) {
        onError('Un tag avec ce nom existe déjà dans cette équipe');
        return;
      }

      const updatedTags = tags.map((candidate) =>
        candidate.team === normalizedTeam && isSameTag(candidate, tagToRename)
          ? { ...candidate, name: sanitizedName }
          : candidate
      );

      const baseManifest = manifest || {
        photos: [],
        tags: [],
        progress: { lastIndex: 0, pass: 1 },
      };

      const previousInternal = toInternalTagName(tagToRename.name, normalizedTeam);
      const nextInternal = toInternalTagName(sanitizedName, normalizedTeam);

      const renameTagInArray = (tagList) =>
        Array.isArray(tagList)
          ? tagList.map((name) => (name === previousInternal ? nextInternal : name))
          : tagList;

      const renameHistoryEntry = (entry) => {
        if (!entry) return entry;
        const updatedEntry = { ...entry };
        if (entry.before && Array.isArray(entry.before.tags)) {
          updatedEntry.before = {
            ...entry.before,
            tags: renameTagInArray(entry.before.tags),
          };
        }
        if (entry.after && Array.isArray(entry.after.tags)) {
          updatedEntry.after = {
            ...entry.after,
            tags: renameTagInArray(entry.after.tags),
          };
        }
        return updatedEntry;
      };

      const updatedPhotos = (baseManifest.photos || []).map((photo) => {
        if (!photo) return photo;

        const shouldUpdateTags = Array.isArray(photo.tags)
          ? photo.tags.includes(previousInternal)
          : false;

        const shouldUpdateHistory = Array.isArray(photo.history) && photo.history.some((entry) => {
          const beforeHas = Array.isArray(entry?.before?.tags)
            ? entry.before.tags.includes(previousInternal)
            : false;
          const afterHas = Array.isArray(entry?.after?.tags)
            ? entry.after.tags.includes(previousInternal)
            : false;
          return beforeHas || afterHas;
        });

        if (!shouldUpdateTags && !shouldUpdateHistory) {
          return photo;
        }

        const updatedPhoto = { ...photo };

        if (shouldUpdateTags) {
          updatedPhoto.tags = renameTagInArray(photo.tags);
        }

        if (shouldUpdateHistory) {
          updatedPhoto.history = Array.isArray(photo.history)
            ? photo.history.map(renameHistoryEntry)
            : photo.history;
        }

        return updatedPhoto;
      });

      const nextManifest = {
        ...baseManifest,
        photos: updatedPhotos,
        tags: updatedTags.map((tag) => ({
          name: toInternalTagName(tag.name, tag.team),
          team: tag.team,
        })),
        tagTeams: {
          team1: { name: teamNames.team1 },
          team2: { name: teamNames.team2 },
        },
      };

      setTags(updatedTags);
      setSelectedTags((prev) => {
        if (!Array.isArray(prev) || prev.length === 0) return prev;
        return prev
          .map((tag) =>
            tag.team === normalizedTeam && isSameTag(tag, tagToRename)
              ? { ...tag, name: sanitizedName }
              : tag
          )
          .filter(Boolean);
      });

      setManifest(syncManifestTags(nextManifest));
      setFiles(buildFileList(prefix, nextManifest, { hideCompleted }));

      setTagGallery((prev) => {
        if (!prev.tag || !isSameTag(prev.tag, tagToRename)) {
          return prev;
        }
        return { ...prev, tag: { ...prev.tag, name: sanitizedName } };
      });

      await persistManifest(nextManifest);
    },
    [manifest, tags, teamNames, prefix, hideCompleted, persistManifest, onError]
  );

  const handleCombineTags = useCallback(
    async (teamKey, tagsToMerge, nextName) => {
      const normalizedTeam = teamKey === 'team2' ? 'team2' : 'team1';

      const trimmed = (nextName || '').trim();
      if (trimmed.length === 0) {
        onError('Le nom du tag combiné ne peut pas être vide');
        return;
      }

      const sanitizedName = normalizeTagInput(trimmed);
      if (!sanitizedName) {
        onError('Le nom du tag combiné ne peut pas être vide');
        return;
      }

      const candidates = Array.isArray(tagsToMerge)
        ? tagsToMerge.filter((tag) => tag.team === normalizedTeam && tag?.name)
        : [];

      const removalDisplaySet = new Set(
        candidates
          .map((tag) => normalizeTagInput(tag.name))
          .filter((name) => typeof name === 'string' && name.length > 0)
      );

      if (removalDisplaySet.size < 2) {
        onError('Sélectionnez au moins deux tags de la même équipe pour les combiner.');
        return;
      }

      const removalInternalSet = new Set(
        Array.from(removalDisplaySet).map((name) => toInternalTagName(name, normalizedTeam))
      );

      const trimmedLower = sanitizedName.toLowerCase();

      const conflict = tags.some(
        (tag) =>
          tag.team === normalizedTeam &&
          normalizeTagInput(tag.name).toLowerCase() === trimmedLower &&
          !removalDisplaySet.has(normalizeTagInput(tag.name))
      );

      if (conflict) {
        onError('Un tag avec ce nom existe déjà dans cette équipe.');
        return;
      }

      let inserted = false;
      const updatedTags = [];
      tags.forEach((tag) => {
        if (
          tag.team === normalizedTeam &&
          removalDisplaySet.has(normalizeTagInput(tag.name))
        ) {
          if (!inserted) {
            updatedTags.push({ name: sanitizedName, team: normalizedTeam });
            inserted = true;
          }
          return;
        }
        updatedTags.push(tag);
      });

      if (!inserted) {
        updatedTags.push({ name: sanitizedName, team: normalizedTeam });
      }

      const baseManifest = manifest || {
        photos: [],
        tags: [],
        progress: { lastIndex: 0, pass: 1 },
      };

      const transformTagList = (tagList) => {
        if (!Array.isArray(tagList)) {
          return tagList;
        }

        let changed = false;
        const filtered = [];
        const seen = new Set();

        tagList.forEach((name) => {
          if (removalInternalSet.has(name)) {
            changed = true;
            return;
          }
          if (!seen.has(name)) {
            filtered.push(name);
            seen.add(name);
          }
        });

        const nextInternal = toInternalTagName(sanitizedName, normalizedTeam);

        if (changed && !seen.has(nextInternal)) {
          filtered.push(nextInternal);
          seen.add(nextInternal);
        }

        return changed ? filtered : tagList;
      };

      const transformHistoryEntry = (entry) => {
        if (!entry) return entry;
        let changed = false;
        let nextBefore = entry.before;
        let nextAfter = entry.after;

        if (entry.before && Array.isArray(entry.before.tags)) {
          const updatedBefore = transformTagList(entry.before.tags);
          if (updatedBefore !== entry.before.tags) {
            nextBefore = {
              ...entry.before,
              tags: updatedBefore,
            };
            changed = true;
          }
        }

        if (entry.after && Array.isArray(entry.after.tags)) {
          const updatedAfter = transformTagList(entry.after.tags);
          if (updatedAfter !== entry.after.tags) {
            nextAfter = {
              ...entry.after,
              tags: updatedAfter,
            };
            changed = true;
          }
        }

        if (!changed) {
          return entry;
        }

        return {
          ...entry,
          before: nextBefore,
          after: nextAfter,
        };
      };

      const updatedPhotos = (baseManifest.photos || []).map((photo) => {
        if (!photo) return photo;

        const updatedPhoto = { ...photo };
        let changed = false;

        if (Array.isArray(photo.tags)) {
          const transformed = transformTagList(photo.tags);
          if (transformed !== photo.tags) {
            updatedPhoto.tags = transformed;
            changed = true;
          }
        }

        if (Array.isArray(photo.history) && photo.history.length > 0) {
          let historyChanged = false;
          const transformedHistory = photo.history.map((entry, index) => {
            const updatedEntry = transformHistoryEntry(entry);
            if (updatedEntry !== entry) {
              historyChanged = true;
            }
            return updatedEntry;
          });

          if (historyChanged) {
            updatedPhoto.history = transformedHistory;
            changed = true;
          }
        }

        return changed ? updatedPhoto : photo;
      });

      const nextManifest = {
        ...baseManifest,
        photos: updatedPhotos,
        tags: updatedTags.map((tag) => ({
          name: toInternalTagName(tag.name, tag.team),
          team: tag.team,
        })),
        tagTeams: {
          team1: { name: teamNames.team1 },
          team2: { name: teamNames.team2 },
        },
      };

      setTags(updatedTags);
      setSelectedTags([{ name: sanitizedName, team: normalizedTeam }]);
      setManifest(syncManifestTags(nextManifest));
      setFiles(buildFileList(prefix, nextManifest, { hideCompleted }));

      setTagGallery((prev) => {
        if (!prev?.tag) {
          return prev;
        }
        const normalizedPrev = normalizeTagInput(prev.tag.name);
        if (!removalDisplaySet.has(normalizedPrev) || prev.tag.team !== normalizedTeam) {
          return prev;
        }
        return {
          ...prev,
          tag: { ...prev.tag, name: sanitizedName },
        };
      });

      await persistManifest(nextManifest);
    },
    [manifest, tags, teamNames, prefix, hideCompleted, persistManifest, onError]
  );

  const handleDeleteTag = useCallback(
    async (teamKey, tagName) => {
      const normalizedTeam = teamKey === 'team2' ? 'team2' : 'team1';
      const targetName = normalizeTagInput(tagName);
      if (!targetName) {
        return;
      }

      if (
        !tags.some(
          (tag) =>
            tag.team === normalizedTeam &&
            normalizeTagInput(tag.name).toLowerCase() === targetName.toLowerCase()
        )
      ) {
        return;
      }

      const updatedTags = tags.filter(
        (tag) => !(tag.team === normalizedTeam &&
          normalizeTagInput(tag.name).toLowerCase() === targetName.toLowerCase())
      );

      const baseManifest = manifest || {
        photos: [],
        tags: [],
        progress: { lastIndex: 0, pass: 1 },
      };

      const targetInternal = toInternalTagName(targetName, normalizedTeam);

      const stripTagFromList = (tagList) =>
        Array.isArray(tagList)
          ? tagList.filter((name) => name !== targetInternal)
          : tagList;

      const stripHistoryEntry = (entry) => {
        if (!entry) return entry;
        let changed = false;
        let nextBefore = entry.before;
        let nextAfter = entry.after;

        if (entry.before && Array.isArray(entry.before.tags)) {
          const updatedBefore = stripTagFromList(entry.before.tags);
          if (updatedBefore !== entry.before.tags) {
            nextBefore = { ...entry.before, tags: updatedBefore };
            changed = true;
          }
        }

        if (entry.after && Array.isArray(entry.after.tags)) {
          const updatedAfter = stripTagFromList(entry.after.tags);
          if (updatedAfter !== entry.after.tags) {
            nextAfter = { ...entry.after, tags: updatedAfter };
            changed = true;
          }
        }

        if (!changed) {
          return entry;
        }

        return {
          ...entry,
          before: nextBefore,
          after: nextAfter,
        };
      };

      const updatedPhotos = (baseManifest.photos || []).map((photo) => {
        if (!photo) return photo;

        let changed = false;
        const updatedPhoto = { ...photo };

        if (Array.isArray(photo.tags) && photo.tags.includes(targetName)) {
          updatedPhoto.tags = stripTagFromList(photo.tags);
          changed = true;
        }

        if (Array.isArray(photo.history) && photo.history.length > 0) {
          let historyChanged = false;
          const transformedHistory = photo.history.map((entry) => {
            const updatedEntry = stripHistoryEntry(entry);
            if (updatedEntry !== entry) {
              historyChanged = true;
            }
            return updatedEntry;
          });

          if (historyChanged) {
            updatedPhoto.history = transformedHistory;
            changed = true;
          }
        }

        return changed ? updatedPhoto : photo;
      });

      const nextManifest = {
        ...baseManifest,
        photos: updatedPhotos,
        tags: updatedTags.map((tag) => ({
          name: toInternalTagName(tag.name, tag.team),
          team: tag.team,
        })),
        tagTeams: {
          team1: { name: teamNames.team1 },
          team2: { name: teamNames.team2 },
        },
      };

      setTags(updatedTags);
      setSelectedTags((prev) =>
        Array.isArray(prev)
          ? prev.filter((tag) =>
              !(tag.team === normalizedTeam &&
                normalizeTagInput(tag.name).toLowerCase() === targetName.toLowerCase())
            )
          : prev
      );

      setTagGallery((prev) => {
        if (!prev.tag) {
          return prev;
        }
        if (
          prev.tag.team === normalizedTeam &&
          normalizeTagInput(prev.tag.name).toLowerCase() === targetName.toLowerCase()
        ) {
          return { tag: null, items: [], loading: false, error: null };
        }
        return prev;
      });

      setManifest(syncManifestTags(nextManifest));
      setFiles(buildFileList(prefix, nextManifest, { hideCompleted }));

      await persistManifest(nextManifest);
    },
    [manifest, tags, teamNames, prefix, hideCompleted, persistManifest]
  );

  useEffect(() => {
    setFiles((prevFiles) => {
      if (!manifest) return prevFiles;
      return buildFileList(prefix, manifest, { hideCompleted });
    });
  }, [hideCompleted, manifest, prefix]);

  useEffect(() => {
    if (files.length === 0) {
      setCurrentIndex(0);
      return;
    }

    setCurrentIndex((prev) => {
      if (prev >= files.length) {
        return Math.max(0, files.length - 1);
      }
      return prev;
    });
  }, [files.length]);

  const handleNumberSequence = useCallback(
    (payload) => {
      const resetSequence = () => {
        numberSequenceRef.current = {
          active: false,
          digits: [],
          startedAt: 0,
          team: 'team1',
          append: false,
          source: null,
        };
      };

      if (!payload) {
        return;
      }

      const now = Date.now();

      if (payload.type === 'startCapsLock') {
        numberSequenceRef.current = {
          active: true,
          digits: [],
          startedAt: now,
          team: payload.shift ? 'team2' : 'team1',
          append: payload.ctrl || false,
          source: 'capslock',
        };
        return;
      }

      if (typeof payload.digit !== 'number') {
        return;
      }

      const { digit, shift, ctrl } = payload;

      const elapsed = now - numberSequenceRef.current.startedAt;
      if (!numberSequenceRef.current.active || elapsed > 1500) {
        resetSequence();
      }

      const sequence = numberSequenceRef.current;

      if (!sequence.active) {
        if (digit === 0) {
          return;
        }

        if (shift) {
          handleTagShortcut('team2', digit, ctrl);
          return;
        }

        handleTagShortcut('team1', digit, ctrl);
        return;
      }

      if (sequence.digits.length === 0 && digit === 0) {
        return;
      }

      const nextTeam = shift ? 'team2' : sequence.team;
      const nextAppend = sequence.append || ctrl || false;
      const nextDigits = [...sequence.digits, digit];

      numberSequenceRef.current = {
        active: true,
        digits: nextDigits,
        startedAt: now,
        team: nextTeam,
        append: nextAppend,
        source: sequence.source,
      };

      if (nextDigits.length >= 2) {
        const index = parseInt(nextDigits.slice(-2).join(''), 10);
        const targetTeam = numberSequenceRef.current.team;
        const appendMode = numberSequenceRef.current.append;
        resetSequence();

        if (Number.isFinite(index) && index > 0) {
          handleTagShortcut(targetTeam, index, appendMode);
        }
      }
    },
    [handleTagShortcut]
  );

  useEffect(() => {
    if (isFullscreen) {
      const previous = document.body.style.overflow;
      document.body.setAttribute('data-prev-overflow', previous || '');
      document.body.style.overflow = 'hidden';
      return () => {
        const stored = document.body.getAttribute('data-prev-overflow');
        document.body.style.overflow = stored || '';
        document.body.removeAttribute('data-prev-overflow');
      };
    }

    const stored = document.body.getAttribute('data-prev-overflow');
    if (stored !== null) {
      document.body.style.overflow = stored;
      document.body.removeAttribute('data-prev-overflow');
    } else {
      document.body.style.overflow = '';
    }
    return undefined;
  }, [isFullscreen]);

  const handleTagsChange = useCallback((updatedSelection) => {
    const normalized = Array.isArray(updatedSelection)
      ? updatedSelection
          .map((tag) => tags.find((candidate) => isSameTag(candidate, tag)))
          .filter(Boolean)
      : [];

    setSelectedTags(normalized);
  }, [tags]);

  const filesCount = files.length;

  const handleNavigate = (direction) => {
    if (files.length === 0 || actionLockRef.current) return;

    let newIndex = currentIndex;

    if (direction === 'next' && currentIndex < files.length - 1) {
      newIndex = currentIndex + 1;
    } else if (direction === 'prev' && currentIndex > 0) {
      newIndex = currentIndex - 1;
    } else if (direction === 'first') {
      newIndex = 0;
    } else if (direction === 'last') {
      newIndex = files.length - 1;
    }

    if (newIndex !== currentIndex) {
      setCurrentIndex(newIndex);
    }
  };

  const handleJumpToIndex = useCallback(
    (targetIndex) => {
      if (actionLockRef.current) return;
      if (filesCount === 0) return;

      const numeric = Number(targetIndex);
      if (!Number.isFinite(numeric)) {
        return;
      }

      const clamped = Math.min(Math.max(0, Math.round(numeric)), filesCount - 1);
      setCurrentIndex(clamped);
    },
    [filesCount]
  );

  const handleTagInspect = async (tag) => {
    if (!manifest) return;

    const descriptor =
      tag && typeof tag === 'object'
        ? {
            name: normalizeTagInput(tag.name),
            team: tag.team === 'team2' ? 'team2' : 'team1',
          }
        : {
            name: normalizeTagInput(tag),
            team: 'team1',
          };

    if (!descriptor.name) {
      return;
    }

    const internalName = toInternalTagName(descriptor.name, descriptor.team);

    const taggedEntries = manifest.photos.filter((photoEntry) =>
      Array.isArray(photoEntry.tags) &&
      photoEntry.tags.includes(internalName) &&
      photoEntry.status !== 'deleted' &&
      photoEntry.display !== false
    );

    const galleryTag = { name: descriptor.name, team: descriptor.team };
    setTagGallery({ tag: galleryTag, items: [], loading: true, error: null });

    if (taggedEntries.length === 0) {
      setTagGallery({ tag: galleryTag, items: [], loading: false, error: null });
      return;
    }

    try {
      const keys = taggedEntries.map((entry) => entry.key || `${prefix}/${entry.filename}`);
      const urlMap = await ensureSignedUrls(keys);

      const items = taggedEntries.map((entry) => {
        const key = entry.key || `${prefix}/${entry.filename}`;
        const matchingFile = files.find((file) => file.key === key);
        const displayName = entry.filename || matchingFile?.filename || key.split('/').pop();

        return {
          key,
          status: entry.status,
          url: urlMap[key],
          name: displayName,
          selectionState: entry.selectionState,
        };
      });

      setTagGallery({ tag: galleryTag, items, loading: false, error: null });
    } catch (error) {
      console.error('Failed to open tag gallery:', error);
      setTagGallery({
        tag: galleryTag,
        items: [],
        loading: false,
        error: 'Unable to load photos for this tag right now.',
      });
    }
  };

  const closeTagGallery = () => {
    setTagGallery({ tag: null, items: [], loading: false, error: null });
  };

  const currentFile = files[currentIndex];
  const currentFileEntryRaw = currentFile ? findPhotoEntry(manifest, currentFile.key) : null;
  const currentFileEntry = currentFileEntryRaw
    ? {
        ...currentFileEntryRaw,
        tags: Array.isArray(currentFileEntryRaw.tags)
          ? currentFileEntryRaw.tags.map((tag) => {
              const parsed = fromInternalTagName(tag);
              return formatDisplayTagName(parsed.name, parsed.team);
            })
          : currentFileEntryRaw.tags,
      }
    : null;
  const galleryDisplayName = tagGallery.tag
    ? formatDisplayTagName(tagGallery.tag.name, tagGallery.tag.team)
    : null;
  const currentImageUrl = currentFile ? signedUrls[currentFile.key] : null;
  const currentThumbnailUrl = resolveThumbnailUrl(currentFile?.thumbnailKey);

  useEffect(() => {
    if (files.length === 0) return;

    const start = Math.max(0, currentIndex - 2);
    const end = Math.min(files.length - 1, currentIndex + PREVIEW_STRIP_WINDOW);
    const keysToEnsure = files.slice(start, end + 1).map(file => file.key);

    if (keysToEnsure.length > 0) {
      ensureSignedUrls(keysToEnsure);
    }
    const thumbsToEnsure = files
      .slice(start, end + 1)
      .map((file) => file.thumbnailKey)
      .filter(Boolean);
    if (thumbsToEnsure.length > 0) {
      ensureThumbnailUrls(thumbsToEnsure);
    }
  }, [currentIndex, files, ensureSignedUrls, ensureThumbnailUrls]);

  useEffect(() => {
    if (currentFile?.key) {
      ensureSignedUrls([currentFile.key]);
    }
    if (currentFile?.thumbnailKey) {
      ensureThumbnailUrls([currentFile.thumbnailKey]);
    }
  }, [currentFile, ensureSignedUrls, ensureThumbnailUrls]);

  if (loading && !manifest) {
    return (
      <div className="photo-sorter loading">
        <div className="loading-content">
          <div className="loading-spinner"></div>
          <p>Loading photos...</p>
        </div>
      </div>
    );
  }

  if (files.length === 0) {
    return (
      <div className="photo-sorter empty">
        <div className="empty-content">
          <h2>No Photos Found</h2>
          <p>This folder doesn't contain any photos to sort.</p>
          <button onClick={onBack} className="back-button">
            Back to Folders
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="photo-sorter">
      <SwipeHandler
        onAction={handleAction}
        onNavigate={handleNavigate}
        onCreateTag={handleQuickTagCreate}
        onTagShortcut={handleTagShortcut}
        onNumberSequence={handleNumberSequence}
        onToggleFullscreen={handleToggleFullscreen}
        onUndo={handleUndo}
        isFullscreen={isFullscreen}
      >
        <TopBar
          prefix={prefix}
          onBack={onBack}
          tags={tags}
          teamNames={teamNames}
          onTeamRename={handleTeamRename}
          selectedTags={selectedTags}
        onTagsChange={handleTagsChange}
        onTagInspect={handleTagInspect}
        onReorderTags={handleTagReorder}
        onTagRename={handleTagRename}
        onCombineTags={handleCombineTags}
      />

        <div className="sorter-main" ref={viewerAnchorRef}>
          <ImageViewer
            imageUrl={currentImageUrl}
            thumbnailUrl={currentThumbnailUrl}
            file={currentFile}
            fileEntry={currentFileEntry}
            currentIndex={currentIndex}
            totalFiles={files.length}
          onNavigate={handleNavigate}
          onJumpToIndex={handleJumpToIndex}
          loading={loading}
          animation={viewerAnimation}
            onAnimationEnd={handleViewerAnimationEnd}
            isFullscreen={false}
          />
        </div>


        {tagGallery.tag && (
          <TagGalleryModal
            tag={galleryDisplayName}
            items={tagGallery.items}
            loading={tagGallery.loading}
            error={tagGallery.error}
            onClose={closeTagGallery}
          />
        )}
      </SwipeHandler>

      {isFullscreen && (
        <div
          className="viewer-fullscreen-overlay"
          onClick={() => handleToggleFullscreen(false)}
        >
          <div
            className="viewer-fullscreen-content"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="viewer-fullscreen-close"
              onClick={() => handleToggleFullscreen(false)}
              aria-label="Quitter le plein écran"
            >
              ×
            </button>
            <ImageViewer
              imageUrl={currentImageUrl}
              thumbnailUrl={currentThumbnailUrl}
              file={currentFile}
              fileEntry={currentFileEntry}
              currentIndex={currentIndex}
              totalFiles={files.length}
              onNavigate={handleNavigate}
              onJumpToIndex={handleJumpToIndex}
              loading={loading}
              animation={viewerAnimation}
              onAnimationEnd={handleViewerAnimationEnd}
              isFullscreen
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default PhotoSorter;
