import React, { useEffect, useState } from 'react';
import { Cloud, Smartphone } from 'lucide-react';
import type { BndSyncConflict } from '../state/cloudSync';

interface SyncConflictModalProps {
  conflict: BndSyncConflict | null;
  onResolve: (choice: 'keep_cloud' | 'use_local') => Promise<void>;
}

export const SyncConflictModal: React.FC<SyncConflictModalProps> = ({
  conflict,
  onResolve,
}) => {
  const [resolving, setResolving] = useState<'keep_cloud' | 'use_local' | null>(null);

  useEffect(() => {
    setResolving(null);
  }, [conflict]);

  if (!conflict) return null;

  const handleChoice = async (choice: 'keep_cloud' | 'use_local') => {
    setResolving(choice);
    try {
      await onResolve(choice);
    } finally {
      setResolving(null);
    }
  };

  return (
    <div className="bnd-modal-backdrop">
      <div
        className="bnd-modal bnd-conflict-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bnd-conflict-title"
      >
        <h2 id="bnd-conflict-title">Choose Which B’n’D Save to Keep</h2>
        <p className="bnd-modal-copy">
          Both this device and your cloud account have different B’n’D progress. Pick which save
          you want to keep so no progress is overwritten by mistake.
        </p>

        <div className="bnd-conflict-grid">
          <div className="bnd-conflict-card">
            <div className="bnd-conflict-card__head">
              <Smartphone size={16} />
              <strong>This Device (Local)</strong>
            </div>
            <ul className="bnd-conflict-stats bnd-tabular">
              <li>Rank: {conflict.localSummary.rank}</li>
              <li>Points: {conflict.localSummary.points} Pt</li>
              <li>Cards: {conflict.localSummary.cardsCollected}/105</li>
              <li>Wins: {conflict.localSummary.totalWins}</li>
            </ul>
            <small className="bnd-conflict-time">
              Updated:{' '}
              {conflict.localUpdatedAt
                ? new Date(conflict.localUpdatedAt).toLocaleString()
                : 'On this device'}
            </small>
            <button
              type="button"
              className="bnd-btn bnd-btn--ghost bnd-btn--full"
              disabled={resolving !== null}
              onClick={() => void handleChoice('use_local')}
            >
              {resolving === 'use_local' ? 'Uploading…' : 'Use Local & Overwrite Cloud'}
            </button>
          </div>

          <div className="bnd-conflict-card is-cloud">
            <div className="bnd-conflict-card__head">
              <Cloud size={16} />
              <strong>Cloud Save (Rev {conflict.serverSave.revision})</strong>
            </div>
            <ul className="bnd-conflict-stats bnd-tabular">
              <li>Rank: {conflict.serverSave.summary.rank}</li>
              <li>Points: {conflict.serverSave.summary.points} Pt</li>
              <li>Cards: {conflict.serverSave.summary.cardsCollected}/105</li>
              <li>Wins: {conflict.serverSave.summary.totalWins}</li>
            </ul>
            <small className="bnd-conflict-time">
              Updated: {new Date(conflict.serverSave.updatedAt).toLocaleString()}
            </small>
            <button
              type="button"
              className="bnd-btn bnd-btn--gold bnd-btn--full"
              disabled={resolving !== null}
              onClick={() => void handleChoice('keep_cloud')}
            >
              {resolving === 'keep_cloud' ? 'Loading…' : 'Keep Cloud Save'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
