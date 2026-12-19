"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { ErrorState, InlineError, LoadingBlock, PageHeader, errorText } from "@/components/admin/kit";
import { ProductEditor, type CatalogProduct, type CatalogVariant } from "@/components/admin/product-editor";
import { ProductList } from "@/components/admin/product-list";
import { staffFetch } from "@/lib/staff-client";
import { productModel } from "@/lib/storefront";

type Data = { products: CatalogProduct[]; variants: CatalogVariant[]; enabled: boolean; truncated: boolean; views?: Record<string, number>; viewWindowDays?: number };

function Catalog() {
  const router = useRouter();
  const pathname = usePathname();
  // ?p=<product id> or ?p=new opens the editor, so the browser's back button returns to the list.
  const open = useSearchParams().get("p");
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [nonce, setNonce] = useState(0);
  const [editorTab, setEditorTab] = useState("basics");
  const inflight = useRef<AbortController | null>(null);

  // One read for the whole screen. A newer read (or leaving the page) aborts the older one so a stale answer never lands.
  const load = useCallback(async () => {
    inflight.current?.abort();
    const controller = new AbortController();
    inflight.current = controller;
    setLoading(true);
    setLoadError("");
    try {
      const fresh = await staffFetch<Data>("/api/admin/catalog", "GET", undefined, controller.signal);
      if (!controller.signal.aborted) setData(fresh);
    } catch (e) {
      if (controller.signal.aborted) return;
      setLoadError(errorText(e, "Katalog yuklanmadi"));
    } finally {
      if (inflight.current === controller) {
        inflight.current = null;
        setLoading(false);
      }
    }
  }, []);
  useEffect(() => {
    void load();
    return () => inflight.current?.abort();
  }, [load]);
  const go = (p: string | null) => {
    setEditorTab("basics");
    router.push(p ? pathname + "?p=" + encodeURIComponent(p) : pathname);
  };

  if (!data) {
    return (
      <>
        <PageHeader title="Mahsulotlar" />
        {loadError ? <ErrorState message={loadError} onRetry={() => void load()} /> : <LoadingBlock rows={6} label="Katalog yuklanmoqda" />}
      </>
    );
  }

  const product = open && open !== "new" ? data.products.find(p => p.id === open) ?? null : null;
  if (open === "new" || product) {
    const categories = [...new Set(data.products.map(p => p.category))];
    return (
      <ProductEditor
        // A saved product comes back with a new revision: remount so the form starts from what is stored.
        key={(product ? product.id + ":" + product.revision : "new") + ":" + nonce}
        product={product}
        variants={product ? data.variants.filter(v => v.product_id === product.id) : []}
        categories={categories}
        modelsByCategory={category => [...new Set(data.products.filter(p => p.category === category).map(p => productModel(p.model, p.name)))].sort((a, b) => a.localeCompare(b))}
        enabled={data.enabled}
        initialTab={editorTab}
        onTabChange={setEditorTab}
        onBack={() => go(null)}
        // "Bekor qilish": start again from what is stored.
        onDiscard={() => setNonce(n => n + 1)}
        onSaved={async id => {
          await load();
          if (id !== open) go(id);
        }}
      />
    );
  }

  async function publish(p: CatalogProduct, published: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await staffFetch("/api/admin/catalog", "POST", { action: "updateProduct", id: p.id, revision: p.revision, name: p.name, category: p.category, description: p.description, imageUrl: p.image_url, published, optionGroups: p.option_groups });
      toast.success(published ? "Mahsulot e’lon qilindi." : "Mahsulot qoralamaga o‘tkazildi.");
    } catch (e) {
      setError(errorText(e, "Saqlanmadi"));
    } finally {
      await load();
      setBusy(false);
    }
  }
  return (
    <>
      <InlineError message={error || loadError} />
      <ProductList products={data.products} variants={data.variants} views={data.views} viewWindowDays={data.viewWindowDays} truncated={data.truncated} enabled={data.enabled} busy={busy} loading={loading} onRefresh={() => void load()} onOpen={id => go(id)} onCreate={() => go("new")} onPublish={(p, published) => void publish(p, published)} />
    </>
  );
}

export default function CatalogAdmin() {
  return (
    <Suspense fallback={<LoadingBlock rows={6} label="Katalog yuklanmoqda" />}>
      <Catalog />
    </Suspense>
  );
}
