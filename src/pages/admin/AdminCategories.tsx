import { useState, useEffect } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { Plus, Edit2, Trash2, X, GripVertical, Save, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { uploadImage } from '@/services/api';
import { getCategories, createCategory, updateCategory as updateCategoryApi, deleteCategory as deleteCategoryApi } from '@/services/api';
import type { Category } from '@/types';
import { useToast } from '@/hooks/use-toast';
import ImageUpload from '@/components/ui/image-upload';

export default function AdminCategories() {
  const [cats, setCats] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editCat, setEditCat] = useState<Category | null>(null);
  const [formData, setFormData] = useState({ name: '', slug: '', sortOrder: 1, image: '', googleCategory: '', parentId: '' });
  const { toast } = useToast();

  const loadCategories = async () => {
    setLoading(true);
    try {
      const data = await getCategories();
      setCats(data);
    } catch (err) {
      toast({ title: 'Error loading categories', description: getErrorMessage(err), variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadCategories(); }, []);

  const openAddForm = () => {
    setEditCat(null);
    setFormData({ name: '', slug: '', sortOrder: cats.length + 1, image: '', googleCategory: '', parentId: '' });
    setShowForm(true);
  };

  const openEditForm = (c: Category) => {
    setEditCat(c);
    setFormData({ name: c.name, slug: c.slug, sortOrder: c.sortOrder, image: c.image || '', googleCategory: c.googleCategory || c.google_category || '', parentId: c.parentId || '' });
    setShowForm(true);
  };

  const handleSave = async () => {
    if (!formData.name.trim() || !formData.slug.trim()) {
      toast({ title: 'Enter a name and slug', variant: 'destructive' });
      return;
    }

    const payload = { name: formData.name, slug: formData.slug, sortOrder: formData.sortOrder, imageUrl: formData.image || null, googleCategory: formData.googleCategory || null, parentId: formData.parentId || null };
    try {
      if (editCat) {
        await updateCategoryApi(editCat.id, payload);
        toast({ title: 'Category updated' });
      } else {
        await createCategory(payload);
        toast({ title: 'Category added' });
      }
      loadCategories();
      setShowForm(false);
    } catch (err) {
      toast({ title: 'Error', description: getErrorMessage(err), variant: 'destructive' });
    }
  };

  const handleDelete = async (id: string | number) => {
    if (!confirm('Delete this category?')) return;
    try {
      await deleteCategoryApi(id);
      loadCategories(); // its subcategories moved to the top level
      toast({ title: 'Category deleted' });
    } catch (err) {
      toast({ title: 'Error', description: getErrorMessage(err), variant: 'destructive' });
    }
  };

  const parentOf = (c: Category) => cats.find(p => p.id === c.parentId);
  // Top-level categories, each followed by its subcategories.
  const ordered = cats.filter(c => !parentOf(c)).flatMap(c => [c, ...cats.filter(k => k.parentId === c.id)]);
  const editHasChildren = !!editCat && cats.some(c => c.parentId === editCat.id);

  if (loading) {
    return <div className="text-center py-12"><Loader2 className="w-6 h-6 animate-spin mx-auto text-muted-foreground" /></div>;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-heading font-bold">Categories ({cats.length})</h2>
        <Button size="sm" onClick={openAddForm}><Plus className="w-4 h-4 mr-1" /> Add Category</Button>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {ordered.map(c => (
          <div key={c.id} className={`bg-background border rounded-lg p-4 space-y-3 ${c.parentId ? 'border-dashed' : ''}`}>
            <div className="flex items-center gap-3">
              <GripVertical className="w-4 h-4 text-muted-foreground/40 cursor-grab shrink-0" />
              <div className="w-10 h-10 rounded-full bg-secondary flex items-center justify-center shrink-0 overflow-hidden">
              {c.image ? (
                  <img src={c.image} alt={c.name} className="w-full h-full object-contain" />
                ) : (
                  <span className="text-sm">📦</span>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{c.name}</p>
                <p className="text-xs text-muted-foreground truncate">{parentOf(c) ? `↳ under ${parentOf(c)!.name} · ` : ''}{c.slug}</p>
                {c.googleCategory && (
                  <p className="text-[10px] text-primary/60 truncate mt-0.5">🏷️ {c.googleCategory}</p>
                )}
              </div>
              <div className="flex gap-1 shrink-0">
                <button type="button" onClick={() => openEditForm(c)} aria-label={`${c.name} Edit`} className="p-1.5 rounded hover:bg-secondary"><Edit2 className="w-3.5 h-3.5" aria-hidden="true" /></button>
                <button type="button" onClick={() => handleDelete(c.id)} aria-label={`${c.name} Delete`} className="p-1.5 rounded hover:bg-destructive/10 text-destructive"><Trash2 className="w-3.5 h-3.5" aria-hidden="true" /></button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-foreground/50" onClick={() => setShowForm(false)} />
          <div className="relative bg-background rounded-xl w-full max-w-md m-4 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-heading font-bold">{editCat ? 'Edit Category' : 'Add Category'}</h3>
              <button onClick={() => setShowForm(false)}><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label htmlFor="cat-name" className="text-sm font-medium mb-1 block">Name</label>
                <input id="cat-name" value={formData.name}
                  onChange={e => {
                    const name = e.target.value;
                    setFormData(f => ({ ...f, name, slug: !editCat ? name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') : f.slug }));
                  }}
                  className="w-full px-3 py-2 text-sm border rounded-lg" placeholder="Category name" />
              </div>
              <div>
                <label htmlFor="cat-slug" className="text-sm font-medium mb-1 block">Slug</label>
                <input id="cat-slug" value={formData.slug} onChange={e => setFormData(f => ({ ...f, slug: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border rounded-lg" placeholder="category-slug" />
              </div>
              <div>
                <label htmlFor="cat-parent" className="text-sm font-medium mb-1 block">Parent category</label>
                <select id="cat-parent" value={formData.parentId} disabled={editHasChildren}
                  onChange={e => setFormData(f => ({ ...f, parentId: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border rounded-lg bg-background disabled:opacity-60">
                  <option value="">None (main category)</option>
                  {cats.filter(c => !c.parentId && c.id !== editCat?.id).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <p className="text-[10px] text-muted-foreground mt-1">
                  {editHasChildren ? 'This category has subcategories, so it stays a main category.' : 'Choose a parent to make this a subcategory.'}
                </p>
              </div>
              <div>
                <label htmlFor="cat-sort" className="text-sm font-medium mb-1 block">Sort Order</label>
                <input id="cat-sort" type="number" value={formData.sortOrder} onChange={e => setFormData(f => ({ ...f, sortOrder: parseInt(e.target.value) || 1 }))}
                  className="w-full px-3 py-2 text-sm border rounded-lg" />
              </div>
              <div>
                <label className="text-sm font-medium mb-1 block">Category Image</label>
                <ImageUpload
                  compact
                  value={formData.image}
                  label="Upload image"
                  onUpload={async (result) => {
                    try {
                      const uploaded = await uploadImage(new File([result.blob], result.fileName, { type: result.blob.type }));
                      setFormData(f => ({ ...f, image: uploaded.url }));
                    } catch {
                      setFormData(f => ({ ...f, image: result.dataUrl }));
                    }
                  }}
                  onClear={() => setFormData(f => ({ ...f, image: '' }))}
                />
                <p className="text-[10px] text-muted-foreground mt-1">A square (1:1) image fits the round frame best. Other shapes are shown whole, a little smaller.</p>
              </div>
              <div>
                <label htmlFor="cat-google" className="text-sm font-medium mb-1 block">Google Product Category</label>
                <input id="cat-google" value={formData.googleCategory} onChange={e => setFormData(f => ({ ...f, googleCategory: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border rounded-lg" placeholder="e.g. Apparel & Accessories > Clothing" />
                <p className="text-[10px] text-muted-foreground mt-1">
                  <a href="https://support.google.com/merchants/answer/6324436" target="_blank" rel="noopener" className="text-primary hover:underline">See the Google taxonomy list ↗</a>
                </p>
              </div>
              <div className="flex gap-2 pt-2">
                <Button className="flex-1" onClick={handleSave}><Save className="w-4 h-4 mr-1" /> {editCat ? 'Update' : 'Add'}</Button>
                <Button variant="outline" onClick={() => setShowForm(false)}>Cancel</Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
