import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  addProductCategory,
  createFarmerProduct,
  readProductCategories,
  reviewProduct,
  updateFarmerProduct,
  type MarketProduct,
  type ProductCategory,
  type ProductInput,
  type ProductUnitOption,
} from "../lib/products-api";
import { isSessionExpired, localizedApiError } from "../lib/api";
import { PRODUCT_CONDITIONS, PRODUCT_UNITS, type ProductApprovalStatus } from "../lib/product-catalog";
import type { Language } from "../lib/language";
import { ProductPhoto } from "./field-ui";
import "./product-management.css";

type Props = {
  language: Language;
  notify: (message: string) => void;
  expireSession: () => void;
  onRefresh: () => Promise<void>;
};

type Draft = {
  name: string;
  description: string;
  rootCategoryId: string;
  categoryId: string;
  subcategoryId: string;
  price: string;
  quantity: string;
  minimumOrder: string;
  unit: string;
  location: string;
  brandVariety: string;
  condition: string;
  specifications: string;
};

const tx = (language: Language, ar: string, en: string) =>
  language === "en" ? en : ar;

const emptyDraft: Draft = {
  name: "",
  description: "",
  rootCategoryId: "",
  categoryId: "",
  subcategoryId: "",
  price: "",
  quantity: "",
  minimumOrder: "",
  unit: "",
  location: "",
  brandVariety: "",
  condition: "",
  specifications: "",
};

const statusNames: Record<ProductApprovalStatus, [string, string]> = {
  pending: ["مستني موافقة المسؤول", "Pending approval"],
  approved: ["تمت الموافقة", "Approved"],
  rejected: ["المنتج مرفوض", "Rejected"],
  changes_requested: ["محتاج تعديلات", "Changes requested"],
};

const statusIcons: Record<ProductApprovalStatus, string> = {
  pending: "◷",
  approved: "✓",
  rejected: "×",
  changes_requested: "!",
};

function ProductStatus({
  status,
  language,
}: {
  status: ProductApprovalStatus;
  language: Language;
}) {
  return (
    <span className={`pm-status pm-status-${status}`}>
      <span aria-hidden="true">{statusIcons[status]}</span>
      {tx(language, ...statusNames[status])}
    </span>
  );
}

function localizedCategory(
  category: ProductCategory | undefined,
  language: Language,
) {
  if (!category) return "";
  return language === "en" ? category.nameEn : category.nameAr;
}

function localizedCondition(condition: string, language: Language) {
  const option = PRODUCT_CONDITIONS.find((item) => item.id === condition);
  return option ? tx(language, option.ar, option.en) : condition;
}

function formatQuantity(value: number, unitId: string, language: Language) {
  const precision = PRODUCT_UNITS.find((unit) => unit.id === unitId)?.precision ?? 3;
  return value.toLocaleString(language === "en" ? "en-EG" : "ar-EG", {
    maximumFractionDigits: precision,
  });
}

function formatPrice(value: number, language: Language) {
  return value.toLocaleString(language === "en" ? "en-EG" : "ar-EG", {
    maximumFractionDigits: 2,
  });
}

async function imageAsDataUrl(file: File): Promise<string> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("image-type");
  if (file.size > 2 * 1024 * 1024) throw new Error("image-size");
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("image-read"));
    reader.onerror = () => reject(new Error("image-read"));
    reader.readAsDataURL(file);
  });
}

function imageError(language: Language, reason: unknown) {
  if (reason instanceof Error && reason.message === "image-type")
    return tx(language, "الصورة لازم تكون JPG أو PNG أو WebP.", "Use a JPG, PNG, or WebP image.");
  if (reason instanceof Error && reason.message === "image-size")
    return tx(language, "حجم الصورة لازم يكون 2 ميجابايت أو أقل.", "The image must be 2 MB or smaller.");
  return tx(language, "ما قدرناش نقرأ الصورة. جرّب صورة تانية.", "We could not read this image. Try another one.");
}

