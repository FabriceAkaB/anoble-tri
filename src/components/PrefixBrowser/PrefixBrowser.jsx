import React, { useState, useEffect } from 'react';
import { Folder, ArrowRight, Search, RefreshCw } from 'lucide-react';
import './PrefixBrowser.css';

const PrefixBrowser = ({ onPrefixSelect, onLoading, onError }) => {
  const [matches, setMatches] = useState([]);
  const [filteredMatches, setFilteredMatches] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadPrefixes();
  }, []);

  useEffect(() => {
    const filtered = matches.filter((match) =>
      (match.displayName || match.id)
        .toLowerCase()
        .includes(searchTerm.toLowerCase())
    );
    setFilteredMatches(filtered);
  }, [matches, searchTerm]);

  const loadPrefixes = async () => {
    try {
      setLoading(true);
      onLoading(true);

      const response = await fetch('/api/matches');
      if (!response.ok) {
        throw new Error(`Failed to load folders: ${response.statusText}`);
      }

      const data = await response.json();
      setMatches(data.matches || []);
    } catch (error) {
      console.error('Error loading prefixes:', error);
      onError(error.message);
    } finally {
      setLoading(false);
      onLoading(false);
    }
  };

  const handlePrefixClick = (match) => {
    onPrefixSelect(match);
  };

  const handleRefresh = () => {
    loadPrefixes();
  };

  return (
    <div className="prefix-browser">
      <header className="prefix-header">
        <div className="header-content">
          <h1>Anoble Photo Sorter</h1>
          <p>Select a folder to start sorting photos</p>
        </div>
        
        <div className="header-actions">
          <div className="search-container">
            <Search className="search-icon" size={18} />
            <input
              type="text"
              placeholder="Search folders..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="search-input"
            />
          </div>
          
          <button
            onClick={handleRefresh}
            className="refresh-button"
            disabled={loading}
          >
            <RefreshCw className={`refresh-icon ${loading ? 'spinning' : ''}`} size={18} />
          </button>
        </div>
      </header>

      <div className="prefix-content">
        {loading ? (
          <div className="loading-state">
            <div className="loading-spinner"></div>
            <p>Loading folders...</p>
          </div>
        ) : filteredMatches.length === 0 ? (
          <div className="empty-state">
            <Folder size={48} />
            <h3>No folders found</h3>
            <p>
              {searchTerm 
                ? `No folders match "${searchTerm}"`
                : 'No folders available in this bucket'
              }
            </p>
          </div>
        ) : (
          <div className="prefix-grid">
            {filteredMatches.map((match) => (
              <div
                key={match.id}
                className="prefix-card"
                onClick={() => handlePrefixClick(match)}
              >
                <div className="prefix-icon">
                  <Folder size={32} />
                </div>
                <div className="prefix-info">
                  <h3 className="prefix-name">{match.displayName || match.id}</h3>
                  <p className="prefix-path">{match.id}</p>
                </div>
                <ArrowRight className="prefix-arrow" size={18} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default PrefixBrowser;
