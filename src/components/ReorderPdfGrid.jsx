import React, { useState } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

function PageCardVisual({
  page,
  displayIndex,
  totalCount,
  isDraggingOverlay = false,
  onMoveLeft,
  onMoveRight,
  onRotate,
  onDuplicate,
  onDelete,
  dragHandleProps,
}) {
  const isFirst = displayIndex === 0;
  const isLast = displayIndex === totalCount - 1;

  return (
    <div
      className={`group rounded-xl border p-2 flex flex-col justify-between select-none transition-all ${
        isDraggingOverlay
          ? 'border-primary bg-surface-container-lowest shadow-xl scale-[1.03] ring-2 ring-primary/25 cursor-grabbing'
          : 'border-outline-variant/40 bg-surface-container-low/40 hover:border-primary/50 hover:bg-surface-container-lowest hover:shadow-sm'
      }`}
    >
      {/* Thumbnail Preview + Subtle Hover Action Bar */}
      <div
        {...dragHandleProps}
        className={`aspect-[3/4] rounded-lg bg-surface-container-lowest overflow-hidden flex items-center justify-center relative mb-2 ${
          isDraggingOverlay ? 'cursor-grabbing' : 'cursor-grab active:cursor-grabbing'
        }`}
      >
        {page.dataUrl ? (
          <img
            src={page.dataUrl}
            alt={`Page ${displayIndex + 1}`}
            draggable={false}
            style={{ transform: `rotate(${page.rotation || 0}deg)` }}
            className="max-w-full max-h-full object-contain transition-transform duration-200 pointer-events-none"
          />
        ) : (
          <div className="flex flex-col items-center text-on-surface-variant pointer-events-none">
            <span className="material-symbols-outlined text-[28px]">description</span>
            <span className="font-label-sm mt-1">Page {page.originalPage}</span>
          </div>
        )}

        {/* Drag grip indicator top-left */}
        <span
          className="absolute top-1.5 left-1.5 w-6 h-6 rounded-md bg-surface-container-lowest/90 text-outline shadow-sm flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
          aria-hidden="true"
        >
          <span className="material-symbols-outlined text-[15px]">drag_indicator</span>
        </span>

        {/* Subtle Hover Quick-Action Bar (Rotate / Duplicate / Delete) */}
        {!isDraggingOverlay && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute top-1.5 right-1.5 flex items-center gap-0.5 p-0.5 rounded-lg bg-surface-container-lowest/95 border border-outline-variant/40 shadow-sm opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
          >
            <button
              type="button"
              onClick={onRotate}
              className="p-1 rounded-md text-on-surface-variant hover:text-primary hover:bg-surface-container transition-colors"
              title="Rotate 90° clockwise"
              aria-label={`Rotate page ${displayIndex + 1} 90 degrees clockwise`}
            >
              <span className="material-symbols-outlined text-[15px]">rotate_right</span>
            </button>
            <button
              type="button"
              onClick={onDuplicate}
              className="p-1 rounded-md text-on-surface-variant hover:text-primary hover:bg-surface-container transition-colors"
              title="Duplicate page"
              aria-label={`Duplicate page ${displayIndex + 1}`}
            >
              <span className="material-symbols-outlined text-[15px]">content_copy</span>
            </button>
            <button
              type="button"
              disabled={totalCount <= 1}
              onClick={onDelete}
              className="p-1 rounded-md text-on-surface-variant hover:text-error hover:bg-error-container/50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              title={totalCount <= 1 ? 'Cannot delete the only page' : 'Remove page'}
              aria-label={`Remove page ${displayIndex + 1}`}
            >
              <span className="material-symbols-outlined text-[15px]">delete</span>
            </button>
          </div>
        )}
      </div>

      {/* Footer: Dynamic Page Label + Boundary-Disabled Arrow Controls */}
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1 min-w-0">
          <span className="font-label-sm font-medium text-on-surface tabular-nums">
            Pg {displayIndex + 1}
          </span>
          {page.rotation ? (
            <span className="font-label-sm text-primary tabular-nums">+{page.rotation}°</span>
          ) : null}
        </div>

        {!isDraggingOverlay && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="flex items-center gap-0.5 shrink-0"
          >
            <button
              type="button"
              disabled={isFirst}
              onClick={onMoveLeft}
              className="p-0.5 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              title="Move left"
              aria-label={`Move page ${displayIndex + 1} left`}
            >
              <span className="material-symbols-outlined text-[16px]">chevron_left</span>
            </button>
            <button
              type="button"
              disabled={isLast}
              onClick={onMoveRight}
              className="p-0.5 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              title="Move right"
              aria-label={`Move page ${displayIndex + 1} right`}
            >
              <span className="material-symbols-outlined text-[16px]">chevron_right</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function SortablePageCard({
  page,
  displayIndex,
  totalCount,
  onMoveLeft,
  onMoveRight,
  onRotate,
  onDuplicate,
  onDelete,
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: page.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition: transition || 'transform 200ms cubic-bezier(0.2, 0, 0, 1)',
  };

  return (
    <div ref={setNodeRef} style={style} className="relative">
      {isDragging ? (
        /* Dashed drop-zone placeholder showing exact landing slot */
        <div className="h-full min-h-[180px] rounded-xl border-2 border-dashed border-primary-container/70 bg-primary-fixed/30 flex flex-col items-center justify-center p-3 text-center">
          <span className="material-symbols-outlined text-primary text-[22px] mb-1">
            move_down
          </span>
          <span className="font-label-sm text-primary font-semibold tabular-nums">
            Drop as Pg {displayIndex + 1}
          </span>
        </div>
      ) : (
        <PageCardVisual
          page={page}
          displayIndex={displayIndex}
          totalCount={totalCount}
          onMoveLeft={onMoveLeft}
          onMoveRight={onMoveRight}
          onRotate={onRotate}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
          dragHandleProps={{ ...attributes, ...listeners }}
        />
      )}
    </div>
  );
}

export default function ReorderPdfGrid({
  pages,
  setPages,
  originalPages,
  fileName,
  loading,
}) {
  const [activeId, setActiveId] = useState(null);
  const [undoSnapshot, setUndoSnapshot] = useState(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 140, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const activeIndex = activeId ? pages.findIndex((p) => p.id === activeId) : -1;
  const activePage = activeIndex >= 0 ? pages[activeIndex] : null;

  const handleDragStart = (event) => {
    setActiveId(event.active.id);
  };

  const handleDragEnd = (event) => {
    const { active, over } = event;
    setActiveId(null);
    if (over && active.id !== over.id) {
      setPages((prev) => {
        const oldIdx = prev.findIndex((p) => p.id === active.id);
        const newIdx = prev.findIndex((p) => p.id === over.id);
        if (oldIdx === -1 || newIdx === -1) return prev;
        return arrayMove(prev, oldIdx, newIdx);
      });
    }
  };

  const moveBy = (idx, dir) => {
    setPages((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      return arrayMove(prev, idx, target);
    });
  };

  const rotateCard = (id) => {
    setPages((prev) =>
      prev.map((p) => (p.id === id ? { ...p, rotation: ((p.rotation || 0) + 90) % 360 } : p))
    );
  };

  const duplicateCard = (idx) => {
    setPages((prev) => {
      const source = prev[idx];
      if (!source) return prev;
      const clone = {
        ...source,
        id: `${source.originalPage}-clone-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
      const next = [...prev];
      next.splice(idx + 1, 0, clone);
      return next;
    });
  };

  const deleteCard = (idx) => {
    if (pages.length <= 1) return;
    const removed = pages[idx];
    setUndoSnapshot({ pages: [...pages], removedLabel: `Pg ${idx + 1}` });
    setPages((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleUndoDelete = () => {
    if (!undoSnapshot) return;
    setPages(undoSnapshot.pages);
    setUndoSnapshot(null);
  };

  const handleReverseOrder = () => {
    setUndoSnapshot(null);
    setPages((prev) => [...prev].reverse());
  };

  const handleResetOrder = () => {
    setUndoSnapshot(null);
    setPages(originalPages.map((p) => ({ ...p, rotation: 0 })));
  };

  const isModified =
    pages.length !== originalPages.length ||
    pages.some(
      (p, idx) =>
        p.originalPage !== originalPages[idx]?.originalPage || (p.rotation || 0) !== 0
    );

  return (
    <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 p-5">
      {/* Header + Compact Bulk Actions Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="font-body-lg font-semibold text-on-surface">Reorder PDF Sheets</h2>
          <p className="font-body-sm text-on-surface-variant">
            {loading
              ? 'Rendering page previews via PyMuPDF…'
              : `${pages.length} page${pages.length === 1 ? '' : 's'} in ${fileName} — drag cards or use arrows to arrange`}
          </p>
        </div>

        {!loading && pages.length > 0 && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={pages.length < 2}
              onClick={handleReverseOrder}
              className="px-2.5 py-1.5 rounded-lg bg-surface-container hover:bg-surface-container-high disabled:opacity-40 text-on-surface font-body-sm font-medium inline-flex items-center gap-1.5 transition-colors"
              title="Reverse the entire page sequence"
            >
              <span className="material-symbols-outlined text-[16px] text-primary">
                swap_horiz
              </span>
              <span>Reverse Order</span>
            </button>
            <button
              type="button"
              disabled={!isModified}
              onClick={handleResetOrder}
              className="px-2.5 py-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container disabled:opacity-40 text-on-surface-variant hover:text-on-surface font-body-sm font-medium inline-flex items-center gap-1.5 transition-colors"
              title="Restore original page order and rotations"
            >
              <span className="material-symbols-outlined text-[16px]">restart_alt</span>
              <span>Reset Order</span>
            </button>
          </div>
        )}
      </div>

      {/* Quick Undo Bar after removing a page */}
      {undoSnapshot && (
        <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-body-sm text-on-surface">
            <span className="material-symbols-outlined text-[18px] text-secondary">undo</span>
            <span>Removed {undoSnapshot.removedLabel} from sequence.</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleUndoDelete}
              className="px-3 py-1 rounded-lg bg-primary-container hover:bg-primary text-on-primary font-body-sm font-medium transition-colors"
            >
              Undo
            </button>
            <button
              type="button"
              onClick={() => setUndoSnapshot(null)}
              className="p-1 rounded text-on-surface-variant hover:bg-surface-container"
              aria-label="Dismiss undo bar"
            >
              <span className="material-symbols-outlined text-[16px]">close</span>
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="aspect-[3/4] rounded-xl bg-surface-container-low animate-pulse"
            />
          ))}
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={() => setActiveId(null)}
        >
          <SortableContext items={pages.map((p) => p.id)} strategy={rectSortingStrategy}>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {pages.map((pg, idx) => (
                <SortablePageCard
                  key={pg.id}
                  page={pg}
                  displayIndex={idx}
                  totalCount={pages.length}
                  onMoveLeft={() => moveBy(idx, -1)}
                  onMoveRight={() => moveBy(idx, 1)}
                  onRotate={() => rotateCard(pg.id)}
                  onDuplicate={() => duplicateCard(idx)}
                  onDelete={() => deleteCard(idx)}
                />
              ))}
            </div>
          </SortableContext>

          <DragOverlay adjustScale={false}>
            {activePage ? (
              <PageCardVisual
                page={activePage}
                displayIndex={activeIndex}
                totalCount={pages.length}
                isDraggingOverlay
              />
            ) : null}
          </DragOverlay>
        </DndContext>
      )}
    </div>
  );
}