function readDraft(product: MarketProduct): Draft {
  return {
    name: product.name,
    description: product.description,
    rootCategoryId: product.rootCategoryId,
    categoryId: product.categoryId,
    subcategoryId: product.subcategoryId,
    price: String(product.price),
    quantity: String(product.quantity),
    minimumOrder: String(product.minimumOrder),
    unit: product.unit,
    location: product.location,
    brandVariety: product.brandVariety,
    condition: product.condition,
    specifications: product.specifications,
  };
}

export function FarmerProductManager({
  language,
  notify,
  expireSession,
  onRefresh,
  products,
}: Props & { products: MarketProduct[] }) {
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [units, setUnits] = useState<ProductUnitOption[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<MarketProduct | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [imageData, setImageData] = useState<string>();
  const [imageName, setImageName] = useState("");
  const [imageErrorText, setImageErrorText] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const roots = categories.filter((category) => category.parentId === null);
  const mainCategories = categories.filter(
    (category) => category.parentId === draft.rootCategoryId,
  );
  const subcategories = categories.filter(
    (category) => category.parentId === draft.categoryId,
  );
  const selectedSubcategory = subcategories.find(
    (category) => category.id === draft.subcategoryId,
  );
  const allowedUnits = units.filter((unit) =>
    selectedSubcategory?.units.includes(unit.id),
  );
  const unit = units.find((item) => item.id === draft.unit);
  const isEquipment = draft.categoryId === "tools-equipment";

  async function loadCategories() {
    setLoadingCategories(true);
    try {
      const result = await readProductCategories();
      setCategories(result.categories);
      setUnits(result.units);
    } catch (error) {
      if (isSessionExpired(error)) expireSession();
      else setFormError(localizedApiError(error));
    } finally {
      setLoadingCategories(false);
    }
  }

  useEffect(() => {
    void loadCategories();
  }, []);

  function startCreate() {
    setFormOpen(true);
    setEditing(null);
    setDraft(emptyDraft);
    setImageData(undefined);
    setImageName("");
    setImageErrorText("");
    setFormError("");
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
    setDraft(emptyDraft);
    setImageData(undefined);
    setImageName("");
    setImageErrorText("");
    setFormError("");
  }

  function startEdit(product: MarketProduct) {
    setFormOpen(true);
    setEditing(product);
    setDraft(readDraft(product));
    setImageData(undefined);
    setImageName("");
    setImageErrorText("");
    setFormError("");
  }

  function changeRoot(rootCategoryId: string) {
    setDraft((current) => ({
      ...current,
      rootCategoryId,
      categoryId: "",
      subcategoryId: "",
      unit: "",
    }));
  }

  function changeCategory(categoryId: string) {
    setDraft((current) => ({
      ...current,
      categoryId,
      subcategoryId: "",
      unit: "",
      condition: "",
    }));
  }

  function changeSubcategory(subcategoryId: string) {
    const option = categories.find((category) => category.id === subcategoryId);
    setDraft((current) => ({
      ...current,
      subcategoryId,
      unit: option?.units[0] || "",
    }));
  }

  async function chooseImage(file?: File) {
    setImageErrorText("");
    if (!file) return;
    try {
      setImageData(await imageAsDataUrl(file));
      setImageName(file.name);
    } catch (error) {
      setImageData(undefined);
      setImageName("");
      setImageErrorText(imageError(language, error));
    }
  }

  function validateDraft(): ProductInput | null {
    const price = Number(draft.price);
    const quantity = Number(draft.quantity);
    const minimumOrder = Number(draft.minimumOrder);
    const precision = unit?.precision ?? -1;
    const aligned = (value: number) =>
      precision >= 0 &&
      Math.abs(value * 10 ** precision - Math.round(value * 10 ** precision)) < 1e-7;
    if (
      draft.name.trim().length < 2 ||
      draft.name.trim().length > 120 ||
      draft.description.trim().length < 10 ||
      draft.description.trim().length > 3000 ||
      !draft.rootCategoryId ||
      !draft.categoryId ||
      !draft.subcategoryId ||
      !allowedUnits.some((option) => option.id === draft.unit)
    ) {
      setFormError(tx(language, "كمّل بيانات المنتج والتصنيف.", "Complete the product details and categories."));
      return null;
    }
    if (
      !Number.isFinite(price) ||
      price <= 0 ||
      !Number.isSafeInteger(Math.round(price * 100)) ||
      Math.abs(price * 100 - Math.round(price * 100)) >= 1e-7
    ) {
      setFormError(tx(language, "أدخل سعرًا موجبًا بالجنيه المصري، حتى منزلتين عشريتين.", "Enter a positive EGP price with up to two decimal places."));
      return null;
    }
    if (
      draft.quantity.trim() === "" ||
      !Number.isFinite(quantity) ||
      !aligned(quantity) ||
      quantity < 0 ||
      (!editing && quantity === 0)
    ) {
      setFormError(tx(language, "الكمية لازم تكون مناسبة لوحدة البيع؛ المنتج الجديد يحتاج كمية موجبة.", "Quantity must match the selling unit; a new listing needs a positive quantity."));
      return null;
    }
    if (
      !Number.isFinite(minimumOrder) ||
      !aligned(minimumOrder) ||
      minimumOrder <= 0 ||
      (quantity > 0 && minimumOrder > quantity)
    ) {
      setFormError(tx(language, "أقل كمية للطلب لازم تكون موجبة ولا تتجاوز الكمية المتاحة.", "The minimum order must be positive and no greater than available quantity."));
      return null;
    }
    if (!editing && !imageData) {
      setFormError(tx(language, "اختار صورة للمنتج قبل الإرسال.", "Choose a product image before submitting."));
      return null;
    }
    if (isEquipment && !draft.condition) {
      setFormError(tx(language, "حدد حالة المعدة.", "Select the equipment condition."));
      return null;
    }
    if (draft.location.length > 120 || draft.brandVariety.length > 100 || draft.specifications.length > 1500) {
      setFormError(tx(language, "راجع طول الموقع أو العلامة أو المواصفات.", "Check the location, brand, or specifications length."));
      return null;
    }
    return {
      name: draft.name.trim(),
      description: draft.description.trim(),
      rootCategoryId: draft.rootCategoryId,
      categoryId: draft.categoryId,
      subcategoryId: draft.subcategoryId,
      price,
      quantity,
      minimumOrder,
      unit: draft.unit,
      ...(imageData ? { imageData } : {}),
      location: draft.location.trim(),
      brandVariety: draft.brandVariety.trim(),
      condition: isEquipment ? draft.condition : "",
      specifications: draft.specifications.trim(),
    };
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    const input = validateDraft();
    if (!input) return;
    setBusy(true);
    try {
      if (editing) {
        await updateFarmerProduct(editing.id, {
          ...input,
          active: editing.active,
          ...(editing.approvalStatus === "rejected" ||
          editing.approvalStatus === "changes_requested"
            ? { resubmit: true }
            : {}),
        });
        notify(tx(language, "اتحفظت التعديلات. لو عدّلت بيانات أساسية، المنتج هيرجع للمراجعة.", "Changes saved. Material edits return the listing for review."));
      } else {
        await createFarmerProduct(input);
        notify(tx(language, "اتضاف المنتج وهيظهر للعملاء بعد موافقة المسؤول.", "Product submitted. Customers can see it after Admin approval."));
      }
      setEditing(null);
      setFormOpen(false);
      setDraft(emptyDraft);
      setImageData(undefined);
      setImageName("");
      await onRefresh();
    } catch (error) {
      if (isSessionExpired(error)) expireSession();
      else setFormError(localizedApiError(error));
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(product: MarketProduct) {
    setBusy(true);
    try {
      await updateFarmerProduct(product.id, {
        ...readDraft(product),
        price: product.price,
        quantity: product.quantity,
        minimumOrder: product.minimumOrder,
        active: !product.active,
      });
      notify(
        tx(
          language,
          product.active ? "المنتج اتوقف عن العرض." : "المنتج رجع للعرض.",
          product.active ? "Listing deactivated." : "Listing reactivated.",
        ),
      );
      await onRefresh();
    } catch (error) {
      if (isSessionExpired(error)) expireSession();
      else setFormError(localizedApiError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="pm-stack" dir={language === "ar" ? "rtl" : "ltr"} lang={language}>
      <div className="pm-heading">
        <div>
          <h2>{tx(language, "منتجاتي", "My products")}</h2>
          <p>{tx(language, "أضف منتجاتك الزراعية وتابع الكمية والمراجعة من مكان واحد.", "Create agricultural listings and manage stock and review status in one place.")}</p>
        </div>
        <button type="button" className="primary-wide pm-add-button" onClick={startCreate}>
          {tx(language, "إضافة منتج", "Add product")}
        </button>
      </div>

      {formOpen ? (
        <section className="dash-card pm-form-card" aria-labelledby="product-form-title">
          <header>
            <h2 id="product-form-title">
              {editing
                ? tx(language, "تعديل المنتج", "Edit product")
                : tx(language, "إضافة منتج جديد", "Add a new product")}
            </h2>
            <p>{tx(language, "المنتجات الجديدة والتعديلات الأساسية بتحتاج موافقة المسؤول قبل ظهورها للعملاء.", "New listings and material edits need Admin approval before customers can see them.")}</p>
          </header>
          {loadingCategories ? (
            <p role="status">{tx(language, "بنحمّل التصنيفات...", "Loading categories...")}</p>
          ) : (
            <form className="pm-form" onSubmit={(event) => void submit(event)} noValidate>
              <label>
                <span>{tx(language, "اسم المنتج", "Product name")} *</span>
                <input required maxLength={120} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
              </label>
              <label>
                <span>{tx(language, "نوع العرض", "Listing type")} *</span>
                <select required value={draft.rootCategoryId} onChange={(event) => changeRoot(event.target.value)}>
                  <option value="">{tx(language, "اختار نوع العرض", "Choose a listing type")}</option>
                  {roots.map((category) => <option key={category.id} value={category.id}>{localizedCategory(category, language)}</option>)}
                </select>
              </label>
              <label>
                <span>{tx(language, "التصنيف الرئيسي", "Main category")} *</span>
                <select required value={draft.categoryId} disabled={!draft.rootCategoryId} onChange={(event) => changeCategory(event.target.value)}>
                  <option value="">{tx(language, "اختار التصنيف", "Choose a category")}</option>
                  {mainCategories.map((category) => <option key={category.id} value={category.id}>{localizedCategory(category, language)}</option>)}
                </select>
              </label>
              <label>
                <span>{tx(language, "التصنيف الفرعي", "Subcategory")} *</span>
                <select required value={draft.subcategoryId} disabled={!draft.categoryId} onChange={(event) => changeSubcategory(event.target.value)}>
                  <option value="">{tx(language, "اختار التصنيف الفرعي", "Choose a subcategory")}</option>
                  {subcategories.map((category) => <option key={category.id} value={category.id}>{localizedCategory(category, language)}</option>)}
                </select>
              </label>
              <label className="pm-wide">
                <span>{tx(language, "وصف المنتج", "Product description")} *</span>
                <textarea required minLength={10} maxLength={3000} rows={4} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
              </label>
              <label>
                <span>{tx(language, "السعر بالجنيه المصري", "Price in EGP")} *</span>
                <input required type="number" min="0.01" step="0.01" inputMode="decimal" value={draft.price} onChange={(event) => setDraft({ ...draft, price: event.target.value })} />
              </label>
              <label>
                <span>{tx(language, "الكمية المتاحة", "Available quantity")} *</span>
                <input required type="number" min="0" step={unit ? 10 ** -unit.precision : "any"} inputMode="decimal" value={draft.quantity} onChange={(event) => setDraft({ ...draft, quantity: event.target.value })} />
              </label>
              <label>
                <span>{tx(language, "وحدة البيع", "Selling unit")} *</span>
                <select required value={draft.unit} disabled={!allowedUnits.length} onChange={(event) => setDraft({ ...draft, unit: event.target.value })}>
                  <option value="">{tx(language, "اختار الوحدة", "Choose a unit")}</option>
                  {allowedUnits.map((option) => <option key={option.id} value={option.id}>{tx(language, option.ar, option.en)}</option>)}
                </select>
              </label>
              <label>
                <span>{tx(language, "أقل كمية للطلب", "Minimum order")} *</span>
                <input required type="number" min={unit ? 10 ** -unit.precision : "any"} step={unit ? 10 ** -unit.precision : "any"} inputMode="decimal" value={draft.minimumOrder} onChange={(event) => setDraft({ ...draft, minimumOrder: event.target.value })} />
                <small>{tx(language, "استخدم نفس وحدة البيع.", "Use the same selling unit.")}</small>
              </label>
              <label>
                <span>{tx(language, "الموقع", "Location")}</span>
                <input maxLength={120} value={draft.location} onChange={(event) => setDraft({ ...draft, location: event.target.value })} />
              </label>
              <label>
                <span>{tx(language, "العلامة التجارية أو الصنف", "Brand or variety")}</span>
                <input maxLength={100} value={draft.brandVariety} onChange={(event) => setDraft({ ...draft, brandVariety: event.target.value })} />
              </label>
              {isEquipment && (
                <label>
                  <span>{tx(language, "حالة المعدة", "Equipment condition")} *</span>
                  <select required value={draft.condition} onChange={(event) => setDraft({ ...draft, condition: event.target.value })}>
                    <option value="">{tx(language, "اختار الحالة", "Choose condition")}</option>
                    <option value="new">{tx(language, "جديد", "New")}</option>
                    <option value="used">{tx(language, "مستعمل", "Used")}</option>
                    <option value="refurbished">{tx(language, "مجدد", "Refurbished")}</option>
                  </select>
                </label>
              )}
              <label className="pm-wide">
                <span>{tx(language, "مواصفات إضافية", "Additional specifications")}</span>
                <textarea maxLength={1500} rows={3} value={draft.specifications} onChange={(event) => setDraft({ ...draft, specifications: event.target.value })} />
              </label>
              <label className="pm-wide pm-image-field">
                <span>{tx(language, "صورة المنتج", "Product image")} {!editing && "*"}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void chooseImage(event.target.files?.[0])} />
                <small>{tx(language, "JPG أو PNG أو WebP، بحد أقصى 2 ميجابايت.", "JPG, PNG, or WebP, up to 2 MB.")}</small>
                {imageName && <small>{imageName}</small>}
                {imageData ? (
                  <img className="pm-image-preview" src={imageData} alt={tx(language, "معاينة صورة المنتج", "Product image preview")} />
                ) : editing ? (
                  <ProductPhoto className="pm-image-preview" src={editing.image} alt={editing.name} fallbackAlt={tx(language, "صورة المنتج غير متاحة", "Product photo unavailable")} />
                ) : null}
                {imageErrorText && <small className="pm-error-text" role="alert">{imageErrorText}</small>}
              </label>
              {formError && <p className="pm-form-error pm-wide" role="alert">{formError}</p>}
              <div className="pm-form-actions pm-wide">
                <button type="submit" className="primary-wide" disabled={busy || loadingCategories}>
                  {busy ? tx(language, "جارٍ الحفظ...", "Saving...") : tx(language, editing ? "حفظ التعديلات" : "إرسال للمراجعة", editing ? "Save changes" : "Submit for review")}
                </button>
                <button type="button" className="pm-secondary-button" disabled={busy} onClick={closeForm}>
                  {tx(language, "إلغاء", "Cancel")}
                </button>
              </div>
            </form>
          )}
        </section>
      ) : null}

      {products.length === 0 ? (
        <div className="dash-card pm-empty" role="status">{tx(language, "لسه ما أضفتش منتجات. ابدأ بإضافة منتج جديد.", "You have not added any products yet. Start by adding one.")}</div>
      ) : (
        <div className="pm-product-list">
          {products.map((product) => (
            <article className="dash-card pm-product-card" key={product.id}>
              <ProductPhoto src={product.image} alt={product.name} fallbackAlt={tx(language, "صورة المنتج غير متاحة", "Product photo unavailable")} />
              <div className="pm-product-content">
                <div className="pm-product-heading">
                  <div><h3>{product.name}</h3><ProductStatus status={product.approvalStatus} language={language} /></div>
                  <span className={`pm-active-state ${product.active ? "is-active" : "is-inactive"}`}>
                    {tx(language, product.active ? "معروض" : "متوقف", product.active ? "Active" : "Paused")}
                  </span>
                </div>
                <p>{localizedCategory(categories.find((category) => category.id === product.categoryId), language)} · {localizedCategory(categories.find((category) => category.id === product.subcategoryId), language)}</p>
                <p className="pm-product-numbers">
                  {tx(language, "الكمية المتاحة", "Available")}: <b>{formatQuantity(product.quantity, product.unit, language)} {tx(language, units.find((option) => option.id === product.unit)?.ar || product.unit, units.find((option) => option.id === product.unit)?.en || product.unit)}</b>
                  <span aria-hidden="true"> · </span>
                  {tx(language, "السعر", "Price")}: <b>{formatPrice(product.price, language)} {tx(language, "جنيه", "EGP")}</b>
                  <span aria-hidden="true"> · </span>
                  {tx(language, "أقل طلب", "Minimum")}: <b>{formatQuantity(product.minimumOrder, product.unit, language)}</b>
                </p>
                {product.approvalFeedback && <p className="pm-feedback"><b>{tx(language, "ملاحظات المسؤول", "Admin feedback")}:</b> {product.approvalFeedback}</p>}
                <div className="pm-product-actions">
                  <button type="button" className="small-action" onClick={() => startEdit(product)}>{tx(language, "تعديل", "Edit")}</button>
                  <button type="button" className="pm-secondary-button" disabled={busy} onClick={() => void toggleActive(product)}>
                    {tx(language, product.active ? "إيقاف العرض" : "إعادة العرض", product.active ? "Pause listing" : "Reactivate listing")}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export function AdminProductReviewManager({
  language,
  notify,
  expireSession,
  onRefresh,
  products: initialProducts,
}: Props & { products: MarketProduct[] }) {
  const [products, setProducts] = useState(initialProducts);
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState("");
  const [filter, setFilter] = useState<ProductApprovalStatus | "all">("pending");

  useEffect(() => setProducts(initialProducts), [initialProducts]);
  const filtered = products.filter((product) => filter === "all" || product.approvalStatus === filter);

  async function decide(product: MarketProduct, status: ProductApprovalStatus) {
    const note = (feedback[product.id] || "").trim();
    if (["rejected", "changes_requested"].includes(status) && note.length < 5) {
      setErrors((current) => ({
        ...current,
        [product.id]: tx(language, "اكتب سببًا واضحًا من 5 أحرف على الأقل.", "Enter a clear reason of at least 5 characters."),
      }));
      return;
    }
    setBusyId(product.id);
    setErrors((current) => ({ ...current, [product.id]: "" }));
    try {
      const result = await reviewProduct(product.id, status, note);
      setProducts((current) => current.map((item) => item.id === product.id ? result.product : item));
      setFeedback((current) => ({ ...current, [product.id]: "" }));
      notify(tx(language, "اتحدّثت حالة المنتج.", "Product review status updated."));
      await onRefresh();
    } catch (error) {
      if (isSessionExpired(error)) expireSession();
      else setErrors((current) => ({ ...current, [product.id]: localizedApiError(error) }));
    } finally {
      setBusyId("");
    }
  }

  return (
    <section className="pm-stack" dir={language === "ar" ? "rtl" : "ltr"} lang={language}>
      <div className="pm-heading">
        <div>
          <h2>{tx(language, "مراجعة المنتجات", "Product review")}</h2>
          <p>{tx(language, "راجع تفاصيل وصور المنتجات قبل ظهورها في سوق العملاء.", "Review listing details and images before they appear in the customer marketplace.")}</p>
        </div>
        <label className="pm-filter-label">
          <span>{tx(language, "حالة المراجعة", "Review status")}</span>
          <select value={filter} onChange={(event) => setFilter(event.target.value as ProductApprovalStatus | "all")}>
            <option value="pending">{tx(language, ...statusNames.pending)}</option>
            <option value="approved">{tx(language, ...statusNames.approved)}</option>
            <option value="rejected">{tx(language, ...statusNames.rejected)}</option>
            <option value="changes_requested">{tx(language, ...statusNames.changes_requested)}</option>
            <option value="all">{tx(language, "كل الحالات", "All statuses")}</option>
          </select>
        </label>
      </div>
      {filtered.length === 0 ? (
        <div className="dash-card pm-empty" role="status">{tx(language, "مافيش منتجات في الحالة دي.", "There are no listings in this status.")}</div>
      ) : filtered.map((product) => (
        <article className="dash-card pm-review-card" key={product.id}>
          <ProductPhoto src={product.image} alt={product.name} fallbackAlt={tx(language, "صورة المنتج غير متاحة", "Product photo unavailable")} />
          <div className="pm-review-content">
            <div className="pm-product-heading">
              <div><h3>{product.name}</h3><ProductStatus status={product.approvalStatus} language={language} /></div>
              <span>{tx(language, "المزارع", "Farmer")}: <b>{product.ownerName}</b></span>
            </div>
            <p>{product.description}</p>
            <p>
              {product.rootCategoryAr && tx(language, product.rootCategoryAr, product.rootCategoryEn)} ·
              {" "}{tx(language, product.categoryAr, product.categoryEn)} ·
              {" "}{tx(language, product.subcategoryAr, product.subcategoryEn)}
            </p>
            <p className="pm-product-numbers">
              {tx(language, "الكمية", "Quantity")}: <b>{formatQuantity(product.quantity, product.unit, language)} {tx(language, PRODUCT_UNITS.find((unit) => unit.id === product.unit)?.ar || product.unit, PRODUCT_UNITS.find((unit) => unit.id === product.unit)?.en || product.unit)}</b>
              <span aria-hidden="true"> · </span>
              {tx(language, "أقل طلب", "Minimum order")}: <b>{formatQuantity(product.minimumOrder, product.unit, language)}</b>
              <span aria-hidden="true"> · </span>
              {tx(language, "السعر", "Price")}: <b>{formatPrice(product.price, language)} {tx(language, "جنيه", "EGP")}</b>
            </p>
            {(product.location || product.brandVariety || product.condition || product.specifications) && (
              <p>{[product.location, product.brandVariety, localizedCondition(product.condition, language), product.specifications].filter(Boolean).join(" · ")}</p>
            )}
            {product.approvalFeedback && <p className="pm-feedback">{product.approvalFeedback}</p>}
            <label className="pm-wide">
              <span>{tx(language, "ملاحظة للمزارع عند الرفض أو طلب التعديل", "Feedback for rejection or requested changes")}</span>
              <textarea rows={2} maxLength={1000} value={feedback[product.id] || ""} onChange={(event) => setFeedback((current) => ({ ...current, [product.id]: event.target.value }))} />
            </label>
            {errors[product.id] && <p className="pm-form-error" role="alert">{errors[product.id]}</p>}
            <div className="pm-product-actions">
              <button type="button" className="primary-wide" disabled={busyId === product.id || !product.ownerId} onClick={() => void decide(product, "approved")}>{tx(language, "موافقة", "Approve")}</button>
              <button type="button" className="pm-secondary-button" disabled={busyId === product.id || !product.ownerId} onClick={() => void decide(product, "changes_requested")}>{tx(language, "طلب تعديلات", "Request changes")}</button>
              <button type="button" className="pm-danger-button" disabled={busyId === product.id || !product.ownerId} onClick={() => void decide(product, "rejected")}>{tx(language, "رفض المنتج", "Reject listing")}</button>
            </div>
            {!product.ownerId && <small className="pm-muted">{tx(language, "منتج قديم غير مسند لمزارع؛ لا يحتاج مراجعة منتج جديد.", "Legacy product has no farmer assigned and cannot be reviewed as a new listing.")}</small>}
          </div>
        </article>
      ))}
    </section>
  );
}

export function AdminProductCategories({
  language,
  notify,
  expireSession,
}: Props) {
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [units, setUnits] = useState<ProductUnitOption[]>([]);
  const [parentId, setParentId] = useState("");
  const [nameAr, setNameAr] = useState("");
  const [nameEn, setNameEn] = useState("");
  const [selectedUnits, setSelectedUnits] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const parents = useMemo(
    () => categories.filter((category) => category.parentId !== null && categories.some((root) => root.id === category.parentId && root.parentId === null)),
    [categories],
  );

  useEffect(() => {
    void readProductCategories().then((result) => {
      setCategories(result.categories);
      setUnits(result.units);
      const rootIds = new Set(
        result.categories
          .filter((category) => category.parentId === null)
          .map((category) => category.id),
      );
      setParentId(
        result.categories.find(
          (category) => category.parentId && rootIds.has(category.parentId),
        )?.id || "",
      );
    }).catch((reason) => {
      if (isSessionExpired(reason)) expireSession();
      else setError(localizedApiError(reason));
    });
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!parentId || !nameAr.trim() || !nameEn.trim() || !selectedUnits.length) {
      setError(tx(language, "اختار التصنيف والوحدات واكتب الاسم بالعربي والإنجليزي.", "Choose a category and units, then enter both Arabic and English names."));
      return;
    }
    setBusy(true);
    try {
      const result = await addProductCategory({
        parentId,
        nameAr: nameAr.trim(),
        nameEn: nameEn.trim(),
        units: selectedUnits,
      });
      setCategories(result.categories);
      setUnits(result.units);
      setNameAr("");
      setNameEn("");
      setSelectedUnits([]);
      notify(tx(language, "اتضاف التصنيف الفرعي.", "Subcategory added."));
    } catch (reason) {
      if (isSessionExpired(reason)) expireSession();
      else setError(localizedApiError(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="pm-stack" dir={language === "ar" ? "rtl" : "ltr"} lang={language}>
      <div className="pm-heading">
        <div>
          <h2>{tx(language, "التصنيفات الزراعية", "Agricultural categories")}</h2>
          <p>{tx(language, "التصنيفات محددة للزراعة ومستلزماتها فقط. أضف تصنيفًا فرعيًا ووحدات البيع المناسبة.", "Categories are limited to agriculture and its supplies. Add a subcategory and its allowed units.")}</p>
        </div>
      </div>
      <form className="dash-card pm-form pm-category-form" onSubmit={(event) => void submit(event)}>
        <label>
          <span>{tx(language, "التصنيف الرئيسي", "Main category")} *</span>
          <select required value={parentId} onChange={(event) => setParentId(event.target.value)}>
            <option value="">{tx(language, "اختار التصنيف", "Choose a category")}</option>
            {parents.map((category) => <option key={category.id} value={category.id}>{localizedCategory(category, language)}</option>)}
          </select>
        </label>
        <label>
          <span>{tx(language, "الاسم بالعربي", "Arabic name")} *</span>
          <input required maxLength={80} value={nameAr} onChange={(event) => setNameAr(event.target.value)} />
        </label>
        <label>
          <span>{tx(language, "الاسم بالإنجليزي", "English name")} *</span>
          <input required maxLength={80} dir="ltr" value={nameEn} onChange={(event) => setNameEn(event.target.value)} />
        </label>
        <fieldset className="pm-unit-options pm-wide">
          <legend>{tx(language, "وحدات البيع المسموحة", "Allowed selling units")} *</legend>
          {units.map((unit) => (
            <label key={unit.id}>
              <input type="checkbox" checked={selectedUnits.includes(unit.id)} onChange={(event) => setSelectedUnits((current) => event.target.checked ? [...current, unit.id] : current.filter((id) => id !== unit.id))} />
              {tx(language, unit.ar, unit.en)}
            </label>
          ))}
        </fieldset>
        {error && <p className="pm-form-error pm-wide" role="alert">{error}</p>}
        <button className="primary-wide pm-wide" type="submit" disabled={busy}>{busy ? tx(language, "جارٍ الحفظ...", "Saving...") : tx(language, "إضافة تصنيف فرعي", "Add subcategory")}</button>
      </form>
      <div className="dash-card pm-category-list">
        {categories.filter((category) => category.parentId !== null).map((category) => (
          <span key={category.id}>{localizedCategory(category, language)}</span>
        ))}
      </div>
    </section>
  );
}
