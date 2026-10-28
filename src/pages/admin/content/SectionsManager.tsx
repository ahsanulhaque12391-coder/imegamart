import { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Save, Plus, Trash2, Star, X, Loader2, GripVertical, Eye, EyeOff, LayoutGrid, ScrollText, Hash } from 'lucide-react';
import ImageUpload from '@/components/ui/image-upload';
import { getSettings, saveSetting, invalidateSettingsCache, uploadImage } from '@/services/api';
import { toast } from 'sonner';
import type { Review, HeroSlide, PromoBanner } from '@/types';
import { defaultPromoBanners, mergePromoBanners } from '@/lib/promoBanners';
import { defaultHomeSections, type HomeSectionConfig, type SectionFilterType } from '@/lib/siteSettings';
import { useSiteSettings, persistSiteSettings } from '@/lib/siteSettings';
import { loadSettings, defaultHeroSlides, defaultTrustItems, defaultContact, defaultDelivery, defaultFlash, ICON_SUGGESTIONS, FILTER_OPTIONS } from "./shared";

export default function SectionsManager() {
  const settings = useSiteSettings();
  const sections = settings.homeSections?.length ? settings.homeSections : defaultHomeSections;
  const [items, setItems] = useState<HomeSectionConfig[]>(sections);
  const [saving, setSaving] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  useEffect(() => {
    setItems(settings.homeSections?.length ? settings.homeSections : defaultHomeSections);
  }, [settings.homeSections]);

  const handleDragStart = (e: React.DragEvent, id: string) => {
    setDragId(id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
  };

  const handleDragOver = (e: React.DragEvent, id: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (id !== dragOverId) setDragOverId(id);
  };

  const handleDrop = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    if (!dragId || dragId === targetId) { setDragId(null); setDragOverId(null); return; }
    setItems(prev => {
      const next = [...prev];
      const fromIdx = next.findIndex(s => s.id === dragId);
      const toIdx = next.findIndex(s => s.id === targetId);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next.map((s, i) => ({ ...s, sortOrder: i + 1 }));
    });
    setDragId(null);
    setDragOverId(null);
  };

  const handleDragEnd = () => { setDragId(null); setDragOverId(null); };

  const addSection = () => {
    const newSection: HomeSectionConfig = {
      id: `section_${Date.now()}`,
      title: '🆕 New section',
      icon: 'Package',
      filter: 'all' as SectionFilterType,
      visible: true,
      scrollable: true,
      sortOrder: items.length + 1,
      productCount: 12,
    };
    setItems(prev => [...prev, newSection]);
    setExpandedId(newSection.id);
  };

  const removeSection = (id: string) => {
    if (!confirm('Delete this section?')) return;
    setItems(prev => prev.filter(s => s.id !== id));
    if (expandedId === id) setExpandedId(null);
  };

  const updateSection = (id: string, field: string, value: unknown) => {
    setItems(prev => prev.map(s => s.id === id ? { ...s, [field]: value } as typeof s : s));
  };

  const handleSave = async () => {
    setSaving(true);
    const sorted = items.map((s, i) => ({ ...s, sortOrder: i + 1 }));
    try {
      await persistSiteSettings({ ...settings, homeSections: sorted });
      toast.success('Section settings saved');
    } catch {
      toast.error('Could not save the sections. Check your connection or sign in again.');
    } finally {
      setSaving(false);
    }
  };

  const duplicateSection = (section: HomeSectionConfig) => {
    const dup: HomeSectionConfig = {
      ...section,
      id: `section_${Date.now()}`,
      title: section.title + ' (copy)',
      sortOrder: items.length + 1,
    };
    setItems(prev => [...prev, dup]);
    setExpandedId(dup.id);
    toast.success('Section copied');
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h3 className="text-sm font-heading font-bold">Homepage sections</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Add or remove sections, change their order and set how many products each shows.</p>
        </div>
        <Button size="sm" onClick={addSection}><Plus className="w-3.5 h-3.5 mr-1" /> New section</Button>
      </div>

      {/* Stats bar */}
      <div className="flex gap-3 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1"><LayoutGrid className="w-3 h-3" /> Total: {items.length}</span>
        <span className="inline-flex items-center gap-1"><Eye className="w-3 h-3" /> Visible: {items.filter(s => s.visible).length}</span>
        <span className="inline-flex items-center gap-1"><EyeOff className="w-3 h-3" /> Hidden: {items.filter(s => !s.visible).length}</span>
      </div>

      {/* Section list */}
      <div className="space-y-2">
        {items.map((section, idx) => {
          const isExpanded = expandedId === section.id;
          return (
            <div
              key={section.id}
              draggable
              onDragStart={e => handleDragStart(e, section.id)}
              onDragOver={e => handleDragOver(e, section.id)}
              onDrop={e => handleDrop(e, section.id)}
              onDragEnd={handleDragEnd}
              className={`border rounded-xl transition-all ${!section.visible ? 'opacity-60 border-dashed' : ''} ${isExpanded ? 'ring-1 ring-primary/20 border-primary/30' : ''} ${dragId === section.id ? 'opacity-40 scale-[0.98]' : ''} ${dragOverId === section.id && dragId !== section.id ? 'border-primary border-2 bg-primary/5' : ''}`}
            >
              {/* Collapsed row */}
              <div className="flex items-center gap-2 p-3">
                {/* Drag handle */}
                <div className="shrink-0 cursor-grab active:cursor-grabbing p-1 text-muted-foreground hover:text-foreground rounded transition-colors">
                  <GripVertical className="w-4 h-4" />
                </div>

                {/* Order number */}
                <span className="w-6 h-6 rounded-md bg-secondary flex items-center justify-center text-[10px] font-bold text-muted-foreground shrink-0">
                  {idx + 1}
                </span>

                {/* Title & meta */}
                <button onClick={() => setExpandedId(isExpanded ? null : section.id)} className="flex-1 text-left min-w-0">
                  <p className="text-sm font-medium truncate">{section.title}</p>
                  <div className="flex items-center gap-2 mt-0.5 text-[10px] text-muted-foreground">
                    <span className="inline-flex items-center gap-0.5">
                      {section.scrollable ? <ScrollText className="w-2.5 h-2.5" /> : <LayoutGrid className="w-2.5 h-2.5" />}
                      {section.scrollable ? 'Scroll' : 'Grid'}
                    </span>
                    <span>•</span>
                    <span>{FILTER_OPTIONS.find(f => f.value === section.filter)?.label || section.filter}</span>
                    <span>•</span>
                    <span className="inline-flex items-center gap-0.5">
                      <Hash className="w-2.5 h-2.5" />
                      {section.productCount || (section.scrollable ? 20 : 12)} products
                    </span>
                  </div>
                </button>

                {/* Quick actions */}
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => updateSection(section.id, 'visible', !section.visible)}
                    className={`p-1.5 rounded-md transition-colors ${section.visible ? 'text-primary hover:bg-primary/10' : 'text-muted-foreground hover:bg-secondary'}`}
                    title={section.visible ? 'Hide' : 'Show'}
                  >
                    {section.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                  <button onClick={() => removeSection(section.id)} className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md transition-colors">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Expanded editor */}
              {isExpanded && (
                <div className="border-t p-3 space-y-3 bg-secondary/5">
                  <div>
                    <label className="text-xs font-medium text-muted-foreground mb-1 block">Section title</label>
                    <input
                      value={section.title}
                      onChange={e => updateSection(section.id, 'title', e.target.value)}
                      className="w-full px-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary bg-card"
                      placeholder="e.g. ⭐ Featured products"
                    />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-xs font-medium text-muted-foreground mb-1 block">Filter</label>
                      <select
                        value={section.filter}
                        onChange={e => updateSection(section.id, 'filter', e.target.value)}
                        className="w-full px-3 py-2 text-sm border rounded-lg bg-card focus:outline-none focus:ring-1 focus:ring-primary"
                      >
                        {FILTER_OPTIONS.map(o => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-medium text-muted-foreground mb-1 block">Number of products</label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={section.productCount || (section.scrollable ? 20 : 12)}
                        onChange={e => updateSection(section.id, 'productCount', Math.max(1, parseInt(e.target.value) || 1))}
                        className="w-full px-3 py-2 text-sm border rounded-lg bg-card focus:outline-none focus:ring-1 focus:ring-primary"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-medium text-muted-foreground mb-1 block">Layout</label>
                      <div className="flex gap-1">
                        <button
                          onClick={() => updateSection(section.id, 'scrollable', false)}
                          className={`flex-1 px-3 py-2 text-xs rounded-lg border transition-all ${!section.scrollable ? 'bg-primary text-primary-foreground border-primary' : 'bg-card text-muted-foreground border-border hover:border-foreground/20'}`}
                        >
                          <LayoutGrid className="w-3 h-3 mx-auto mb-0.5" /> Grid
                        </button>
                        <button
                          onClick={() => updateSection(section.id, 'scrollable', true)}
                          className={`flex-1 px-3 py-2 text-xs rounded-lg border transition-all ${section.scrollable ? 'bg-primary text-primary-foreground border-primary' : 'bg-card text-muted-foreground border-border hover:border-foreground/20'}`}
                        >
                          <ScrollText className="w-3 h-3 mx-auto mb-0.5" /> Scroll
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-border/30">
                    <label className="flex items-center gap-2 text-xs cursor-pointer">
                      <div className="relative inline-flex items-center">
                        <input type="checkbox" checked={section.visible}
                          onChange={e => updateSection(section.id, 'visible', e.target.checked)}
                          className="sr-only peer" />
                        <div className="w-8 h-4 bg-secondary rounded-full peer peer-checked:bg-primary transition-colors after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-background after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:after:translate-x-full" />
                      </div>
                      <span className="font-medium">{section.visible ? 'Visible' : 'Hidden'}</span>
                    </label>
                    <button onClick={() => duplicateSection(section)} className="text-xs text-primary hover:underline font-medium">
                      Duplicate
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {items.length === 0 && (
        <div className="text-center py-8 border-2 border-dashed rounded-xl">
          <LayoutGrid className="w-8 h-8 text-muted-foreground/30 mx-auto mb-2" />
          <p className="text-sm text-muted-foreground">No sections.</p>
          <Button size="sm" variant="outline" onClick={addSection} className="mt-3">
            <Plus className="w-3.5 h-3.5 mr-1" /> Add the first section
          </Button>
        </div>
      )}

      <Button onClick={handleSave} disabled={saving} className="w-full sm:w-auto">
        {saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
        <Save className="w-4 h-4 mr-1" /> Save sections
      </Button>
    </div>
  );
}

// ─── Contact Manager ───

