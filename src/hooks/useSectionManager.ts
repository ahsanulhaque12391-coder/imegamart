import { isAdminLoggedIn } from '@/lib/adminAuth';
import {
  useSiteSettings,
  getSiteSettings,
  persistSiteSettings,
  type HomeSectionConfig,
  defaultHomeSections,
} from '@/lib/siteSettings';
import { toast } from 'sonner';

/** Homepage section state + persistence. Kept apart from SectionEditor's
 * admin-only controls so shoppers never download the editor UI. */
export function useSectionManager() {
  const settings = useSiteSettings();
  const sections = settings.homeSections?.length ? settings.homeSections : defaultHomeSections;
  const isAdmin = isAdminLoggedIn();

  /** Always read the freshest store snapshot so quick sequential edits don't clobber each other. */
  const persistWithSections = async (newSections: HomeSectionConfig[]) => {
    const latest = getSiteSettings();
    try {
      await persistSiteSettings({ ...latest, homeSections: newSections });
      return true;
    } catch {
      // persistSiteSettings already rolled the store back.
      toast.error('Could not save the layout. Check your connection or sign in again.');
      return false;
    }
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
    if (await persistWithSections(base.filter(s => s.id !== id))) toast.success('Section deleted');
  };

  const duplicateSection = async (id: string) => {
    const latest = getSiteSettings();
    const base = latest.homeSections?.length ? latest.homeSections : sections;
    const source = base.find(s => s.id === id);
    if (!source) return;
    const clone: HomeSectionConfig = {
      ...source,
      id: 'section_' + Date.now(),
      title: `${source.title} (copy)`,
      sortOrder: (source.sortOrder ?? base.length) + 0.5,
    };
    const idx = base.findIndex(s => s.id === id);
    const next = [...base.slice(0, idx + 1), clone, ...base.slice(idx + 1)]
      .map((s, i) => ({ ...s, sortOrder: i + 1 }));
    if (await persistWithSections(next)) toast.success('Section duplicated');
  };

  const addSection = async () => {
    const latest = getSiteSettings();
    const base = latest.homeSections?.length ? latest.homeSections : sections;
    const newId = 'section_' + Date.now();
    const newSection: HomeSectionConfig = {
      id: newId,
      title: '🆕 New section',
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
    if (await persistWithSections([...base, newSection])) toast.success('New section added');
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

