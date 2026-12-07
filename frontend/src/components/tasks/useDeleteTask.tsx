import React, { useState } from 'react';
import { taskService } from '../../services/api';
import { Task } from '../../types';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { getErrorMessage } from '../../utils/errors';

/**
 * Delete from a TaskRow: a one-off task asks with a browser confirm, a repeating one
 * opens "Delete this repeating task?" and removes the whole series.
 * Render `dialog` once in the page; pass `requestDelete` as TaskRow's onDelete.
 */
export function useDeleteTask(onDeleted: () => void, onError: (message: string) => void) {
  const [series, setSeries] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState(false);

  const remove = async (task: Task) => {
    try {
      await taskService.delete(task.id);
      onDeleted();
    } catch (err: unknown) {
      onError(getErrorMessage(err, 'Failed to delete task.'));
    }
  };

  const requestDelete = (task: Task) => {
    if (task.recurrence !== 'none') {
      setSeries(task);
      return;
    }
    if (window.confirm(`Delete "${task.title}"?`)) remove(task);
  };

  const confirmSeries = async () => {
    if (!series) return;
    setDeleting(true);
    await remove(series);
    setDeleting(false);
    setSeries(null);
  };

  const dialog = (
    <Modal isOpen={series !== null} onClose={() => setSeries(null)} title="Delete this repeating task?">
      <p className="text-day-md text-day-ink">All its days and their history will be removed.</p>
      <div className="flex justify-end gap-2 mt-6 pt-4 border-t border-day-line">
        <Button variant="secondary" onClick={() => setSeries(null)}>
          Cancel
        </Button>
        <Button variant="danger" onClick={confirmSeries} isLoading={deleting}>
          Delete task
        </Button>
      </div>
    </Modal>
  );

  return { requestDelete, dialog };
}
