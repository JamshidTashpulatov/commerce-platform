"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLinkIcon } from "lucide-react";
import { toast } from "sonner";
import { BannerVideoUpload } from "@/components/admin/banner-video-upload";
import { CatalogImageUpload } from "@/components/admin/catalog-image-upload";
import { FormActions, FormRow, FormSection, FormSections } from "@/components/admin/form-layout";
import { Disclosure, ErrorState, InlineError, LoadingBlock, Notice, PageHeader, RefreshButton, SubmitButton, TextField, errorText, formatStamp } from "@/components/admin/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { staffFetch } from "@/lib/staff-client";
import { Choice, Segmented, type ChoiceOption } from "@/components/admin/choice";

type Form = { eyebrow: string; title: string; subtitle: string; imageUrl: string; videoUrl: string; primaryLabel: string; primaryHref: string; secondaryLabel: string; secondaryHref: string; published: boolean };
type Saved = Omit<Form, "imageUrl" | "videoUrl"> & { imageUrl: string | null; videoUrl: string | null; revision: number; updatedAt: string };
type Link = { value: string; label: string; group: string };
type Data = { banner: Saved | null; links: Link[]; enabled: boolean };
const savedForm = (d: Data): Form => (d.banner ? { eyebrow: d.banner.eyebrow, title: d.banner.title, subtitle: d.banner.subtitle, imageUrl: d.banner.imageUrl ?? "", videoUrl: d.banner.videoUrl ?? "", primaryLabel: d.banner.primaryLabel, primaryHref: d.banner.primaryHref, secondaryLabel: d.banner.secondaryLabel, secondaryHref: d.banner.secondaryHref, published: d.banner.published } : empty);
const empty: Form = { eyebrow: "", title: "", subtitle: "", imageUrl: "", videoUrl: "", primaryLabel: "", primaryHref: "", secondaryLabel: "", secondaryHref: "", published: false };

/** The site's pages for a button, plus a saved link that no longer exists, so the editor sees it and replaces it. */
function linkOptions(links: Link[], current: string): ChoiceOption[] {
  const options: ChoiceOption[] = [{ value: "", label: "Havolasiz", group: "Sahifalar" }, ...links];
  if (current && !links.some(l => l.value === current)) options.push({ value: current, label: `${current} (topilmadi)`, group: "Eski havola", disabled: true });
  return options;
}

