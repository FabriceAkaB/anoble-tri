import React, { useMemo, useRef, useState, useCallback } from 'react';
import { ArrowLeft, Tag, Edit3, Hash, Trash2 } from 'lucide-react';
import { isSameTag, formatDisplayTagName } from '../../utils/tagUtils';
import './TopBar.css';

const TopBar = ({ 
  prefix, 
  onBack, 
  tags, 
  teamNames,
  onTeamRename,
  selectedTags, 
  onTagsChange, 
  onTagInspect,
  onReorderTags,
  onTagRename,
  onCombineTags,
  onDeleteTag,
}) => {
  const names = {
    team1: teamNames?.team1 || 'Équipe 1',
    team2: teamNames?.team2 || 'Équipe 2',
  };

  const teamTags = useMemo(() => {
    const team1 = [];
    const team2 = [];
    tags.forEach((tag) => {
      if (!tag?.name) return;
      if (tag.team === 'team2') {
        team2.push(tag);
      } else {
        team1.push(tag);
      }
    });
    return { team1, team2 };
  }, [tags]);

  const getFilteredTags = (teamKey) => {
    return teamKey === 'team2' ? teamTags.team2 : teamTags.team1;
  };

  const dragStateRef = useRef(null);
  const [draggingKey, setDraggingKey] = useState(null);
  const [dragOverKey, setDragOverKey] = useState(null);
  const [isTrashActive, setIsTrashActive] = useState(false);

  const getTagKey = (tag, teamKey) => `${teamKey || tag.team}-${tag.name}`;

  const resetDragState = useCallback(() => {
    dragStateRef.current = null;
    setDraggingKey(null);
    setDragOverKey(null);
    setIsTrashActive(false);
  }, []);

  const commitReorder = useCallback(
    (targetTeam, targetIndex) => {
      if (typeof onReorderTags !== 'function') {
        resetDragState();
        return;
      }

      const dragState = dragStateRef.current;
      if (!dragState) {
        resetDragState();
        return;
      }

      const { sourceTeam, sourceIndex } = dragState;

      if (
        sourceTeam === targetTeam &&
        (sourceIndex === targetIndex || sourceIndex === targetIndex - 1)
      ) {
        resetDragState();
        return;
      }

      let nextTeam1 = [...teamTags.team1];
      let nextTeam2 = [...teamTags.team2];

      const sourceList = sourceTeam === 'team1' ? nextTeam1 : nextTeam2;
      const targetList = targetTeam === 'team1' ? nextTeam1 : nextTeam2;

      if (sourceIndex < 0 || sourceIndex >= sourceList.length) {
        resetDragState();
        return;
      }

      const [removed] = sourceList.splice(sourceIndex, 1);
      if (!removed) {
        resetDragState();
        return;
      }

      let insertIndex = Math.max(0, Math.min(targetIndex, targetList.length));
      if (sourceTeam === targetTeam && sourceIndex < targetIndex) {
        insertIndex = Math.max(0, insertIndex - 1);
      }

      const tagToInsert = sourceTeam === targetTeam ? removed : { ...removed, team: targetTeam };
      targetList.splice(insertIndex, 0, tagToInsert);

      if (sourceTeam === 'team1') {
        nextTeam1 = sourceList;
      } else {
        nextTeam2 = sourceList;
      }

      if (targetTeam === 'team1') {
        nextTeam1 = targetList;
      } else {
        nextTeam2 = targetList;
      }

      onReorderTags([
        ...nextTeam1.map((tag) => ({ ...tag, team: 'team1' })),
        ...nextTeam2.map((tag) => ({ ...tag, team: 'team2' })),
      ]);

      resetDragState();
    },
    [onReorderTags, resetDragState, teamTags]
  );

  const handleDragStart = useCallback(
    (event, teamKey, tag, index) => {
      if (!onReorderTags) return;
      const key = getTagKey(tag, teamKey);
      dragStateRef.current = {
        sourceTeam: teamKey,
        sourceIndex: index,
        key,
        tagName: tag.name,
      };
      setDraggingKey(key);
      setDragOverKey(null);
      event.dataTransfer.effectAllowed = 'move';
      try {
        event.dataTransfer.setData('text/plain', tag.name);
      } catch (err) {
        // Ignore data transfer issues in older browsers
      }
    },
    [onReorderTags]
  );

  const handleDragEnd = useCallback(() => {
    resetDragState();
  }, [resetDragState]);

  const handleDragOver = useCallback((event, key) => {
    if (!dragStateRef.current) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (key) {
      setDragOverKey(key);
    }
  }, []);

  const handleTagContextMenu = useCallback(
    (event, teamKey, tag) => {
      event.preventDefault();

      const inSelection = selectedTags.some((candidate) => isSameTag(candidate, { name: tag.name, team: teamKey }));
      const selectedInTeam = selectedTags.filter((candidate) => candidate.team === teamKey);

      if (
        typeof onCombineTags === 'function' &&
        selectedInTeam.length >= 2 &&
        inSelection
      ) {
        const confirmMerge = window.confirm(
          `Combiner ${selectedInTeam.length} tags de ${teamKey === 'team2' ? names.team2 : names.team1} ?`
        );
        if (!confirmMerge) {
          return;
        }

        const defaultName = formatDisplayTagName(
          selectedInTeam[0]?.name || tag.name,
          teamKey
        );
        const nameInput = window.prompt('Nom du tag combiné ?', defaultName);
        if (!nameInput) {
          return;
        }

        const trimmed = nameInput.trim();
        if (trimmed.length === 0) {
          return;
        }

        onCombineTags(teamKey, selectedInTeam, trimmed);
        return;
      }

      if (!onTagRename) return;
      const result = window.prompt(
        'Nouveau nom du tag ?',
        formatDisplayTagName(tag.name, teamKey)
      );
      if (!result) return;
      const trimmed = result.trim();
      if (trimmed.length === 0 || trimmed === tag.name) {
        return;
      }
      onTagRename({ ...tag, team: teamKey }, trimmed);
    },
    [onTagRename, onCombineTags, selectedTags, names]
  );

  const handleTrashDragOver = useCallback((event) => {
    if (!dragStateRef.current) return;
    event.preventDefault();
    setIsTrashActive(true);
  }, []);

  const handleTrashDragLeave = useCallback((event) => {
    if (event.relatedTarget && event.currentTarget.contains(event.relatedTarget)) {
      return;
    }
    setIsTrashActive(false);
  }, []);

  const handleDropOnTrash = useCallback(
    (event) => {
      if (!dragStateRef.current || typeof onDeleteTag !== 'function') {
        setIsTrashActive(false);
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      const { sourceTeam, tagName } = dragStateRef.current;
      const targetTag = tags.find(
        (candidate) => candidate.team === sourceTeam && candidate.name === tagName
      );

      setIsTrashActive(false);

      if (!targetTag) {
        resetDragState();
        return;
      }

      const teamLabel = sourceTeam === 'team2' ? names.team2 : names.team1;
      const confirmed = window.confirm(
        `Supprimer le tag "${targetTag.name}" de ${teamLabel} et retirer toutes ses assignations ?`
      );

      if (confirmed) {
        onDeleteTag(sourceTeam, targetTag.name);
      }

      resetDragState();
    },
    [names, onDeleteTag, resetDragState, tags]
  );

  const handleDropOnTag = useCallback(
    (event, teamKey, index) => {
      event.preventDefault();
      event.stopPropagation();
      handleDragOver(event);
      commitReorder(teamKey, index);
    },
    [commitReorder, handleDragOver]
  );

  const handleDropOnListEnd = useCallback(
    (event, teamKey) => {
      event.preventDefault();
      event.stopPropagation();
      handleDragOver(event);
      const listLength = getFilteredTags(teamKey).length;
      commitReorder(teamKey, listLength);
    },
    [commitReorder, getFilteredTags, handleDragOver]
  );

  const handleTagToggle = (tag) => {
    const isSelected = selectedTags.some((t) => isSameTag(t, tag));

    if (isSelected) {
      onTagsChange(selectedTags.filter((t) => !isSameTag(t, tag)));
    } else {
      onTagsChange([...selectedTags, tag]);
    }
  };

  const handleTeamNameEdit = (teamKey) => {
    if (!onTeamRename) return;
    const currentName = teamKey === 'team2' ? names.team2 : names.team1;
    const result = window.prompt('Nouveau nom de l’équipe ?', currentName);
    if (!result) return;
    onTeamRename(teamKey, result);
  };

  const renderTeamBlock = (teamKey) => {
    const tagsInTeam = getFilteredTags(teamKey);
    const teamLabel = teamKey === 'team2' ? names.team2 : names.team1;
    const shortcutHint = teamKey === 'team2' ? 'Shift + numéro' : 'Numéro';

    return (
      <div className="team-block" data-swipe-ignore="true">
        <div className="team-header">
          <div className="team-title" onDoubleClick={() => handleTeamNameEdit(teamKey)}>
            <span>{teamLabel}</span>
            <button
              type="button"
              className="team-rename-btn"
              onClick={() => handleTeamNameEdit(teamKey)}
              title="Renommer l’équipe"
            >
              <Edit3 size={14} />
            </button>
          </div>
          <div className="team-shortcut-hint">
            <Hash size={12} /> {shortcutHint}
          </div>
        </div>

        <div className="tags-list">
          {tagsInTeam.map((tag, index) => (
            <button
              key={`${tag.team}-${tag.name}`}
              className={`tag-chip ${
                selectedTags.some((t) => isSameTag(t, tag))
                  ? 'selected'
                  : ''
              } ${draggingKey === getTagKey(tag, teamKey) ? 'is-dragging' : ''} ${
                dragOverKey === getTagKey(tag, teamKey) ? 'is-drag-over' : ''
              }`}
              onClick={() => handleTagToggle(tag)}
              onDoubleClick={() => onTagInspect && onTagInspect(tag)}
              onContextMenu={(event) => handleTagContextMenu(event, teamKey, tag)}
              title={`#${index + 1} • Click = sélectionner • Double-click = galerie • Clic droit = renommer`}
              draggable={Boolean(onReorderTags)}
              data-swipe-ignore="true"
              onDragStart={(event) => handleDragStart(event, teamKey, tag, index)}
              onDragEnd={handleDragEnd}
              onDragOver={(event) => handleDragOver(event, getTagKey(tag, teamKey))}
              onDrop={(event) => handleDropOnTag(event, teamKey, index)}
            >
              <span className="tag-index">{index + 1}</span>
              <Tag size={14} />
              {formatDisplayTagName(tag.name, teamKey)}
            </button>
          ))}
          {tagsInTeam.length === 0 && (
            <div
              className={`tags-drop-placeholder ${
                dragOverKey === `${teamKey}-placeholder` ? 'is-active' : ''
              }`}
              onDragOver={(event) => handleDragOver(event, `${teamKey}-placeholder`)}
              onDrop={(event) => handleDropOnListEnd(event, teamKey)}
              data-swipe-ignore="true"
            >
              {draggingKey ? 'Déposer le tag ici' : 'Aucun tag'}
            </div>
          )}
          {tagsInTeam.length > 0 && draggingKey && (
            <div
              className={`tags-drop-zone ${
                dragOverKey === `${teamKey}-end` ? 'is-active' : ''
              }`}
              onDragOver={(event) => handleDragOver(event, `${teamKey}-end`)}
              onDrop={(event) => handleDropOnListEnd(event, teamKey)}
              data-swipe-ignore="true"
            >
              Glisser ici pour placer en dernier
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="top-bar">
      <div className="top-bar-left">
        <button onClick={onBack} className="back-btn" title="Back to folders">
          <ArrowLeft size={18} />
        </button>
        
        <div className="prefix-info">
          <h2>{prefix?.replace(/[-_]/g, ' ') || 'Photos'}</h2>
          <span className="prefix-path">{prefix}</span>
        </div>
      </div>

      <div className="top-bar-center">
        <div className={`teams-container ${draggingKey ? 'is-dragging' : ''}`}>
          {renderTeamBlock('team1')}
          {renderTeamBlock('team2')}
        </div>
      </div>

      <div className="top-bar-right" data-swipe-ignore="true">
        <div
          className={`trash-drop-zone ${draggingKey ? 'is-ready' : ''} ${
            isTrashActive ? 'is-active' : ''
          }`}
          onDragOver={handleTrashDragOver}
          onDragLeave={handleTrashDragLeave}
          onDrop={handleDropOnTrash}
          aria-hidden={!draggingKey}
        >
          <Trash2 size={18} />
        </div>
      </div>
    </div>
  );
};

export default TopBar;
