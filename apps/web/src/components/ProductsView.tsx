import {
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  ExternalLink,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import type { SupportedLanguage } from '@askmink/shared';
import { apiRequest } from '@/lib/api';
import { useCachedQuery } from '@/lib/query-cache';
import { isSafeHttpUrl } from '@/components/SafeMarkdown';
import {
  NoticeBanner,
  SortableTableHead,
  TableFilteredEmpty,
  TableScrollRegion,
  TableSearchToolbar,
  VIEW_LOCALES,
  formatTimestamp,
  type SortDir,
} from '@/components/DataTableControls';
import {
  Alert,
  AlertDescription,
} from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import {
  Button,
  buttonVariants,
} from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  BackgroundSyncIndicator,
  Skeleton,
  TableRowsSkeleton,
} from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableCell,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';

type ProductSortField = 'createdAt' | 'name' | 'price' | 'status';

export function ProductsView({
  agent,
  lang = 'en',
  t,
}: {
  agent: any;
  lang?: SupportedLanguage;
  t?: Record<string, string>;
}) {
  const locale = VIEW_LOCALES[lang] || 'en-US';
  const {
    data: productsData,
    isLoading: loading,
    isValidating,
    refresh,
    setData,
  } = useCachedQuery<{ items: any[] }>(`agents/${agent.id}/products`, () =>
    apiRequest<{ items: any[] }>(`/api/agents/${agent.id}/products`)
  );
  const items = productsData?.items || [];

  // Create Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [priceLabel, setPriceLabel] = useState('');
  const [checkoutUrl, setCheckoutUrl] = useState('');

  // Edit Modal state
  const [editingProduct, setEditingProduct] = useState<any | null>(null);
  const [editName, setEditName] = useState('');
  const [editPriceLabel, setEditPriceLabel] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editCheckoutUrl, setEditCheckoutUrl] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Delete Confirmation state
  const [productPendingDelete, setProductPendingDelete] = useState<any | null>(null);
  const [deletingProduct, setDeletingProduct] = useState(false);

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Search, filter & sort state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [sortField, setSortField] = useState<ProductSortField>('createdAt');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  useEffect(() => {
    setNotice(null);
    setCreateOpen(false);
    setCreateError(null);
    setEditingProduct(null);
    setProductPendingDelete(null);
  }, [agent.id]);

  const collator = useMemo(
    () => new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }),
    [locale]
  );

  const hasActiveFilters = searchQuery.trim() !== '' || statusFilter !== 'all';

  function clearFilters() {
    setSearchQuery('');
    setStatusFilter('all');
  }

  function handleColumnSort(field: ProductSortField) {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  }

  const filteredAndSortedItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = items.filter((p) => {
      const isActive = p.active !== false;
      if (statusFilter === 'active' && !isActive) return false;
      if (statusFilter === 'inactive' && isActive) return false;
      if (q) {
        const match =
          String(p.name || '').toLowerCase().includes(q) ||
          String(p.description || '').toLowerCase().includes(q) ||
          String(p.priceLabel || '').toLowerCase().includes(q) ||
          String(p.checkoutUrl || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });

    const factor = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      switch (sortField) {
        case 'name':
          return factor * collator.compare(String(a.name || ''), String(b.name || ''));
        case 'price':
          return factor * collator.compare(String(a.priceLabel || ''), String(b.priceLabel || ''));
        case 'status': {
          const diff = Number(b.active !== false) - Number(a.active !== false);
          return diff !== 0 ? factor * diff : collator.compare(String(a.name || ''), String(b.name || ''));
        }
        case 'createdAt':
        default: {
          const aTime = new Date(a.createdAt || 0).getTime();
          const bTime = new Date(b.createdAt || 0).getTime();
          return factor * (aTime - bTime);
        }
      }
    });
  }, [items, searchQuery, statusFilter, sortField, sortDir, collator]);

  function openCreateModal() {
    setCreateError(null);
    setCreateOpen(true);
  }

  function openEditProduct(p: any) {
    setEditingProduct(p);
    setEditName(p.name || '');
    setEditPriceLabel(p.priceLabel || '');
    setEditDescription(p.description || '');
    setEditCheckoutUrl(p.checkoutUrl || '');
    setEditActive(p.active !== false);
    setEditError(null);
  }

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setCreateError(null);
    try {
      await apiRequest(`/api/agents/${agent.id}/products`, {
        method: 'POST',
        body: {
          name: name.trim(),
          description: description.trim(),
          priceLabel: priceLabel.trim(),
          checkoutUrl: checkoutUrl.trim(),
        },
      });
      setName('');
      setDescription('');
      setPriceLabel('');
      setCheckoutUrl('');
      setCreateOpen(false);
      setNotice({ type: 'ok', text: t?.productsCreatedMsg || 'Product card added.' });
      await refresh().catch(() => undefined);
    } catch (err) {
      setCreateError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingProduct || savingEdit) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      await apiRequest(`/api/agents/${agent.id}/products/${editingProduct.id}`, {
        method: 'PATCH',
        body: {
          name: editName.trim(),
          priceLabel: editPriceLabel.trim(),
          description: editDescription.trim(),
          checkoutUrl: editCheckoutUrl.trim(),
          active: editActive,
        },
      });
      setEditingProduct(null);
      setNotice({ type: 'ok', text: t?.productsUpdatedMsg || 'Product card updated.' });
      await refresh().catch(() => undefined);
    } catch (err) {
      setEditError((err as Error).message);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    if (!productPendingDelete || deletingProduct) return;
    const targetId = productPendingDelete.id;
    setDeletingProduct(true);
    try {
      await apiRequest(`/api/agents/${agent.id}/products/${targetId}`, {
        method: 'DELETE',
      });
      setData((prev) => ({
        items: (prev?.items || []).filter((item: any) => item.id !== targetId),
      }));
      setProductPendingDelete(null);
      setNotice({ type: 'ok', text: t?.productsDeletedMsg || 'Product card deleted.' });
      void refresh().catch(() => undefined);
    } catch (err) {
      setProductPendingDelete(null);
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setDeletingProduct(false);
    }
  }

  return (
    <div className="page-enter flex-1 overflow-y-auto sidebar-scroll p-5 lg:p-6">
      <div className="w-full space-y-5">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl font-semibold text-foreground tracking-tight">
                {t?.productsTitle || 'Products & Checkout Cards'}
              </h1>
              {loading ? (
                <Skeleton className="h-5 w-7 rounded-full" />
              ) : (
                <Badge variant="secondary" className="tabular-nums">
                  {items.length}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {t?.productsSubtitle ||
                'Create structured product cards your agent can display inline during sales chats.'}
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <BackgroundSyncIndicator active={isValidating && !loading} label={t?.syncing} />
            <Button type="button" onClick={openCreateModal}>
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{t?.productsNewBtn || 'New Product'}</span>
            </Button>
          </div>
        </div>

        <NoticeBanner
          notice={notice}
          onDismiss={() => setNotice(null)}
          dismissLabel={t?.closeNotice}
        />

        {/* Products Table Card */}
        <Card className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ShoppingBag className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
              <h2 id="products-list-heading" className="text-sm font-semibold text-foreground truncate">
                {t?.productsListTitle || 'Configured Products'}
              </h2>
              {loading ? (
                <Skeleton className="h-5 w-7 rounded-full" />
              ) : (
                <Badge variant="secondary" className="tabular-nums">
                  {hasActiveFilters
                    ? `${filteredAndSortedItems.length}/${items.length}`
                    : items.length}
                </Badge>
              )}
            </div>

            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={clearFilters}
                className="text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                <span>{t?.tableClearFilters || 'Clear filters'}</span>
              </Button>
            )}
          </div>

          {items.length > 0 && (
            <TableSearchToolbar
              searchValue={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder={
                t?.productsSearchPh || 'Search by name, description, price, or URL...'
              }
            >
              <Select
                value={statusFilter}
                onValueChange={(v) => setStatusFilter(v as 'all' | 'active' | 'inactive')}
              >
                <SelectTrigger
                  aria-label={t?.tableColStatus || 'Status'}
                  className="w-full sm:w-36 bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {t?.tableStatusFilterAll || 'All statuses'}
                  </SelectItem>
                  <SelectItem value="active">{t?.tableStatusActive || 'Active'}</SelectItem>
                  <SelectItem value="inactive">
                    {t?.tableStatusInactive || 'Inactive'}
                  </SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={`${sortField}_${sortDir}`}
                onValueChange={(value) => {
                  const [field, dir] = value.split('_') as [ProductSortField, SortDir];
                  if (field && (dir === 'asc' || dir === 'desc')) {
                    setSortField(field);
                    setSortDir(dir);
                  }
                }}
              >
                <SelectTrigger
                  aria-label={t?.tableSortLabel || 'Sort by'}
                  className="w-full sm:w-44 bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="createdAt_desc">
                    {t?.tableSortNewest || 'Newest first'}
                  </SelectItem>
                  <SelectItem value="createdAt_asc">
                    {t?.tableSortOldest || 'Oldest first'}
                  </SelectItem>
                  <SelectItem value="name_asc">{t?.tableSortNameAsc || 'Name (A–Z)'}</SelectItem>
                  <SelectItem value="name_desc">{t?.tableSortNameDesc || 'Name (Z–A)'}</SelectItem>
                  <SelectItem value="price_asc">
                    {t?.productsSortPriceAsc || 'Price (A–Z)'}
                  </SelectItem>
                </SelectContent>
              </Select>
            </TableSearchToolbar>
          )}

          {loading ? (
            <TableRowsSkeleton
              rows={4}
              columns={5}
              label={t?.productsLoading || 'Loading products...'}
            />
          ) : items.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-4">
              <EmptyState
                icon={ShoppingBag}
                title={t?.productsEmptyTitle || 'No products configured yet'}
                hint={
                  t?.productsEmptyHint ||
                  'Add your first product or plan so your agent can recommend checkout cards in chat.'
                }
                compact
              />
              <Button type="button" onClick={openCreateModal}>
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{t?.productsNewBtn || 'New Product'}</span>
              </Button>
            </div>
          ) : filteredAndSortedItems.length === 0 ? (
            <TableFilteredEmpty
              title={t?.tableFilteredEmptyTitle || 'No matching items'}
              hint={t?.tableFilteredEmptyHint || 'Try adjusting your search or filters.'}
              clearLabel={t?.tableClearFilters || 'Clear filters'}
              onClear={clearFilters}
            />
          ) : (
            <TableScrollRegion labelledBy="products-list-heading">
              <table className="w-full min-w-[700px] caption-bottom text-xs">
                <caption className="visually-hidden">
                  {t?.productsListTitle || 'Configured Products'}
                </caption>
                <thead className="[&_tr]:border-b bg-muted/40">
                  <tr className="border-b border-border">
                    <SortableTableHead
                      label={t?.productsColProduct || 'Product'}
                      active={sortField === 'name'}
                      direction={sortDir}
                      onSort={() => handleColumnSort('name')}
                      sortDescription={t?.tableSortableDesc}
                    />
                    <SortableTableHead
                      label={t?.productsColPrice || 'Price'}
                      active={sortField === 'price'}
                      direction={sortDir}
                      onSort={() => handleColumnSort('price')}
                      sortDescription={t?.tableSortableDesc}
                      className="w-32"
                    />
                    <th scope="col" className="text-muted-foreground h-9 px-3 text-left align-middle font-medium whitespace-nowrap">
                      {t?.productsColCheckout || 'Checkout URL'}
                    </th>
                    <SortableTableHead
                      label={t?.tableColStatus || 'Status'}
                      active={sortField === 'status'}
                      direction={sortDir}
                      onSort={() => handleColumnSort('status')}
                      sortDescription={t?.tableSortableDesc}
                      className="w-28"
                    />
                    <SortableTableHead
                      label={t?.tableColCreatedAt || 'Created at'}
                      active={sortField === 'createdAt'}
                      direction={sortDir}
                      onSort={() => handleColumnSort('createdAt')}
                      sortDescription={t?.tableSortableDesc}
                      className="w-40"
                    />
                    <th scope="col" className="h-9 px-3 w-20 text-right">
                      <span className="visually-hidden">{t?.tableColActions || 'Actions'}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="[&_tr:last-child]:border-0">
                  {filteredAndSortedItems.map((p) => {
                    const isActive = p.active !== false;
                    const createdTs = formatTimestamp(p.createdAt, locale);
                    return (
                      <TableRow key={p.id}>
                        <TableCell className="max-w-[280px]">
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => openEditProduct(p)}
                              title={p.name}
                              className="block max-w-full truncate font-medium text-foreground hover:underline text-left cursor-pointer"
                            >
                              {p.name}
                            </button>
                            {p.description && (
                              <p
                                title={p.description}
                                className="text-[11px] text-muted-foreground truncate mt-0.5"
                              >
                                {p.description}
                              </p>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="font-semibold tabular-nums text-foreground whitespace-nowrap">
                          {p.priceLabel}
                        </TableCell>
                        <TableCell className="max-w-[220px]">
                          {isSafeHttpUrl(p.checkoutUrl) ? (
                            <a
                              href={p.checkoutUrl.trim()}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={p.checkoutUrl}
                              className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1 max-w-full"
                            >
                              <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                              <span className="truncate">{p.checkoutUrl}</span>
                            </a>
                          ) : (
                            <span className="text-muted-foreground truncate block">
                              {p.checkoutUrl || '—'}
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={isActive ? 'success' : 'outline'} className="text-[10px]">
                            {isActive
                              ? t?.tableStatusActive || 'Active'
                              : t?.tableStatusInactive || 'Inactive'}
                          </Badge>
                        </TableCell>
                        <TableCell className="tabular-nums text-muted-foreground whitespace-nowrap">
                          {createdTs ? (
                            <time dateTime={createdTs.iso} title={createdTs.full}>
                              {createdTs.short}
                            </time>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`${t?.productsEditAria || 'Edit product'} ${p.name}`}
                              onClick={() => openEditProduct(p)}
                              className="text-muted-foreground hover:text-foreground"
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`${t?.productsDeleteAria || 'Delete product'} ${p.name}`}
                              onClick={() => setProductPendingDelete(p)}
                              className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </tbody>
              </table>
            </TableScrollRegion>
          )}
        </Card>

        {/* Create Product Modal */}
        <Dialog
          open={createOpen}
          onOpenChange={(open) => {
            if (!open && !submitting) {
              setCreateOpen(false);
              setCreateError(null);
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t?.productsAddTitle || 'New Product Card'}</DialogTitle>
              <DialogDescription>
                {t?.productsAddDesc ||
                  'Add a plan or product with pricing and a direct checkout link.'}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleCreateProduct} className="space-y-3.5">
              {createError && (
                <Alert variant="destructive">
                  <AlertDescription className="text-xs">{createError}</AlertDescription>
                </Alert>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="prod-name">
                    {t?.productsNameLabel || 'Product / Plan Name'}
                  </Label>
                  <Input
                    id="prod-name"
                    required
                    autoFocus
                    minLength={2}
                    maxLength={150}
                    placeholder={t?.productsNamePh || 'e.g. Pro Plan'}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prod-price">{t?.productsPriceLabel || 'Price label'}</Label>
                  <Input
                    id="prod-price"
                    required
                    minLength={1}
                    maxLength={60}
                    placeholder={t?.productsPricePh || 'e.g. $49/mo'}
                    value={priceLabel}
                    onChange={(e) => setPriceLabel(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prod-desc">{t?.productsDescLabel || 'Short description'}</Label>
                <Textarea
                  id="prod-desc"
                  required
                  minLength={5}
                  maxLength={1000}
                  rows={3}
                  placeholder={
                    t?.productsDescPh ||
                    'Unlimited conversations, priority support, and custom domain'
                  }
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prod-url">{t?.productsCheckoutLabel || 'Checkout URL'}</Label>
                <Input
                  id="prod-url"
                  required
                  type="url"
                  maxLength={1000}
                  placeholder={t?.productsCheckoutPh || 'https://checkout.example.com/pro'}
                  value={checkoutUrl}
                  onChange={(e) => setCheckoutUrl(e.target.value)}
                />
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateOpen(false)}
                  disabled={submitting}
                >
                  {t?.cancel || 'Cancel'}
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? (
                    <Spinner size="xs" decorative />
                  ) : (
                    <Plus className="size-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {submitting
                      ? t?.saving || 'Saving...'
                      : t?.productsAddBtn || 'Add Product Card'}
                  </span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* Edit Product Dialog */}
        <Dialog
          open={Boolean(editingProduct)}
          onOpenChange={(open) => {
            if (!open && !savingEdit) setEditingProduct(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t?.productsEditTitle || 'Edit Product Card'}</DialogTitle>
              <DialogDescription>
                {t?.productsEditDesc || 'Update the product details and checkout link.'}
              </DialogDescription>
            </DialogHeader>

            {editingProduct && (
              <form onSubmit={handleSaveEdit} className="space-y-3.5">
                {editError && (
                  <Alert variant="destructive">
                    <AlertDescription>{editError}</AlertDescription>
                  </Alert>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="prod-edit-name">
                      {t?.productsNameLabel || 'Product / Plan Name'}
                    </Label>
                    <Input
                      id="prod-edit-name"
                      required
                      minLength={2}
                      maxLength={150}
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="prod-edit-price">
                      {t?.productsPriceLabel || 'Price label'}
                    </Label>
                    <Input
                      id="prod-edit-price"
                      required
                      minLength={1}
                      maxLength={60}
                      value={editPriceLabel}
                      onChange={(e) => setEditPriceLabel(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prod-edit-desc">
                    {t?.productsDescLabel || 'Short description'}
                  </Label>
                  <Textarea
                    id="prod-edit-desc"
                    required
                    minLength={5}
                    maxLength={1000}
                    rows={3}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prod-edit-url">
                    {t?.productsCheckoutLabel || 'Checkout URL'}
                  </Label>
                  <Input
                    id="prod-edit-url"
                    required
                    type="url"
                    maxLength={1000}
                    value={editCheckoutUrl}
                    onChange={(e) => setEditCheckoutUrl(e.target.value)}
                  />
                </div>

                <div className="flex items-center gap-2 pt-0.5">
                  <Checkbox
                    id="prod-edit-active"
                    checked={editActive}
                    onCheckedChange={(checked) => setEditActive(checked === true)}
                  />
                  <Label htmlFor="prod-edit-active" className="font-normal cursor-pointer">
                    {t?.productsActiveLabel || 'Active (visible in agent recommendations)'}
                  </Label>
                </div>

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditingProduct(null)}
                    disabled={savingEdit}
                  >
                    {t?.cancel || 'Cancel'}
                  </Button>
                  <Button type="submit" disabled={savingEdit}>
                    {savingEdit && <Spinner size="xs" decorative />}
                    <span>
                      {savingEdit ? t?.saving || 'Saving...' : t?.productsSaveBtn || 'Save product'}
                    </span>
                  </Button>
                </DialogFooter>
              </form>
            )}
          </DialogContent>
        </Dialog>

        {/* Delete Product Confirmation */}
        <AlertDialog
          open={Boolean(productPendingDelete)}
          onOpenChange={(open) => {
            if (!open && !deletingProduct) setProductPendingDelete(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t?.productsDeleteTitle || 'Delete this product?'}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t?.productsDeleteDesc ||
                  'This action cannot be undone. The product card will no longer be recommended by the agent:'}{' '}
                <strong className="text-foreground">{productPendingDelete?.name}</strong>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deletingProduct}>
                {t?.cancel || 'Cancel'}
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  handleConfirmDelete();
                }}
                disabled={deletingProduct}
                className={buttonVariants({ variant: 'destructive' })}
              >
                {deletingProduct && <Spinner size="xs" decorative />}
                <span>
                  {deletingProduct
                    ? t?.deleting || 'Deleting...'
                    : t?.productsConfirmDeleteBtn || 'Yes, delete product'}
                </span>
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}