export default function BannerAdmin() {
  const [data, setData] = useState<Data | null>(null);
  const [form, setForm] = useState<Form>(empty);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [tried, setTried] = useState(false);
  const pending = useRef(false);

  const inflight = useRef<AbortController | null>(null);
  // A newer read (or leaving the page) aborts the older one, so a stale answer never lands.
  const load = useCallback(async () => {
    inflight.current?.abort();
    const controller = new AbortController();
    inflight.current = controller;
    setLoading(true);
    setLoadError("");
    try {
      const fresh = await staffFetch<Data>("/api/admin/banner", "GET", undefined, controller.signal);
      if (!controller.signal.aborted) {
        setData(fresh);
        setForm(savedForm(fresh));
      }
    } catch (e) {
      if (!controller.signal.aborted) setLoadError(errorText(e, "Banner yuklanmadi"));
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

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm(f => ({ ...f, [key]: value }));
  const locked = busy || uploading;

  async function save() {
    if (!data?.enabled || pending.current) return;
    if (!form.title.trim()) {
      setTried(true);
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await staffFetch("/api/admin/banner", "POST", { ...form, imageUrl: form.imageUrl.trim() || null, videoUrl: form.videoUrl || null, revision: data.banner?.revision ?? null });
      toast.success(form.published ? "Banner saqlandi va saytda ko‘rinadi." : "Banner qoralama sifatida saqlandi.");
      await load();
    } catch (e) {
      setError(errorText(e, "Saqlanmadi"));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const header = (
    <PageHeader title="Bosh sahifa banneri" description="Saytning bosh sahifasi tepasidagi katta blok: sarlavha, matn, rasm va tugmalar.">
      <RefreshButton busy={loading} onClick={() => void load()} />
      <Button variant="outline" nativeButton={false} render={<a href="/" target="_blank" rel="noopener noreferrer" />}>
        <ExternalLinkIcon data-icon="inline-start" />
        Saytda ko‘rish
      </Button>
    </PageHeader>
  );
  if (!data && !loadError) return <>{header}<LoadingBlock rows={5} label="Banner yuklanmoqda" /></>;
  if (!data) return <>{header}<ErrorState message={loadError || "Banner yuklanmadi"} onRetry={() => void load()} /></>;

  const dirty = JSON.stringify(form) !== JSON.stringify(savedForm(data));
  const buttons = [form.primaryLabel, form.secondaryLabel].filter(Boolean);
  return (
    <>
      {header}
      {!data.enabled && <Notice tone="warning">Katalog tahriri server sozlamalarida o‘chirilgan. Bannerni faqat ko‘rish mumkin.</Notice>}
      <InlineError message={loadError} />
      <form
        noValidate
        className="flex flex-col gap-6"
        onSubmit={e => {
          e.preventDefault();
          void save();
        }}
      >
        <FormSections>
          <FormSection title="Saytda" description={data.banner ? "Oxirgi o‘zgarish: " + formatStamp(data.banner.updatedAt) : "Banner hali saqlanmagan."}>
            <Segmented
              name="published"
              aria-label="Banner holati"
              className="sm:w-auto sm:self-start sm:*:flex-none"
              disabled={locked || !data.enabled}
              value={form.published ? "published" : "draft"}
              onValueChange={v => set("published", v === "published")}
              options={[
                { value: "draft", label: "Qoralama" },
                { value: "published", label: "E’lon qilingan" },
              ]}
            />
            <p className="text-xs text-muted-foreground">{form.published ? "Saqlangach darhol bosh sahifada ko‘rinadi." : "Banner e’lon qilinmaguncha bosh sahifada eng qimmat iPhone ko‘rsatiladi."}</p>
          </FormSection>

          <FormSection title="Matn">
            <TextField label="Sarlavha" error={tried && !form.title.trim() ? "Sarlavhani kiriting." : undefined}>
              {id => <Input id={id} name="title" maxLength={80} disabled={locked} aria-invalid={tried && !form.title.trim() ? true : undefined} value={form.title} onChange={e => set("title", e.target.value)} />}
            </TextField>
            <TextField label="Matn" description="Sarlavha ostidagi bir-ikki jumla. Ixtiyoriy.">
              {id => <Textarea id={id} name="subtitle" maxLength={200} rows={2} disabled={locked} value={form.subtitle} onChange={e => set("subtitle", e.target.value)} />}
            </TextField>
            <Disclosure title="Kichik sarlavha" summary={form.eyebrow || "yo‘q"}>
              <TextField label="Kichik sarlavha" description="Sarlavha ustidagi qisqa yozuv, masalan “Yangi”.">
                {id => <Input id={id} name="eyebrow" maxLength={40} disabled={locked} value={form.eyebrow} onChange={e => set("eyebrow", e.target.value)} />}
              </TextField>
            </Disclosure>
          </FormSection>

          <FormSection title="Rasm va video" description="Video bo‘lsa, rasm o‘rnida ijro etiladi. Rasm video yuklanguncha va harakat kamaytirilgan qurilmalarda ko‘rinadi; uni videoning birinchi kadridan olgan ma’qul.">
            <FormRow>
              <CatalogImageUpload label="Rasm" value={form.imageUrl} disabled={locked || !data.enabled} onBusy={setUploading} onChange={url => set("imageUrl", url)} />
              <BannerVideoUpload value={form.videoUrl} disabled={locked || !data.enabled} onBusy={setUploading} onChange={url => set("videoUrl", url)} />
            </FormRow>
          </FormSection>

          <FormSection title="Tugmalar" description="Ixtiyoriy. Tugma saytdagi sahifa, kategoriya yoki mahsulotni ochadi: nomini yozib qidiring.">
            <Disclosure title={buttons.length ? "Tugmalarni o‘zgartirish" : "Tugma qo‘shish"} summary={buttons.join(", ")} defaultOpen={buttons.length > 0}>
              <FormRow>
                <TextField label="Asosiy tugma">{id => <Input id={id} name="primaryLabel" maxLength={30} disabled={locked} placeholder="Batafsil" value={form.primaryLabel} onChange={e => set("primaryLabel", e.target.value)} />}</TextField>
                <TextField label="Havola">{id => <Choice id={id} name="primaryHref" search disabled={locked} options={linkOptions(data.links, form.primaryHref)} placeholder="Sahifa, kategoriya yoki mahsulot" searchPlaceholder="Masalan, iPhone 18" value={form.primaryHref} onValueChange={v => set("primaryHref", v)} />}</TextField>
              </FormRow>
              <FormRow>
                <TextField label="Ikkinchi tugma">{id => <Input id={id} name="secondaryLabel" maxLength={30} disabled={locked} placeholder="Barcha iPhone" value={form.secondaryLabel} onChange={e => set("secondaryLabel", e.target.value)} />}</TextField>
                <TextField label="Havola">{id => <Choice id={id} name="secondaryHref" search disabled={locked} options={linkOptions(data.links, form.secondaryHref)} placeholder="Sahifa, kategoriya yoki mahsulot" searchPlaceholder="Masalan, iPhone 18" value={form.secondaryHref} onValueChange={v => set("secondaryHref", v)} />}</TextField>
              </FormRow>
            </Disclosure>
          </FormSection>
        </FormSections>

        <InlineError message={error} />
        <FormActions sticky>
          <span className="mr-auto text-sm text-muted-foreground" role="status">{dirty ? "Saqlanmagan o‘zgarishlar" : ""}</span>
          {dirty && (
            <Button type="button" variant="ghost" disabled={locked} onClick={() => setForm(savedForm(data))}>
              Bekor qilish
            </Button>
          )}
          <SubmitButton busy={busy} disabled={!data.enabled || locked || !dirty}>
            Saqlash
          </SubmitButton>
        </FormActions>
      </form>
    </>
  );
}
