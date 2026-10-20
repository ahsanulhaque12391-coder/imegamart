import type { ReactNode } from 'react';
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical } from 'lucide-react';

/**
 * Admin-only drag-to-reorder of the home sections. Lives in its own lazy
 * chunk: @dnd-kit is ~130 KB of script that every shopper used to download
 * and execute on the home page although only a logged-in admin ever drags.
 */
export default function SortableSections({ ids, onMove, children }: { ids: string[]; onMove: (from: number, to: number) => void; children: ReactNode[] }) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = ids.indexOf(String(active.id));
    const newIndex = ids.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;
    onMove(oldIndex, newIndex);
  };
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {ids.map((id, i) => <SortableSection key={id} id={id}>{children[i]}</SortableSection>)}
      </SortableContext>
    </DndContext>
  );
}

function SortableSection({ id, children }: { id: string; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 30 : undefined,
    opacity: isDragging ? 0.85 : 1,
  };
  return (
    <div ref={setNodeRef} style={style} className={`relative ${isDragging ? 'cursor-grabbing' : ''}`}>
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label="Drag to reorder section"
        className="absolute left-2 top-6 z-20 p-2 rounded-full bg-card/80 backdrop-blur-md border border-border/40 shadow-sm text-muted-foreground hover:text-primary hover:border-primary/40 opacity-0 hover:opacity-100 group-hover/sortable:opacity-100 transition-all duration-300 cursor-grab active:cursor-grabbing touch-none"
      >
        <GripVertical className="w-4 h-4" />
      </button>
      {children}
    </div>
  );
}
