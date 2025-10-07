import React, { useState } from 'react';
import PrefixBrowser from './components/PrefixBrowser/PrefixBrowser';
import PhotoSorter from './components/PhotoSorter/PhotoSorter';
import MatchDetail from './components/MatchDetail/MatchDetail';
import LoadingSpinner from './components/LoadingSpinner/LoadingSpinner';
import './App.css';

function App() {
  const [currentMatch, setCurrentMatch] = useState(null);
  const [view, setView] = useState('list');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const handlePrefixSelect = (match) => {
    setCurrentMatch(match);
    setView('detail');
  };

  const handleBackToFolders = () => {
    setCurrentMatch(null);
    setView('list');
  };

  const handleStartSort = (matchId) => {
    setCurrentMatch((prev) => prev?.id === matchId ? prev : { id: matchId });
    setView('sort');
  };

  const handleExitSorting = () => {
    setView('detail');
  };

  if (error) {
    return (
      <div className="app-error">
        <div className="error-content">
          <h2>Error</h2>
          <p>{error}</p>
          <button 
            onClick={() => setError(null)}
            className="retry-button"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      {loading && <LoadingSpinner />}

      {view === 'list' && (
        <PrefixBrowser
          onPrefixSelect={handlePrefixSelect}
          onLoading={setLoading}
          onError={setError}
        />
      )}

      {view === 'detail' && currentMatch && (
        <MatchDetail
          match={currentMatch}
          onBack={handleBackToFolders}
          onStartSort={handleStartSort}
        />
      )}

      {(view === 'sort' || view === 'focus') && currentMatch && (
        <PhotoSorter
          prefix={currentMatch.id}
          mode={view === 'focus' ? 'focus' : 'standard'}
          onBack={handleExitSorting}
          onLoading={setLoading}
          onError={setError}
        />
      )}
    </div>
  );
}

export default App;
