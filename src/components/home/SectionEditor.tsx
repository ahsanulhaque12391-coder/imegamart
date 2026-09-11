import { useState } from 'react';
import { Pencil, Plus, Trash2, Eye, EyeOff, Check, X, Settings2, GripVertical, Copy } from 'lucide-react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { isAdminLoggedIn } from '@/lib/adminAuth';
import {
  useSiteSettings,
  getSiteSettings,
  persistSiteSettings,
  type HomeSectionConfig,
  type SectionFilterType,
  type SectionPaginationMode,
  defaultHomeSections,
} from '@/lib/siteSettings';
import { useCategories } from '@/hooks/useCategories';
import { toast } from 'sonner';

const FILTER_OPTIONS: { value: SectionFilterType; label: string }[] = [
  { value: 'featured', label: 'ফিচার্ড' },
  { value: 'trending', label: 'ট্রেন্ডিং' },
  { value: 'bestSeller', label: 'বেস্ট সেলার' },
  { value: 'newArrival', label: 'নতুন পণ্য' },
  { value: 'flashSale', label: 'ফ্ল্যাশ সেল' },
  { value: 'all', label: 'সকল পণ্য' },
];

const PAGINATION_OPTIONS: { value: SectionPaginationMode; label: string }[] = [
  { value: 'loadmore', label: 'লোড মোর' },
  { value: 'numbered', label: 'পৃষ্ঠা নম্বর' },
  { value: 'none', label: 'কিছু না' },
];

interface SectionHeaderEditorProps {
  section: HomeSectionConfig;
  onUpdate: (updated: HomeSectionConfig) => void;
  onDelete: (id: string) => void;
  onDuplicate?: (id: string) => void;
}

