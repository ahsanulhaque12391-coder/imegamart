import { useState, useEffect, useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getErrorMessage } from "@/lib/errors";
import { authFetch } from '@/lib/apiFetch';
import { Search, Plus, Edit2, Trash2, X, Video, Youtube, Film, Link, Play, Loader2, Upload, CheckSquare, Square, Palette, Ruler, Tag, Package, Bug, ChevronDown, ChevronUp, ImagePlus, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ImageUpload from '@/components/ui/image-upload';
import { getProducts, getProductBySlug, createProduct, updateProduct, deleteProduct, getCategories, uploadImage, getApiDebugLog, clearApiDebugLog, onDebugLogChange } from '@/services/api';
import type { ApiDebugEntry } from '@/services/api';
import { toast } from 'sonner';
import type { Product, ProductMedia, ProductVariant, ProductAttribute, ProductFaq } from '@/types';
import { useSiteSettings } from '@/lib/siteSettings';
import { mediaFromUrl, mediaKey, serverUploadImage } from "./products/mediaHelpers";
import MediaThumbnail from "./products/MediaThumbnail";
import VariantEditor from "./products/VariantEditor";
import AttributeEditor from "./products/AttributeEditor";
import SpecEditor from "./products/SpecEditor";
import FaqEditor from "./products/FaqEditor";
import BoxContentsEditor from "./products/BoxContentsEditor";
import ApiDebugPanel from "./products/ApiDebugPanel";

interface RawProductRow {
  id?: string | number;
  name: string; slug: string; description?: string; short_description?: string;
  price?: string | number; original_price?: string | number; cost_price?: string | number | null;
  images?: string[]; media?: ProductMedia[];
  category?: string; category_slug?: string;
  stock?: string | number; sku?: string; weight?: string; brand?: string;
  is_featured?: string | number; is_trending?: string | number;
  is_best_seller?: string | number; is_new_arrival?: string | number; is_flash_sale?: string | number;
  flash_sale_end_date?: string;
  rating?: string | number; review_count?: string | number;
  tags?: string[]; variants?: ProductVariant[]; attributes?: ProductAttribute[];
  specifications?: { key: string; value: string }[];
  faqs?: ProductFaq[]; box_contents?: string[]; boxContents?: string[];
  allow_preorder?: string | number | boolean; allowPreorder?: string | number | boolean;
  sold_count?: string | number; sold_base?: string | number; show_stock_badge?: string | number; inline_checkout?: string | number;
  created_at?: string; updated_at?: string;
}

function mapApiProduct(p: RawProductRow): Product {
  return {
    id: String(p.id),
    name: p.name,
    slug: p.slug,
    description: p.description || '',
    shortDescription: p.short_description || undefined,
    price: Number(p.price),
    // Null stays undefined: "no cost recorded" is a real state, distinct from
    // a cost of zero, and the profit report depends on telling them apart.
    costPrice: p.cost_price === null || p.cost_price === undefined ? undefined : Number(p.cost_price),
    originalPrice: p.original_price ? Number(p.original_price) : undefined,
    images: p.images || [],
    media: p.media || [],
    category: p.category || '',
    categorySlug: p.category_slug || '',
    stock: Number(p.stock),
    sku: p.sku || undefined,
    weight: p.weight || undefined,
    brand: p.brand || undefined,
    isFeatured: Number(p.is_featured ?? 0) === 1,
    isTrending: Number(p.is_trending ?? 0) === 1,
    isBestSeller: Number(p.is_best_seller ?? 0) === 1,
    isNewArrival: Number(p.is_new_arrival ?? 0) === 1,
    isFlashSale: Number(p.is_flash_sale ?? 0) === 1,
    flashSaleEndDate: p.flash_sale_end_date || undefined,
    rating: Number(p.rating || 0),
    reviewCount: Number(p.review_count || 0),
    tags: p.tags || [],
    variants: p.variants || undefined,
    attributes: p.attributes || undefined,
    specifications: p.specifications || undefined,
    faqs: p.faqs || [],
    boxContents: p.boxContents || p.box_contents || [],
    allowPreorder: Number(p.allow_preorder ?? p.allowPreorder ?? 0) === 1,
    soldCount: Number(p.sold_count ?? 0), soldBase: Number(p.sold_base ?? 0),
    showStockBadge: Number(p.show_stock_badge ?? 0) === 1, inlineCheckout: Number(p.inline_checkout ?? 0) === 1,
    createdAt: p.created_at || '',
    updatedAt: p.updated_at || '',
  };
}


export default function AdminProducts() {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest' | 'price-asc' | 'price-desc'>('newest');
  const [productList, setProductList] = useState<Product[]>([]);
  const [categoryList, setCategoryList] = useState<{ id?: string; name: string; slug: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [imageUploading, setImageUploading] = useState(false);
  const [editProduct, setEditProduct] = useState<Product | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [productImages, setProductImages] = useState<string[]>([]);
  const [mediaList, setMediaList] = useState<ProductMedia[]>([]);
  const [newVideoUrl, setNewVideoUrl] = useState('');
  const [videoError, setVideoError] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [csvUploading, setCsvUploading] = useState(false);
  const [jsonImporting, setJsonImporting] = useState(false);
  const csvInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const mp4InputRef = useRef<HTMLInputElement>(null);

  const [formData, setFormData] = useState({
    name: '', slug: '', description: '', shortDescription: '',
    price: '', costPrice: '', originalPrice: '', stock: '', sku: '', categorySlug: '',
    weight: '', brand: '',
    isFeatured: false, isTrending: false, isBestSeller: false,
    isNewArrival: false, isFlashSale: false,
    soldBase: '', showStockBadge: false, inlineCheckout: false,
  });
  const [variantList, setVariantList] = useState<ProductVariant[]>([]);
  const [attributeList, setAttributeList] = useState<ProductAttribute[]>([]);
  const [specList, setSpecList] = useState<{ key: string; value: string }[]>([]);
  const [faqList, setFaqList] = useState<ProductFaq[]>([]);
  const [boxContentsList, setBoxContentsList] = useState<string[]>([]);
  const [activeFormTab, setActiveFormTab] = useState<'basic' | 'media' | 'variants' | 'attributes'>('basic');
  const { homeSections } = useSiteSettings();
  const [descLoading, setDescLoading] = useState(false);
  const descReadyRef = useRef(true);
  const editIdRef = useRef<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [prods, cats] = await Promise.all([getProducts(), getCategories()]);
      setProductList(prods.map(mapApiProduct));
      setCategoryList(cats.map(c => ({ id: c.id, name: c.name, slug: c.slug })));
    } catch (err) {
      if (import.meta.env.DEV) console.error('Failed to load products:', err);
      setProductList([]);
      setCategoryList([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const filtered = productList.filter(p => {
    const matchSearch = p.name.toLowerCase().includes(search.toLowerCase()) || p.sku?.toLowerCase().includes(search.toLowerCase());
    const matchCat = !catFilter || p.categorySlug === catFilter;
    return matchSearch && matchCat;
  }).sort((a, b) => {
    if (sortOrder === 'newest') return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    if (sortOrder === 'oldest') return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    if (sortOrder === 'price-asc') return a.price - b.price;
    return b.price - a.price;
  });

  const openForm = (product: Product | null) => {
    setEditProduct(product);
    setMediaList(product?.media ?? []);
    setProductImages(product?.images?.length ? [...product.images] : []);
    setNewVideoUrl('');
    setVideoError('');
    setImageUploading(false);
    setVariantList(product?.variants ?? []);
    setAttributeList(product?.attributes ?? []);
    setSpecList(product?.specifications ?? []);
    setFaqList(product?.faqs ?? []);
    setBoxContentsList(product?.boxContents ?? []);
    setActiveFormTab('basic');
    // The list API leaves description out (and its rows can be a cache behind a
    // save from moments ago), so re-seed the WHOLE form from the single-product
    // read — the database truth. Until it arrives (or if it fails) the save
    // must not send a description at all; every other field keeps what the
    // partial update on the server would keep anyway.
    descReadyRef.current = !product;
    setDescLoading(!!product);
    if (product) {
      const openedId = product.id;
      getProductBySlug(product.slug)
        .then(raw => {
          if (editIdRef.current !== openedId || !raw) return;
          const full = mapApiProduct(raw as unknown as RawProductRow);
          descReadyRef.current = true;
          setMediaList(full.media ?? []);
          setProductImages(full.images?.length ? [...full.images] : []);
          setVariantList(full.variants ?? []);
          setAttributeList(full.attributes ?? []);
          setSpecList(full.specifications ?? []);
          setFaqList(full.faqs ?? []);
          setBoxContentsList(full.boxContents ?? []);
          setFormData({
            name: full.name, slug: full.slug,
            description: full.description || '', shortDescription: full.shortDescription || '',
            price: full.price?.toString() || '', costPrice: full.costPrice?.toString() || '',
            originalPrice: full.originalPrice?.toString() || '',
            stock: full.stock?.toString() || '', sku: full.sku || '',
            categorySlug: full.categorySlug || categoryList[0]?.slug || '',
            weight: full.weight || '', brand: full.brand || '',
            isFeatured: full.isFeatured, isTrending: full.isTrending,
            isBestSeller: full.isBestSeller, isNewArrival: full.isNewArrival,
            isFlashSale: full.isFlashSale,
            soldBase: full.soldBase ? String(full.soldBase) : '', showStockBadge: !!full.showStockBadge, inlineCheckout: !!full.inlineCheckout,
          });
        })
        .catch(() => toast.error('Could not load the description; saving will keep the current one'))
        .finally(() => { if (editIdRef.current === openedId) setDescLoading(false); });
    }
    editIdRef.current = product?.id ?? null;
    setFormData({
      name: product?.name || '', slug: product?.slug || '',
      description: product?.description || '', shortDescription: product?.shortDescription || '',
      price: product?.price?.toString() || '', costPrice: product?.costPrice?.toString() || '',
      originalPrice: product?.originalPrice?.toString() || '',
      stock: product?.stock?.toString() || '', sku: product?.sku || '',
      categorySlug: product?.categorySlug || categoryList[0]?.slug || '',
      weight: product?.weight || '', brand: product?.brand || '',
      isFeatured: product?.isFeatured || false, isTrending: product?.isTrending || false,
      isBestSeller: product?.isBestSeller || false, isNewArrival: product?.isNewArrival || false,
      isFlashSale: product?.isFlashSale || false,
      soldBase: product?.soldBase ? String(product.soldBase) : '', showStockBadge: !!product?.showStockBadge, inlineCheckout: !!product?.inlineCheckout,
    });
    setShowForm(true);
  };

  const queryClient = useQueryClient();
  // A second click (or Enter) while a save is in flight must not send a second request.
  const savingRef = useRef(false);

  /** The storefront keeps product data in memory for a minute; drop it after any change. */
  const refreshStorefrontProducts = () => {
    void queryClient.invalidateQueries({ queryKey: ['product'] });
    void queryClient.invalidateQueries({ queryKey: ['products'] });
  };

  const handleSave = async () => {
    if (savingRef.current) return;
    if (!formData.name.trim() || !formData.price) {
      toast.error('Name and price are required');
      return;
    }
    if (imageUploading) {
      toast.error('Save again once the images finish uploading');
      return;
    }
    if (productImages.length === 0) {
      toast.warning('No image added — a placeholder will be used', { duration: 3000 });
    }
    savingRef.current = true;
    setSaving(true);

    const safeImages = productImages.filter(img => !img.startsWith('data:'));
    if (safeImages.length < productImages.length) {
      toast.warning('Some images did not upload to the server — they were left out', { duration: 3000 });
    }

    const finalImages = safeImages.length > 0 ? safeImages : ['/placeholder.svg'];

    const cat = categoryList.find(c => c.slug === formData.categorySlug);
    const payload = {
      name: formData.name.trim(),
      slug: formData.slug.trim() || formData.name.trim().toLowerCase().replace(/[^a-z0-9\u0980-\u09FF]+/g, '-').replace(/-+$/, ''),
      ...(descReadyRef.current ? { description: formData.description } : {}),
      shortDescription: formData.shortDescription || null,
      price: parseFloat(formData.price),
      originalPrice: formData.originalPrice ? parseFloat(formData.originalPrice) : null,
      costPrice: formData.costPrice === '' ? null : parseFloat(formData.costPrice),
      images: finalImages,
      media: mediaList,
      category: cat?.name || '',
      categorySlug: formData.categorySlug,
      categoryId: cat?.id ? Number(cat.id) : null,
      stock: parseInt(formData.stock) || 0,
      sku: formData.sku || null,
      weight: formData.weight || null,
      brand: formData.brand || null,
      isFeatured: formData.isFeatured ? 1 : 0,
      isTrending: formData.isTrending ? 1 : 0,
      isBestSeller: formData.isBestSeller ? 1 : 0,
      isNewArrival: formData.isNewArrival ? 1 : 0,
      isFlashSale: formData.isFlashSale ? 1 : 0,
      soldBase: Math.max(0, parseInt(formData.soldBase) || 0),
      showStockBadge: formData.showStockBadge ? 1 : 0,
      inlineCheckout: formData.inlineCheckout ? 1 : 0,
      variants: variantList.length > 0 ? variantList : null,
      attributes: attributeList.filter(a => a.name && a.value),
      specifications: specList.filter(s => s.key && s.value),
      faqs: faqList.filter(f => f.question.trim() && f.answer.trim()),
      boxContents: boxContentsList.map(v => v.trim()).filter(Boolean),
    };

    try {
      if (editProduct) {
        await updateProduct(Number(editProduct.id), payload);
        toast.success('Product updated');
      } else {
        await createProduct(payload);
        toast.success('Product added');
      }
      refreshStorefrontProducts();
      setShowForm(false);
      loadData();
    } catch (err) {
      if (import.meta.env.DEV) console.error('Product save error:', err);
      const msg = getErrorMessage(err) || 'Could not save';
      toast.error(msg, { duration: 8000 });
    }
    savingRef.current = false;
    setSaving(false);
  };

  const handleDelete = async (product: Product) => {
    if (!confirm(`"${product.name}" Delete this?`)) return;
    try {
      await deleteProduct(Number(product.id));
      toast.success('Product deleted');
      refreshStorefrontProducts();
      loadData();
    } catch (err) {
      toast.error(getErrorMessage(err) || 'Could not delete');
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filtered.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map(p => p.id)));
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    if (!confirm(`${selectedIds.size}  products — delete them?`)) return;
    setBulkDeleting(true);
    try {
      const ids = Array.from(selectedIds).join(',');
      await authFetch(`/api/products.php?id=${ids}`, {
        method: 'DELETE',
      });
      toast.success(`${selectedIds.size}  products deleted`);
      setSelectedIds(new Set());
      loadData();
    } catch (err) {
      toast.error(getErrorMessage(err) || 'Could not delete');
    }
    setBulkDeleting(false);
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvUploading(true);
    try {
      const text = await file.text();
      const lines = text.split('\n').filter(l => l.trim());
      if (lines.length < 2) { toast.error('The CSV file needs at least 1 product'); setCsvUploading(false); return; }
      
      const headers = lines[0].split(',').map(h => h.trim().toLowerCase());
      const nameIdx = headers.findIndex(h => h === 'name' || h === 'নাম');
      const priceIdx = headers.findIndex(h => h === 'price' || h === 'দাম');
      const stockIdx = headers.findIndex(h => h === 'stock' || h === 'স্টক');
      const catIdx = headers.findIndex(h => h === 'category' || h === 'ক্যাটাগরি');
      const descIdx = headers.findIndex(h => h === 'description' || h === 'বিবরণ');
      const skuIdx = headers.findIndex(h => h === 'sku');
      const origPriceIdx = headers.findIndex(h => h === 'original_price' || h === 'originalprice');
      const imageIdx = headers.findIndex(h => h === 'image' || h === 'ছবি');

      if (nameIdx === -1 || priceIdx === -1) {
        toast.error('The CSV needs "name" and "price" columns');
        setCsvUploading(false);
        return;
      }

      let success = 0, failed = 0;
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',').map(c => c.trim().replace(/^"|"$/g, ''));
        const name = cols[nameIdx];
        const price = parseFloat(cols[priceIdx]);
        if (!name || isNaN(price)) { failed++; continue; }

        const catName = catIdx >= 0 ? cols[catIdx] : '';
        const cat = categoryList.find(c => c.name === catName || c.slug === catName);

        try {
          await createProduct({
            name,
            slug: name.toLowerCase().replace(/[^a-z0-9\u0980-\u09FF]+/g, '-').replace(/-+$/, ''),
            price,
            originalPrice: origPriceIdx >= 0 ? (parseFloat(cols[origPriceIdx]) || null) : null,
            stock: stockIdx >= 0 ? (parseInt(cols[stockIdx]) || 0) : 0,
            category: cat?.name || catName,
            categorySlug: cat?.slug || catName.toLowerCase().replace(/\s+/g, '-'),
            description: descIdx >= 0 ? cols[descIdx] : '',
            sku: skuIdx >= 0 ? cols[skuIdx] : null,
            images: imageIdx >= 0 && cols[imageIdx] ? [cols[imageIdx]] : [],
          });
          success++;
        } catch { failed++; }
      }
      toast.success(`${success}  products uploaded${failed > 0 ? `, ${failed}  failed` : ''}`);
      loadData();
    } catch (err) {
      toast.error('Could not read the CSV: ' + (getErrorMessage(err) || ''));
    }
    setCsvUploading(false);
    if (csvInputRef.current) csvInputRef.current.value = '';
  };
  // ─── JSON Export (selected or all) ───
  const handleExportProducts = () => {
    const productsToExport = selectedIds.size > 0
      ? productList.filter(p => selectedIds.has(p.id))
      : productList;
    
    if (productsToExport.length === 0) {
      toast.error('No products to export');
      return;
    }

    const exportData = {
      exportDate: new Date().toISOString(),
      version: '1.0',
      totalProducts: productsToExport.length,
      products: productsToExport.map(p => ({
        name: p.name,
        slug: p.slug,
        description: p.description,
        shortDescription: p.shortDescription || '',
        price: p.price,
        originalPrice: p.originalPrice || null,
        images: p.images || [],
        media: p.media || [],
        category: p.category,
        categorySlug: p.categorySlug,
        variants: p.variants || [],
        attributes: p.attributes || [],
        stock: p.stock,
        sku: p.sku || '',
        weight: p.weight || '',
        brand: p.brand || '',
        isFeatured: p.isFeatured,
        isTrending: p.isTrending,
        isBestSeller: p.isBestSeller,
        isNewArrival: p.isNewArrival,
        isFlashSale: p.isFlashSale,
        flashSaleEndDate: p.flashSaleEndDate || null,
        tags: p.tags || [],
        specifications: p.specifications || [],
        faqs: p.faqs || [],
        boxContents: p.boxContents || [],
        rating: p.rating,
        reviewCount: p.reviewCount,
      })),
    };

    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `products-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`${productsToExport.length}  products exported`);
  };

  // ─── JSON Import ───
  const handleJsonImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setJsonImporting(true);
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const products: Product[] = data.products || data;
      if (!Array.isArray(products) || products.length === 0) {
        toast.error('No valid product data found');
        setJsonImporting(false);
        return;
      }

      if (!confirm(`${products.length}  products — import them?`)) {
        setJsonImporting(false);
        if (jsonInputRef.current) jsonInputRef.current.value = '';
        return;
      }

      let success = 0, failed = 0;
      for (const p of products) {
        try {
          await createProduct({
            name: p.name,
            slug: p.slug || p.name.toLowerCase().replace(/[^a-z0-9\u0980-\u09FF]+/g, '-'),
            description: p.description || '',
            shortDescription: p.shortDescription || '',
            price: Number(p.price),
            originalPrice: p.originalPrice ? Number(p.originalPrice) : null,
            images: p.images || [],
            media: p.media || [],
            category: p.category || '',
            categorySlug: p.categorySlug || '',
            stock: Number(p.stock) || 0,
            sku: p.sku || null,
            weight: p.weight || null,
            brand: p.brand || null,
            isFeatured: p.isFeatured ? 1 : 0,
            isTrending: p.isTrending ? 1 : 0,
            isBestSeller: p.isBestSeller ? 1 : 0,
            isNewArrival: p.isNewArrival ? 1 : 0,
            isFlashSale: p.isFlashSale ? 1 : 0,
            variants: (p.variants?.length ?? 0) > 0 ? p.variants : null,
            attributes: p.attributes?.filter((a) => a.name && a.value) || [],
            specifications: p.specifications?.filter((s) => s.key && s.value) || [],
            faqs: p.faqs?.filter((f) => f.question?.trim() && f.answer?.trim()) || [],
            boxContents: p.boxContents?.map((v) => v.trim()).filter(Boolean) || [],
          });
          success++;
        } catch {
          failed++;
        }
      }
      toast.success(`${success}  products imported${failed > 0 ? `, ${failed}  failed` : ''}`);
      loadData();
    } catch (err) {
      toast.error('Could not read the JSON file: ' + (getErrorMessage(err) || ''));
    }
    setJsonImporting(false);
    if (jsonInputRef.current) jsonInputRef.current.value = '';
  };

  const addVideo = () => {
    const url = newVideoUrl.trim();
    if (!url) return;
    // Parsed against an allowlist and stored canonically (the server re-checks
    // and rebuilds it); what the admin pasted is never rendered as-is.
    const item = mediaFromUrl(url);
    if (!item) {
      setVideoError('This link is not accepted. Use a YouTube (youtube.com/watch?v=…, youtu.be/…, Shorts, embed or live), Vimeo or MP4 link.');
      return;
    }
    if (mediaList.some(m => mediaKey(m) === mediaKey(item))) {
      setVideoError('This video is already added.');
      return;
    }
    setMediaList(prev => [...prev, item]);
    setNewVideoUrl('');
    setVideoError('');
  };

  const handleMp4FileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      setVideoError('Upload video files only (.mp4, .webm)');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setVideoError('Video files cannot be over 50MB');
      return;
    }
    setVideoError('');
    setImageUploading(true);
    try {
      const uploaded = await uploadImage(file);
      setMediaList(prev => [...prev, { type: 'mp4', url: uploaded.url }]);
      toast.success('Video uploaded');
    } catch (err) {
      setVideoError('Video upload failed: ' + (getErrorMessage(err) || ''));
    }
    setImageUploading(false);
    e.target.value = '';
  };

  const removeMedia = (index: number) => {
    setMediaList(prev => prev.filter((_, i) => i !== index));
  };

  const updateField = (field: string, value: unknown) => {
    setFormData(prev => ({ ...prev, [field]: value }) as typeof prev);
  };

  const addProductImage = async (result: { blob: Blob; fileName: string; dataUrl: string }) => {
    setImageUploading(true);
    try {
      const url = await serverUploadImage(result.blob, result.fileName);
      setProductImages(prev => [...prev, url]);
      toast.success('Image uploaded');
    } catch {
      toast.error('Image upload to the server failed — check the server configuration', { duration: 5000 });
    } finally {
      setImageUploading(false);
    }
  };

  /** The thumbnail is images[0]; replacing it keeps the gallery as it is. */
  const setThumbnail = async (result: { blob: Blob; fileName: string; dataUrl: string }) => {
    setImageUploading(true);
    try {
      const url = await serverUploadImage(result.blob, result.fileName);
      setProductImages(prev => [url, ...prev.slice(1)]);
      toast.success('Thumbnail uploaded');
    } catch {
      toast.error('Image upload to the server failed — check the server configuration', { duration: 5000 });
    } finally {
      setImageUploading(false);
    }
  };

  const removeProductImage = (idx: number) => {
    setProductImages(prev => prev.filter((_, i) => i !== idx));
  };

  const moveImage = (idx: number, direction: -1 | 1) => {
    setProductImages(prev => {
      const next = [...prev];
      const targetIdx = idx + direction;
      if (targetIdx < 0 || targetIdx >= next.length) return prev;
      [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
      return next;
    });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    );
  }

  const formTabs = [
    { id: 'basic' as const, label: 'Basic Info', icon: Package },
    { id: 'media' as const, label: `Media (${productImages.length})`, icon: Video },
    { id: 'variants' as const, label: `Variants (${variantList.length})`, icon: Palette },
    { id: 'attributes' as const, label: `Attributes (${attributeList.length + specList.length})`, icon: Tag },
  ];

  return (
    <div className="space-y-5">
      <ApiDebugPanel />
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="!mb-0">Products ({productList.length})</h2>
        <div className="flex items-center gap-2 flex-wrap">
          <input ref={csvInputRef} type="file" accept=".csv" onChange={handleCsvUpload} className="hidden" />
          <input ref={jsonInputRef} type="file" accept=".json" onChange={handleJsonImport} className="hidden" />
          <Button size="sm" variant="outline" onClick={() => jsonInputRef.current?.click()} disabled={jsonImporting} className="inline-flex items-center gap-1.5">
            {jsonImporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />} Import
          </Button>
          <Button size="sm" variant="outline" onClick={handleExportProducts} className="inline-flex items-center gap-1.5">
            <Download className="w-3.5 h-3.5" /> Export{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
          </Button>
          <Button size="sm" variant="outline" onClick={() => csvInputRef.current?.click()} disabled={csvUploading} className="inline-flex items-center gap-1.5">
            {csvUploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />} CSV
          </Button>
          <Button size="sm" onClick={() => openForm(null)} className="inline-flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5 shrink-0" /> Add Product
          </Button>
        </div>
      </div>

      {selectedIds.size > 0 && (
        <div className="flex items-center gap-3 bg-primary/5 border border-primary/20 rounded-xl px-4 py-2.5 flex-wrap">
          <span className="text-sm font-medium">{selectedIds.size}  selected</span>
          <Button size="sm" variant="outline" onClick={handleExportProducts} className="h-8 gap-1.5">
            <Download className="w-3.5 h-3.5" /> Export
          </Button>
          <Button size="sm" variant="destructive" onClick={handleBulkDelete} disabled={bulkDeleting} className="h-8 gap-1.5">
            {bulkDeleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />} Delete all
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())} className="h-8 text-xs">Cancel</Button>
        </div>
      )}

      <div className="flex gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <label htmlFor="product-search" className="sr-only">Search products</label>
          <input id="product-search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search products..."
            className="w-full pl-9 pr-3 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all" />
        </div>
        <select value={catFilter} onChange={e => setCatFilter(e.target.value)}
          aria-label="Filter by category"
          className="px-3 py-2.5 text-sm border rounded-lg bg-card">
          <option value="">All Categories</option>
          {categoryList.map(c => <option key={c.slug} value={c.slug}>{c.name}</option>)}
        </select>
        <select value={sortOrder} onChange={e => setSortOrder(e.target.value as 'newest' | 'oldest' | 'price-asc' | 'price-desc')}
          aria-label="Sort order"
          className="px-3 py-2.5 text-sm border rounded-lg bg-card">
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="price-asc">Price low → high</option>
          <option value="price-desc">Price high → low</option>
        </select>
      </div>

      {/* Desktop table */}
      <div className="hidden md:block bg-card border rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-secondary/30">
              <th className="px-3 py-3 w-10">
                <button type="button" onClick={toggleSelectAll} aria-label="Select all products" aria-pressed={selectedIds.size === filtered.length && filtered.length > 0} className="p-1">
                  {selectedIds.size === filtered.length && filtered.length > 0
                    ? <CheckSquare className="w-4 h-4 text-primary" />
                    : <Square className="w-4 h-4 text-muted-foreground" />}
                </button>
              </th>
              <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Image</th>
              <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Name</th>
              <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Category</th>
              <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Price</th>
              <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Stock</th>
              <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Variants</th>
              <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Status</th>
              <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(p => {
              const variantCount = (p.variants ?? []).length;
              const attrCount = (p.attributes ?? []).length;
              const imgCount = (p.images ?? []).length;
              return (
                <tr key={p.id} className={`border-b last:border-0 hover:bg-secondary/20 transition-colors ${selectedIds.has(p.id) ? 'bg-primary/5' : ''}`}>
                  <td className="px-3 py-2">
                    <button type="button" onClick={() => toggleSelect(p.id)} aria-label={`${p.name} Select`} className="inline-flex h-6 w-6 items-center justify-center">
                      {selectedIds.has(p.id) ? <CheckSquare className="w-4 h-4 text-primary" /> : <Square className="w-4 h-4 text-muted-foreground" />}
                    </button>
                  </td>
                  <td className="px-4 py-2">
                    <div className="relative">
                      <img src={p.images[0] || '/placeholder.svg'} alt={p.name} className="w-10 h-10 rounded object-cover" />
                      {imgCount > 1 && (
                        <span className="absolute -top-1 -right-1 bg-primary text-primary-foreground text-[8px] font-bold w-4 h-4 rounded-full flex items-center justify-center">
                          {imgCount}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    <p className="font-medium truncate max-w-[200px]">{p.name}</p>
                    <p className="text-[11px] text-muted-foreground">{p.sku || '-'}</p>
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">{p.category}</td>
                  <td className="px-4 py-2">
                    <span className="font-medium">৳{p.price.toLocaleString()}</span>
                    {p.originalPrice && <span className="text-xs text-muted-foreground line-through ml-1">৳{p.originalPrice.toLocaleString()}</span>}
                  </td>
                  <td className="px-4 py-2">
                    <span className={`text-xs font-medium ${p.stock === 0 ? 'text-destructive' : p.stock < 5 ? 'text-amber-600' : 'text-emerald-600'}`}>
                      {p.stock}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex gap-1">
                      {variantCount > 0 && (
                        <span className="px-1.5 py-0.5 bg-violet-50 text-violet-700 text-[10px] rounded">{variantCount} var</span>
                      )}
                      {attrCount > 0 && (
                        <span className="px-1.5 py-0.5 bg-cyan-50 text-cyan-700 text-[10px] rounded">{attrCount} attr</span>
                      )}
                      {variantCount === 0 && attrCount === 0 && <span className="text-xs text-muted-foreground">—</span>}
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex gap-1 flex-wrap">
                      {p.isFeatured && <span className="px-1.5 py-0.5 bg-blue-50 text-blue-700 text-[10px] rounded">Featured</span>}
                      {p.isFlashSale && <span className="px-1.5 py-0.5 bg-red-50 text-red-700 text-[10px] rounded">Flash</span>}
                      {p.isNewArrival && <span className="px-1.5 py-0.5 bg-emerald-50 text-emerald-700 text-[10px] rounded">New</span>}
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex gap-1">
                      <button type="button" onClick={() => openForm(p)} aria-label={`${p.name} Edit`} className="p-1.5 rounded hover:bg-secondary"><Edit2 className="w-3.5 h-3.5" aria-hidden="true" /></button>
                      <button type="button" onClick={() => handleDelete(p)} aria-label={`${p.name} Delete`} className="p-1.5 rounded hover:bg-destructive/10 text-destructive"><Trash2 className="w-3.5 h-3.5" aria-hidden="true" /></button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {filtered.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">No products found</p>}
      </div>

      {/* Mobile card layout */}
      <div className="md:hidden space-y-2.5">
        {filtered.map(p => (
          <div key={p.id} className={`bg-card border rounded-xl p-3 ${selectedIds.has(p.id) ? 'border-primary/40 bg-primary/5' : ''}`}>
            <div className="flex gap-3">
              <button type="button" onClick={() => toggleSelect(p.id)} aria-label={`${p.name} Select`} className="-m-1 inline-flex h-6 w-6 shrink-0 self-start items-center justify-center">
                {selectedIds.has(p.id) ? <CheckSquare className="w-4 h-4 text-primary" /> : <Square className="w-4 h-4 text-muted-foreground" />}
              </button>
              <img src={p.images[0] || '/placeholder.svg'} alt={p.name} className="w-14 h-14 rounded-lg object-cover shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="font-medium text-sm truncate">{p.name}</p>
                <p className="text-xs text-muted-foreground">{p.category} {p.sku ? `• ${p.sku}` : ''}</p>
                <div className="flex items-center gap-2 mt-1">
                  <span className="font-semibold text-sm">৳{p.price.toLocaleString()}</span>
                  {p.originalPrice && <span className="text-[11px] text-muted-foreground line-through">৳{p.originalPrice.toLocaleString()}</span>}
                  <span className={`text-[11px] font-medium ml-auto ${p.stock === 0 ? 'text-destructive' : p.stock < 5 ? 'text-amber-600' : 'text-emerald-600'}`}>
                    Stock: {p.stock}
                  </span>
                </div>
                <div className="flex gap-1 mt-1.5 flex-wrap">
                  {p.isFeatured && <span className="px-1.5 py-0.5 bg-blue-50 text-blue-700 text-[9px] rounded">Featured</span>}
                  {p.isTrending && <span className="px-1.5 py-0.5 bg-orange-50 text-orange-700 text-[9px] rounded">Trending</span>}
                  {p.isBestSeller && <span className="px-1.5 py-0.5 bg-amber-50 text-amber-700 text-[9px] rounded">Best Seller</span>}
                  {p.isNewArrival && <span className="px-1.5 py-0.5 bg-emerald-50 text-emerald-700 text-[9px] rounded">New</span>}
                  {p.isFlashSale && <span className="px-1.5 py-0.5 bg-red-50 text-red-700 text-[9px] rounded">Flash</span>}
                </div>
              </div>
            </div>
            <div className="flex gap-2 mt-2.5 pt-2.5 border-t">
              <Button size="sm" variant="outline" className="flex-1 h-9 text-xs gap-1.5" onClick={() => openForm(p)}>
                <Edit2 className="w-3.5 h-3.5" /> Edit
              </Button>
              <Button size="sm" variant="destructive" className="flex-1 h-9 text-xs gap-1.5" onClick={() => handleDelete(p)}>
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </Button>
            </div>
          </div>
        ))}
        {filtered.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">No products found</p>}
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center">
          <div className="absolute inset-0 bg-foreground/50 backdrop-blur-sm" onClick={() => setShowForm(false)} />
          <div className="relative bg-card rounded-t-2xl md:rounded-2xl w-full max-w-3xl max-h-[95dvh] md:max-h-[90vh] overflow-y-auto md:m-4 shadow-xl">
            <div className="sticky top-0 bg-card z-10 border-b px-6 pt-5 pb-0 rounded-t-2xl">
              <div className="flex items-center justify-between mb-4">
                <h3 className="!mb-0">{editProduct ? 'Edit Product' : 'Add Product'}</h3>
                <button onClick={() => setShowForm(false)} className="p-1.5 rounded-lg hover:bg-secondary transition-colors"><X className="w-4 h-4" /></button>
              </div>
              <div className="flex gap-0 overflow-x-auto">
                {formTabs.map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => setActiveFormTab(tab.id)}
                    className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium border-b-2 transition-colors shrink-0 ${
                      activeFormTab === tab.id ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <tab.icon className="w-3.5 h-3.5" />
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-6 space-y-4">
              {activeFormTab === 'basic' && (
                <>
                  <div className="grid md:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="prod-name" className="text-xs font-medium mb-1.5 block text-muted-foreground">Name *</label>
                      <input id="prod-name" value={formData.name} onChange={e => updateField('name', e.target.value)} className="w-full px-3.5 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all" placeholder="Product name" />
                    </div>
                    <div>
                      <label htmlFor="prod-slug" className="text-xs font-medium mb-1.5 block text-muted-foreground">Slug</label>
                      <input id="prod-slug" value={formData.slug} onChange={e => updateField('slug', e.target.value)} className="w-full px-3.5 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all" placeholder="product-slug" />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="prod-short-desc" className="text-xs font-medium mb-1.5 block text-muted-foreground">Short Description</label>
                    <input id="prod-short-desc" value={formData.shortDescription} onChange={e => updateField('shortDescription', e.target.value)} className="w-full px-3.5 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all" placeholder="One line summary" />
                  </div>
                  <div>
                    <label htmlFor="prod-desc" className="text-xs font-medium mb-1.5 block text-muted-foreground">Description</label>
                    <textarea id="prod-desc" value={formData.description} disabled={descLoading} placeholder={descLoading ? 'Loading description…' : undefined} onChange={e => updateField('description', e.target.value)} rows={4} className="w-full px-3.5 py-2.5 text-sm border rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all" />
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                    <div>
                      <label htmlFor="prod-price" className="text-xs font-medium mb-1.5 block text-muted-foreground">Price (৳) *</label>
                      <input id="prod-price" type="number" value={formData.price} onChange={e => updateField('price', e.target.value)} className="w-full px-3.5 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all" />
                    </div>
                    <div>
                      <label htmlFor="prod-cost-price" className="text-xs font-medium mb-1.5 block text-muted-foreground">
                        Cost price
                      </label>
                      <input id="prod-cost-price" type="number" step="0.01" min="0" value={formData.costPrice}
                        onChange={e => updateField('costPrice', e.target.value)}
                        placeholder="for profit reports"
                        title="What you pay for this product. Leave it empty and its orders are left out of profit reports."
                        className="w-full px-3.5 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all" />
                    </div>
                    <div>
                      <label htmlFor="prod-orig-price" className="text-xs font-medium mb-1.5 block text-muted-foreground">Original Price</label>
                      <input id="prod-orig-price" type="number" value={formData.originalPrice} onChange={e => updateField('originalPrice', e.target.value)} className="w-full px-3.5 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all" />
                    </div>
                    <div>
                      <label htmlFor="prod-stock" className="text-xs font-medium mb-1.5 block text-muted-foreground">Stock</label>
                      <input id="prod-stock" type="number" value={formData.stock} onChange={e => updateField('stock', e.target.value)} className="w-full px-3.5 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all" />
                    </div>
                    <div>
                      <label htmlFor="prod-sku" className="text-xs font-medium mb-1.5 block text-muted-foreground">SKU</label>
                      <input id="prod-sku" value={formData.sku} onChange={e => updateField('sku', e.target.value)} className="w-full px-3.5 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all" placeholder="SKU-001" />
                    </div>
                  </div>
                  <div className="grid md:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor="prod-category" className="text-xs font-medium mb-1.5 block text-muted-foreground">Category</label>
                      <select id="prod-category" value={formData.categorySlug} onChange={e => updateField('categorySlug', e.target.value)} className="w-full px-3.5 py-2.5 text-sm border rounded-lg bg-card focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all">
                        {categoryList.map(c => <option key={c.slug} value={c.slug}>{c.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="prod-brand" className="text-xs font-medium mb-1.5 block text-muted-foreground">Brand</label>
                      <input id="prod-brand" value={formData.brand} onChange={e => updateField('brand', e.target.value)} className="w-full px-3.5 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all" placeholder="Brand name" />
                    </div>
                    <div>
                      <label htmlFor="prod-weight" className="text-xs font-medium mb-1.5 block text-muted-foreground">Weight</label>
                      <input id="prod-weight" value={formData.weight} onChange={e => updateField('weight', e.target.value)} className="w-full px-3.5 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all" placeholder="250g, 1kg..." />
                    </div>
                  </div>
                  <div className="grid gap-3 border-t pt-4 md:grid-cols-3">
                    <div>
                      <label htmlFor="prod-sold-base" className="text-xs font-medium mb-1.5 block text-muted-foreground">Sold count to display (starting number)</label>
                      <input id="prod-sold-base" type="number" min="0" value={formData.soldBase} onChange={e => updateField('soldBase', e.target.value)} placeholder="e.g. 120" className="w-full px-3.5 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all" />
                      <p className="mt-1 text-[11px] text-muted-foreground">Your earlier/offline sales; real orders from this shop are added on top{editProduct?.soldCount ? ` (shows ${editProduct.soldCount} sold now)` : ''}.</p>
                    </div>
                    <label className="flex items-start gap-2 pt-6 text-sm cursor-pointer">
                      <input type="checkbox" checked={formData.showStockBadge} onChange={e => updateField('showStockBadge', e.target.checked)} className="mt-0.5 rounded accent-primary w-4 h-4" />
                      <span>Stock badge on cards<span className="block text-[11px] text-muted-foreground">"In stock: N pcs" on homepage and shop cards</span></span>
                    </label>
                    <label className="flex items-start gap-2 pt-6 text-sm cursor-pointer">
                      <input type="checkbox" checked={formData.inlineCheckout} onChange={e => updateField('inlineCheckout', e.target.checked)} className="mt-0.5 rounded accent-primary w-4 h-4" />
                      <span>Checkout form on product page<span className="block text-[11px] text-muted-foreground">Buy Now scrolls to an order form at the bottom of the page (landing-page style)</span></span>
                    </label>
                  </div>
                  <div className="space-y-2 pt-3">
                    <p className="text-xs font-medium text-muted-foreground">Show on homepage — each tick places this product in the matching section:</p>
                    {([
                      ['isFeatured', 'Featured', 'featured'],
                      ['isTrending', 'Trending', 'trending'],
                      ['isBestSeller', 'Best Seller', 'bestSeller'],
                      ['isNewArrival', 'New Arrival', 'newArrival'],
                      ['isFlashSale', 'Flash Sale', 'flashSale'],
                    ] as const).map(([key, label, filter]) => {
                      const targets = homeSections.filter(s => s.visible && !s.categorySlug && s.filter === filter).map(s => s.title);
                      if (filter === 'flashSale') targets.unshift('Flash Sale block (needs a live end date in Content → Flash Sale)');
                      return (
                        <label key={key} className="flex items-start gap-2 text-sm cursor-pointer">
                          <input type="checkbox" checked={formData[key]} onChange={e => updateField(key, e.target.checked)} className="mt-0.5 rounded accent-primary w-4 h-4" />
                          <span>
                            {label}
                            <span className={`block text-[11px] ${targets.length ? 'text-muted-foreground' : 'text-amber-600'}`}>
                              {targets.length ? `→ ${targets.join(', ')}` : '→ no homepage section uses this yet — add one in Content → Sections'}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </>
              )}

              {activeFormTab === 'media' && (
                <>
                  <div className="border rounded-xl p-4 space-y-3 bg-secondary/20">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <ImagePlus className="w-4 h-4 text-primary" />
                        <label className="text-sm font-medium">Thumbnail (main image)</label>
                      </div>
                      <span className="text-[10px] text-muted-foreground">Shown on cards, the homepage and as the first gallery photo</span>
                    </div>

                    <div className="flex items-start gap-3">
                      <div className="relative w-24 h-30 shrink-0 rounded-lg overflow-hidden border bg-secondary" style={{ height: '7.5rem' }}>
                        {productImages[0]
                          ? <img src={productImages[0]} alt="Thumbnail" className="w-full h-full object-cover" />
                          : <div className="flex h-full items-center justify-center text-[10px] text-muted-foreground">No thumbnail</div>}
                      </div>
                      <div className="flex-1 space-y-2">
                        <ImageUpload
                          compact
                          value=""
                          onUpload={setThumbnail}
                          onClear={() => {}}
                          optimizeOptions={{ maxWidth: 1200, maxHeight: 1500, targetRatioW: 4, targetRatioH: 5, maxSizeMB: 1, quality: 0.92 }}
                          label={productImages[0] ? 'Replace thumbnail' : 'Upload thumbnail'}
                        />
                        {productImages[0] && (
                          <button type="button" onClick={() => removeProductImage(0)} className="text-xs text-destructive hover:underline">Remove thumbnail</button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="border rounded-xl p-4 space-y-3 bg-secondary/20">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <ImagePlus className="w-4 h-4 text-primary" />
                        <label className="text-sm font-medium">Gallery images ({Math.max(0, productImages.length - 1)})</label>
                      </div>
                      <span className="text-[10px] text-muted-foreground">Extra photos on the product page, in this order</span>
                    </div>

                    {productImages.length > 1 && (
                      <div className="flex flex-wrap gap-2">
                        {productImages.map((img, idx) => idx === 0 ? null : (
                          <div key={idx} className="relative group w-20 h-24 rounded-lg overflow-hidden border bg-secondary">
                            <img src={img} alt={`Gallery ${idx}`} className="w-full h-full object-cover" />
                            <div className="absolute inset-0 bg-foreground/0 group-hover:bg-foreground/30 transition-colors flex items-center justify-center gap-1 opacity-0 group-hover:opacity-100">
                              {idx > 1 && (
                                <button onClick={() => moveImage(idx, -1)} className="w-5 h-5 bg-background/90 rounded flex items-center justify-center text-[10px]">←</button>
                              )}
                              {idx < productImages.length - 1 && (
                                <button onClick={() => moveImage(idx, 1)} className="w-5 h-5 bg-background/90 rounded flex items-center justify-center text-[10px]">→</button>
                              )}
                              <button onClick={() => removeProductImage(idx)} className="w-5 h-5 bg-destructive text-destructive-foreground rounded flex items-center justify-center">
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <ImageUpload
                      compact
                      value=""
                      onUpload={addProductImage}
                      onClear={() => {}}
                      optimizeOptions={{ maxWidth: 1200, maxHeight: 1500, targetRatioW: 4, targetRatioH: 5, maxSizeMB: 1, quality: 0.92 }}
                      label={productImages[0] ? 'Add gallery image' : 'Add gallery image (upload a thumbnail first)'}
                    />

                    {imageUploading && (
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Uploading...
                      </div>
                    )}
                  </div>

                  {variantList.some(v => v.color) && (
                    <div className="bg-primary/5 border border-primary/20 rounded-xl p-3">
                      <p className="text-xs text-muted-foreground">
                        💡 <strong>Variant Images:</strong> To set a separate image for each colour variant, go to the "Variants" tab.
                        Customers see that variant’s image when they pick the colour.
                      </p>
                    </div>
                  )}

                  <div className="border rounded-xl p-4 space-y-3 bg-secondary/20">
                    <div className="flex items-center gap-2">
                      <Video className="w-4 h-4 text-primary" />
                      <label className="text-sm font-medium">Videos / Media</label>
                    </div>

                    {mediaList.filter(m => m.type !== 'image').length > 0 && (
                      <ul className="flex flex-wrap gap-3" aria-label="Added videos">
                        {mediaList.filter(m => m.type !== 'image').map((m) => (
                          <li key={mediaKey(m)} className="flex flex-col items-start gap-1.5">
                            <div className="w-24 h-16 border rounded-lg overflow-hidden bg-secondary">
                              <MediaThumbnail media={m} />
                            </div>
                            {/* Always visible: the old hover-only 16px button could not be
                                reached on a phone or with the keyboard. */}
                            <button
                              type="button"
                              onClick={() => removeMedia(mediaList.indexOf(m))}
                              aria-label={`Remove video: ${m.url}`}
                              className="inline-flex min-h-9 items-center gap-1 rounded-md border border-destructive/40 px-2.5 text-xs font-medium text-destructive hover:bg-destructive/10"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" /> Remove
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="text-[11px] text-muted-foreground">
                      After saving, the video shows next to the images on the product page as “Product video”. Remove it and save to take it off the page.
                    </p>

                    <div className="flex gap-2 flex-wrap">
                      <div className="relative flex-1 min-w-[180px]">
                        <Link className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                        <input
                          value={newVideoUrl}
                          onChange={e => { setNewVideoUrl(e.target.value); setVideoError(''); }}
                          placeholder="YouTube, Vimeo, or MP4 URL..."
                          aria-label="Video URL"
                          className="w-full pl-8 pr-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary"
                          onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), addVideo())}
                        />
                      </div>
                      <Button type="button" size="sm" variant="outline" onClick={addVideo} className="shrink-0">
                        <Plus className="w-3.5 h-3.5 mr-1" /> Add URL
                      </Button>
                    </div>

                    <div className="flex items-center gap-3">
                      <input ref={mp4InputRef} type="file" accept="video/mp4,video/webm,video/*" onChange={handleMp4FileUpload} className="hidden" />
                      <Button type="button" size="sm" variant="outline" onClick={() => mp4InputRef.current?.click()} disabled={imageUploading} className="gap-1.5">
                        {imageUploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                        Upload MP4 file
                      </Button>
                      <span className="text-[10px] text-muted-foreground">Up to 50MB</span>
                    </div>

                    {videoError && <p className="text-xs text-destructive">{videoError}</p>}

                    <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1"><Youtube className="w-3 h-3 shrink-0" /> YouTube</span>
                      <span className="inline-flex items-center gap-1"><Film className="w-3 h-3 shrink-0" /> Vimeo</span>
                      <span className="inline-flex items-center gap-1"><Video className="w-3 h-3 shrink-0" /> MP4 Direct / Upload</span>
                    </div>
                  </div>
                </>
              )}

              {activeFormTab === 'variants' && (
                <VariantEditor variants={variantList} onChange={setVariantList} />
              )}

              {activeFormTab === 'attributes' && (
                <>
                  <AttributeEditor attributes={attributeList} onChange={setAttributeList} />
                  <SpecEditor specs={specList} onChange={setSpecList} />
                  <BoxContentsEditor items={boxContentsList} onChange={setBoxContentsList} />
                  <FaqEditor faqs={faqList} onChange={setFaqList} />
                </>
              )}

              <div className="flex gap-2.5 pt-4 border-t">
                <Button className="flex-1 h-10" onClick={handleSave} disabled={saving || imageUploading}>
                  {(saving || imageUploading) && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
                  {imageUploading ? 'Uploading Image...' : editProduct ? 'Update Product' : 'Add Product'}
                </Button>
                <Button variant="outline" className="h-10" onClick={() => setShowForm(false)}>Cancel</Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
