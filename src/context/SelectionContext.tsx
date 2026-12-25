import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useUiModalState } from './UiModalContext';

export interface SelectionStateValue {
  selectedTaskIds: Set<string>;
  selectionMode: boolean;
}

export interface SelectionActionsValue {
  setSelectionMode: (value: boolean | ((prev: boolean) => boolean)) => void;
  toggleSelectTask: (taskId: string, shiftKey?: boolean, orderedVisibleIds?: string[]) => void;
  clearSelection: () => void;
  pruneSelection: (ids: Set<string>) => void;
  getSelectedTaskIds: () => Set<string>;
}

const SelectionStateContext = createContext<SelectionStateValue | null>(null);
const SelectionActionsContext = createContext<SelectionActionsValue | null>(null);

export const SelectionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { nav } = useUiModalState();
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(() => new Set());
  const [selectionMode, setSelectionModeState] = useState(false);

  const selectedTaskIdsRef = useRef<Set<string>>(selectedTaskIds);
  selectedTaskIdsRef.current = selectedTaskIds;
  const lastSelectedIdRef = useRef<string | null>(null);

  const setSelectionMode = useCallback((value: boolean | ((prev: boolean) => boolean)) => {
    setSelectionModeState((prev) => {
      const next = typeof value === 'function' ? value(prev) : value;
      if (!next) {
        selectedTaskIdsRef.current = new Set();
        setSelectedTaskIds(new Set());
        lastSelectedIdRef.current = null;
      }
      return next;
    });
  }, []);

  const toggleSelectTask = useCallback(
    (taskId: string, shiftKey = false, orderedVisibleIds?: string[]) => {
      setSelectedTaskIds((prev) => {
        const next = new Set(prev);
        if (
          shiftKey &&
          lastSelectedIdRef.current &&
          orderedVisibleIds &&
          orderedVisibleIds.length > 0
        ) {
          const fromIdx = orderedVisibleIds.indexOf(lastSelectedIdRef.current);
          const toIdx = orderedVisibleIds.indexOf(taskId);
          if (fromIdx >= 0 && toIdx >= 0) {
            const [start, end] = fromIdx < toIdx ? [fromIdx, toIdx] : [toIdx, fromIdx];
            for (let i = start; i <= end; i++) {
              next.add(orderedVisibleIds[i]);
            }
            lastSelectedIdRef.current = taskId;
            selectedTaskIdsRef.current = next;
            return next;
          }
        }
        if (next.has(taskId)) next.delete(taskId);
        else next.add(taskId);
        lastSelectedIdRef.current = taskId;
        selectedTaskIdsRef.current = next;
        return next;
      });
    },
    []
  );

  const clearSelection = useCallback(() => {
    const empty = new Set<string>();
    selectedTaskIdsRef.current = empty;
    setSelectedTaskIds(empty);
    setSelectionModeState(false);
    lastSelectedIdRef.current = null;
  }, []);

  const pruneSelection = useCallback((ids: Set<string>) => {
    setSelectedTaskIds((prev) => {
      let changed = false;
      const next = new Set(prev);
      ids.forEach((id) => {
        if (next.delete(id)) changed = true;
      });
      if (!changed) return prev;
      selectedTaskIdsRef.current = next;
      return next;
    });
  }, []);

  const getSelectedTaskIds = useCallback(() => selectedTaskIdsRef.current, []);

  // Limpiar selección si cambia la vista principal
  useEffect(() => {
    clearSelection();
  }, [nav, clearSelection]);

  const actionsValue = useMemo<SelectionActionsValue>(
    () => ({
      setSelectionMode,
      toggleSelectTask,
      clearSelection,
      pruneSelection,
      getSelectedTaskIds,
    }),
    [setSelectionMode, toggleSelectTask, clearSelection, pruneSelection, getSelectedTaskIds]
  );

  const stateValue = useMemo<SelectionStateValue>(
    () => ({ selectedTaskIds, selectionMode }),
    [selectedTaskIds, selectionMode]
  );

  return (
    <SelectionActionsContext.Provider value={actionsValue}>
      <SelectionStateContext.Provider value={stateValue}>{children}</SelectionStateContext.Provider>
    </SelectionActionsContext.Provider>
  );
};

export function useSelectionState(): SelectionStateValue {
  const ctx = useContext(SelectionStateContext);
  if (!ctx) throw new Error('useSelectionState debe usarse dentro de <SelectionProvider>');
  return ctx;
}

export function useSelectionActions(): SelectionActionsValue {
  const ctx = useContext(SelectionActionsContext);
  if (!ctx) throw new Error('useSelectionActions debe usarse dentro de <SelectionProvider>');
  return ctx;
}

export function useSelection(): SelectionStateValue & SelectionActionsValue {
  const state = useSelectionState();
  const actions = useSelectionActions();
  return useMemo(() => ({ ...state, ...actions }), [state, actions]);
}