function SectionHeaderEditor({ section, onUpdate, onDelete, onDuplicate }: SectionHeaderEditorProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<HomeSectionConfig>({ ...section });
  const { data: categories = [] } = useCategories();

  const set = <K extends keyof HomeSectionConfig>(key: K, value: HomeSectionConfig[K]) =>
    setDraft(prev => ({ ...prev, [key]: value }));

  const save = () => {
    onUpdate(draft);
    setEditing(false);
    toast.success('সেকশন আপডেট হয়েছে');
  };

  const cancel = () => {
    setDraft({ ...section });
    setEditing(false);
  };

  if (editing) {
    return (
      <div className="mb-4 p-3 bg-primary/5 border border-primary/20 rounded-xl space-y-3">
        {/* Row 1 — title + filter + category */}
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={draft.title}
            onChange={e => set('title', e.target.value)}
            className="px-3 py-1.5 text-sm border rounded-md focus:outline-none focus:ring-1 focus:ring-primary flex-1 min-w-[160px]"
            placeholder="সেকশন টাইটেল"
          />
          <select
            value={draft.filter}
            onChange={e => set('filter', e.target.value as SectionFilterType)}
            className="px-2 py-1.5 text-xs border rounded-md bg-background"
            title="ফিল্টার"
          >
            {FILTER_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select
            value={draft.categorySlug || ''}
            onChange={e => set('categorySlug', e.target.value || undefined)}
            className="px-2 py-1.5 text-xs border rounded-md bg-background max-w-[140px]"
            title="ক্যাটাগরি (ঐচ্ছিক)"
          >
            <option value="">— সব ক্যাটাগরি —</option>
            {categories.map(c => <option key={c.slug} value={c.slug}>{c.name}</option>)}
          </select>
        </div>

        {/* Row 2 — layout */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          <label className="flex items-center gap-1">কলাম (মোবাইল)
            <select value={draft.colsMobile ?? 2} onChange={e => set('colsMobile', Number(e.target.value) as 1 | 2)} className="px-1.5 py-1 border rounded bg-background text-foreground">
              {[1, 2].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1">ট্যাবলেট
            <select value={draft.colsTablet ?? 3} onChange={e => set('colsTablet', Number(e.target.value) as 2 | 3 | 4)} className="px-1.5 py-1 border rounded bg-background text-foreground">
              {[2, 3, 4].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1">ডেস্কটপ
            <select value={draft.colsDesktop ?? 6} onChange={e => set('colsDesktop', Number(e.target.value) as 3 | 4 | 5 | 6)} className="px-1.5 py-1 border rounded bg-background text-foreground">
              {[3, 4, 5, 6].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1">পেজিনেশন
            <select value={draft.paginationMode ?? 'loadmore'} onChange={e => set('paginationMode', e.target.value as SectionPaginationMode)} className="px-1.5 py-1 border rounded bg-background text-foreground">
              {PAGINATION_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
        </div>

        {/* Row 3 — counts */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          <label className="flex items-center gap-1">প্রাথমিক
            <input type="number" min={1} max={100}
              value={draft.initialCount ?? draft.colsDesktop ?? 6}
              onChange={e => set('initialCount', Math.max(1, parseInt(e.target.value) || 1))}
              className="w-14 px-1.5 py-1 border rounded text-center text-foreground" />
          </label>
          <label className="flex items-center gap-1">+ লোড
            <input type="number" min={1} max={50}
              value={draft.loadMoreCount ?? 4}
              onChange={e => set('loadMoreCount', Math.max(1, parseInt(e.target.value) || 1))}
              className="w-14 px-1.5 py-1 border rounded text-center text-foreground" />
          </label>
          <label className="flex items-center gap-1">সর্বোচ্চ
            <input type="number" min={1} max={500}
              value={draft.productCount ?? 24}
              onChange={e => set('productCount', Math.max(1, parseInt(e.target.value) || 1))}
              className="w-16 px-1.5 py-1 border rounded text-center text-foreground" />
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input type="checkbox" checked={draft.scrollable} onChange={e => set('scrollable', e.target.checked)} className="accent-primary w-3 h-3" />
            স্ক্রল
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input type="checkbox" checked={draft.showAllButton !== false} onChange={e => set('showAllButton', e.target.checked)} className="accent-primary w-3 h-3" />
            "সব দেখুন" বাটন
          </label>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button onClick={cancel} className="px-3 py-1 text-xs text-muted-foreground hover:bg-secondary rounded inline-flex items-center gap-1">
            <X className="w-3.5 h-3.5" /> বাতিল
          </button>
          <button onClick={save} className="px-3 py-1 text-xs bg-primary text-primary-foreground rounded inline-flex items-center gap-1">
            <Check className="w-3.5 h-3.5" /> সেভ
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-1 ml-2 px-1.5 py-1 rounded-full bg-card/95 backdrop-blur-md border border-border/40 shadow-sm">
      <button onClick={() => setEditing(true)} className="p-1.5 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-full" title="সেটিংস">
        <Settings2 className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => onUpdate({ ...section, visible: !section.visible })}
        className="p-1.5 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-full"
        title={section.visible ? 'লুকান' : 'দেখান'}
      >
        {section.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
      </button>
      {onDuplicate && (
        <button
          onClick={() => onDuplicate(section.id)}
          className="p-1.5 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-full"
          title="ডুপ্লিকেট"
        >
          <Copy className="w-3.5 h-3.5" />
        </button>
      )}
      <button onClick={() => onDelete(section.id)} className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-full" title="ডিলিট">
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export function useSectionManager() {
  const settings = useSiteSettings();
  const sections = settings.homeSections?.length ? settings.homeSections : defaultHomeSections;
  const isAdmin = isAdminLoggedIn();

  /** Always read the freshest store snapshot so quick sequential edits don't clobber each other. */
  const persistWithSections = async (newSections: HomeSectionConfig[]) => {
    const latest = getSiteSettings();
    await persistSiteSettings({ ...latest, homeSections: newSections });
  };

  const updateSection = async (updated: HomeSectionConfig) => {
    const latest = getSiteSettings();
    const base = latest.homeSections?.length ? latest.homeSections : sections;
    const newSections = base.map(s => s.id === updated.id ? updated : s);
    await persistWithSections(newSections);
  };

  const deleteSection = async (id: string) => {
    const latest = getSiteSettings();
    const base = latest.homeSections?.length ? latest.homeSections : sections;
    await persistWithSections(base.filter(s => s.id !== id));
    toast.success('সেকশন ডিলিট হয়েছে');
  };

  const duplicateSection = async (id: string) => {
    const latest = getSiteSettings();
    const base = latest.homeSections?.length ? latest.homeSections : sections;
    const source = base.find(s => s.id === id);
    if (!source) return;
    const clone: HomeSectionConfig = {
      ...source,
      id: 'section_' + Date.now(),
      title: `${source.title} (কপি)`,
      sortOrder: (source.sortOrder ?? base.length) + 0.5,
    };
    const idx = base.findIndex(s => s.id === id);
    const next = [...base.slice(0, idx + 1), clone, ...base.slice(idx + 1)]
      .map((s, i) => ({ ...s, sortOrder: i + 1 }));
    await persistWithSections(next);
    toast.success('সেকশন ডুপ্লিকেট হয়েছে');
  };

  const addSection = async () => {
    const latest = getSiteSettings();
    const base = latest.homeSections?.length ? latest.homeSections : sections;
    const newId = 'section_' + Date.now();
    const newSection: HomeSectionConfig = {
      id: newId,
      title: '🆕 নতুন সেকশন',
      icon: 'Package',
      filter: 'all',
      visible: true,
      scrollable: false,
      sortOrder: base.length + 1,
      colsMobile: 2,
      colsTablet: 3,
      colsDesktop: 6,
      initialCount: 6,
      loadMoreCount: 4,
      productCount: 24,
      paginationMode: 'loadmore',
      showAllButton: true,
    };
    await persistWithSections([...base, newSection]);
    toast.success('নতুন সেকশন যোগ হয়েছে');
  };

  /** Persist a brand-new ordered list (used by drag-and-drop) */
  const reorderSections = async (orderedIds: string[]) => {
    const latest = getSiteSettings();
    const base = latest.homeSections?.length ? latest.homeSections : sections;
    const map = new Map(base.map(s => [s.id, s]));
    const newSections = orderedIds
      .map((id, idx) => {
        const s = map.get(id);
        return s ? { ...s, sortOrder: idx + 1 } : null;
      })
      .filter((s): s is HomeSectionConfig => s !== null);
    await persistWithSections(newSections);
  };

  return { sections, isAdmin, updateSection, deleteSection, addSection, reorderSections, duplicateSection };
}

export function InlineSectionControls({ section, onUpdate, onDelete, onDuplicate }: SectionHeaderEditorProps) {
  return <SectionHeaderEditor section={section} onUpdate={onUpdate} onDelete={onDelete} onDuplicate={onDuplicate} />;
}

/**
 * Sortable wrapper for a homepage section. Renders a hover-revealed drag handle on the left
 * and applies dnd-kit transforms. Only meant to be used inside a DndContext + SortableContext.
 */
export function SortableSection({ id, children }: { id: string; children: React.ReactNode }) {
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

export function AddSectionButton({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="container py-6">
      <button
        onClick={onAdd}
        className="w-full py-3 border-2 border-dashed border-primary/30 rounded-xl text-sm font-medium text-primary hover:bg-primary/5 hover:border-primary/50 transition-all flex items-center justify-center gap-2"
      >
        <Plus className="w-4 h-4" />
        নতুন সেকশন যোগ করুন
      </button>
    </div>
  );
}
