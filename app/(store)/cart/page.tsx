"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ChevronLeft, Clock, MapPin, Store, Truck } from "lucide-react";
import { RequireCustomer } from "@/components/hsv/guards";
import { CheckoutSteps } from "@/components/hsv/page-shells";
import { ErrorBox, FieldError, FormAlert, notify, ProductImage, QtyStepper, Radio, Skeleton } from "@/components/hsv/ui";
import { useAuth } from "@/contexts/auth-context";
import { useCart } from "@/contexts/cart-context";
import { useApi } from "@/hooks/use-api";
import { toApiError } from "@/lib/api/http";
import { orderApi, profileApi, shippingApi } from "@/lib/api/services";
import { AddressPicker, EMPTY_AREA, type Area } from "@/components/hsv/address-picker";
import { DeliveryMethod, PaymentMethod, type CartItem } from "@/lib/api/types";
import { MAP_URL } from "@/components/hsv/store-map";
import { STORE_INFO } from "@/components/hsv/store-ui";
import { BANK_INFO, formatVND } from "@/lib/hsv/format";
import { checkPhone, checkReceiverName, checkStreet, cleanPhoneInput, normalizePhone, type FieldErrors } from "@/lib/hsv/validation";
import { cn } from "@/lib/utils";

const PAYMENTS: { key: PaymentMethod; label: string; desc: string }[] = [
  { key: PaymentMethod.Cod, label: "Thanh toán khi nhận hàng (COD)", desc: "Trả tiền mặt cho nhân viên giao hàng" },
  { key: PaymentMethod.BankTransfer, label: "Chuyển khoản ngân hàng", desc: "Chuyển khoản trước, cửa hàng xác nhận rồi giao" },
];

/** Nhận tại cửa hàng: COD nghĩa là trả tiền khi đến lấy hàng. */
const PICKUP_PAYMENTS: typeof PAYMENTS = [
  { key: PaymentMethod.Cod, label: "Thanh toán tại cửa hàng", desc: "Trả tiền mặt hoặc chuyển khoản khi đến nhận hàng" },
  { key: PaymentMethod.BankTransfer, label: "Chuyển khoản trước", desc: "Cửa hàng xác nhận rồi chuẩn bị hàng cho bạn" },
];

const DELIVERIES: { key: DeliveryMethod; label: string; desc: string; icon: typeof Truck }[] = [
  { key: DeliveryMethod.Shipping, label: "Giao tận nơi", desc: "Giao Hàng Nhanh, phí tính theo khu vực", icon: Truck },
  { key: DeliveryMethod.StorePickup, label: "Nhận tại cửa hàng", desc: "Miễn phí · đến lấy khi cửa hàng báo hàng đã sẵn sàng", icon: Store },
];

type ShipKey = "receiverName" | "phoneNumber" | "shippingAddress";
const FEE_WAIT = "Đang tính phí giao hàng, vui lòng đợi giây lát.";
const FIX_FIELDS = "Vui lòng kiểm tra lại các ô được tô đỏ.";

function CartLine({ item }: { item: CartItem }) {
  const { update, remove } = useCart();
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await fn();
      if (done) notify(done);
    } catch (e) {
      notify(toApiError(e).message);
    } finally {
      setBusy(false);
    }
  };

  const inc = () =>
    run(async () => {
      // Server tự giới hạn về tồn kho còn lại và trả về số lượng mới.
      const c = await update(item.id, item.quantity + 1);
      const after = c.items.find((i) => i.id === item.id)?.quantity ?? item.quantity;
      if (after <= item.quantity) notify(`Biến thể này chỉ còn ${item.stockQuantity} sản phẩm`);
    });

  const over = item.quantity > item.stockQuantity;
  const stockNote = !item.isAvailable
    ? item.stockQuantity === 0
      ? "Biến thể đã hết hàng hoặc ngừng kinh doanh"
      : over
        ? `Chỉ còn ${item.stockQuantity} sản phẩm`
        : "Sản phẩm đã ngừng kinh doanh"
    : item.quantity >= item.stockQuantity
      ? "Đã đạt tối đa tồn kho"
      : "";

  return (
    <div className={cn("flex gap-[18px] border-b border-line-2 py-5", busy && "opacity-60")}>
      <Link href={`/products/${item.productId}`} className="shrink-0">
        <ProductImage src={item.mainImage} seed={item.productId} alt={item.productName} width={200} className="h-28 w-[92px] rounded-card" />
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex justify-between gap-3">
          <div>
            <Link href={`/products/${item.productId}`} className="text-[14.5px] font-medium text-navy hover:underline">
              {item.productName}
            </Link>
            <p className="mt-1 text-[13px] text-muted2">Biến thể: {item.variantName}</p>
            <p className="mt-0.5 text-[13px] text-muted2">Đơn giá {formatVND(item.unitPrice)}</p>
          </div>
          <button onClick={() => run(() => remove(item.id), "Đã xóa khỏi giỏ hàng")} disabled={busy} className="h-fit text-[13px] text-faint hover:text-danger">
            Xóa
          </button>
        </div>
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <QtyStepper
              value={item.quantity}
              disabled={busy}
              onDec={() => item.quantity > 1 && run(() => update(item.id, item.quantity - 1))}
              onInc={inc}
            />
            {stockNote && (
              <span className={cn("text-[12.5px] font-semibold", item.isAvailable ? "text-warn" : "text-danger")}>{stockNote}</span>
            )}
          </div>
          <span className="text-[15px] font-semibold text-price">{formatVND(item.lineTotal)}</span>
        </div>
      </div>
    </div>
  );
}

function CartView() {
  const { session } = useAuth();
  const { cart, refresh, clearLocal } = useCart();
  const router = useRouter();
  const addresses = useApi(() => profileApi.getAddresses(), []);
  const profile = useApi(() => profileApi.get(), []);
  // Bật giao hàng nhanh: cần Tỉnh / Phường để tính phí và tạo vận đơn. Địa chỉ trong sổ đã có tỉnh / phường dùng được ngay;
  // địa chỉ cũ (needsUpdate) phải sửa trong sổ địa chỉ trước.
  const shipping = useApi(() => shippingApi.getStatus(), []);
  const shippingOn = shipping.data?.isEnabled === true;
  const list = addresses.data?.items ?? [];
  const usable = (a: (typeof list)[number]) => !(shippingOn && a.needsUpdate);
  const [area, setArea] = useState<Area>(EMPTY_AREA);
  const [areaErr, setAreaErr] = useState("");
  const [fee, setFee] = useState<number | null>(null);
  const [freeByServer, setFreeByServer] = useState(false);
  const [feeErr, setFeeErr] = useState("");
  const [feeTry, setFeeTry] = useState(0); // bấm "Tính lại" → tăng để gọi lại API phí

  const [addrId, setAddrId] = useState<number | null | undefined>(undefined);
  const [ship, setShip] = useState({ receiverName: "", phoneNumber: "", shippingAddress: "" });
  const [note, setNote] = useState("");
  const [pay, setPay] = useState<PaymentMethod>(PaymentMethod.Cod);
  const [delivery, setDelivery] = useState<DeliveryMethod>(DeliveryMethod.Shipping);
  const pickup = delivery === DeliveryMethod.StorePickup;
  const [errors, setErrors] = useState<FieldErrors<ShipKey>>({});
  const [coErr, setCoErr] = useState("");
  const [placing, setPlacing] = useState(false);

  // Mặc định chọn địa chỉ mặc định (đứng đầu danh sách) nếu dùng được; không có thì nhập tay.
  useEffect(() => {
    if (addresses.data && shipping.data && addrId === undefined) setAddrId(list.find(usable)?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addresses.data, shipping.data, addrId, list]);

  // Khu vực dùng để tính phí: của địa chỉ đã chọn trong sổ, hoặc khách chọn ở form.
  const picked = list.find((a) => a.id === addrId);
  const effArea: Area = picked ? { provinceId: picked.provinceId ?? null, wardCode: picked.wardCode ?? "" } : area;
  useEffect(() => {
    if (profile.data) setShip((s) => ({ ...s, receiverName: s.receiverName || profile.data!.name, phoneNumber: s.phoneNumber || (profile.data!.phoneNumber ?? "") }));
  }, [profile.data]);

  // Tính phí ship mỗi khi đổi khu vực hoặc giỏ hàng (số lượng đổi → cân nặng đổi).
  const cartKey = cart ? `${cart.totalQuantity}-${cart.subTotal}` : "";
  useEffect(() => {
    if (pickup || !shippingOn || !effArea.provinceId || !effArea.wardCode) {
      setFee(null);
      setFeeErr("");
      return;
    }
    let cancelled = false;
    setFee(null);
    setFeeErr("");
    shippingApi
      .calculateFee(effArea.provinceId, effArea.wardCode)
      .then((r) => {
        if (cancelled) return;
        setFee(r.fee);
        setFreeByServer(r.freeShipping);
        setCoErr((c) => (c === FEE_WAIT ? "" : c));
      })
      .catch((e) => !cancelled && setFeeErr(toApiError(e).message));
    return () => {
      cancelled = true;
    };
  }, [pickup, shippingOn, effArea.provinceId, effArea.wardCode, cartKey, feeTry]);

  if (placing && cart?.items.length === 0) return null;

  if (!cart) {
    return (
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Skeleton className="h-64" />
        <Skeleton className="h-96" />
      </div>
    );
  }

  if (!cart.items.length) {
    return (
      <div className="flex flex-col items-center py-14 text-center">
        <EmptyCartArt />
        <p className="mt-4 text-[15px] font-light text-ink-2">Giỏ hàng trống</p>
        <Link href="/products" className="mt-5 inline-flex h-10 items-center rounded-md bg-brand px-6 text-[13.5px] font-medium text-white hover:bg-brand-deep">
          Tiếp tục mua sắm
        </Link>
      </div>
    );
  }

  const feeLoading = !pickup && shippingOn && !!effArea.provinceId && !!effArea.wardCode && fee === null && !feeErr;
  const submit = () => (pickup ? submitPickup() : submitShipping());

  // Kiểm tra một ô ("" = hợp lệ). Không bật vận chuyển thì địa chỉ là ô tự do, chỉ cần không trống.
  const checkField = (k: ShipKey, v: string) =>
    k === "receiverName"
      ? checkReceiverName(v)
      : k === "phoneNumber"
        ? checkPhone(v)
        : shippingOn
          ? checkStreet(v)
          : v.trim()
            ? ""
            : "Vui lòng nhập địa chỉ giao hàng";

  // Gõ: số điện thoại chỉ nhận chữ số; ô đang báo lỗi được kiểm tra lại ngay để lỗi tự tắt khi đã sửa đúng.
  const setField = (k: ShipKey, raw: string) => {
    const v = k === "phoneNumber" ? cleanPhoneInput(raw) : raw;
    setShip((s) => ({ ...s, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: checkField(k, v) }));
  };
  // Rời ô: báo lỗi ngay, không đợi bấm Đặt hàng.
  const blurField = (k: ShipKey) => {
    if (ship[k].trim()) setErrors((e) => ({ ...e, [k]: checkField(k, ship[k]) }));
  };
  const focusFirst = (ids: string[]) =>
    requestAnimationFrame(() => {
      const el = ids.map((id) => document.getElementById(id)).find(Boolean);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      if (el instanceof HTMLInputElement) el.focus({ preventScroll: true });
    });
  const fieldErrors = (info: ShipInfo, keys: readonly ShipKey[]) => {
    const e: FieldErrors<ShipKey> = {};
    for (const k of keys) {
      const m = checkField(k, info[k]);
      if (m) e[k] = m;
    }
    return e;
  };

  const place = async (input: Parameters<typeof orderApi.create>[0], info?: typeof ship) => {
    setPlacing(true);
    try {
      const order = await orderApi.create(input);
      clearLocal();
      router.push(`/order-success/${order.id}`);
    } catch (err) {
      const api = toApiError(err);
      const f = api.fieldErrors() as FieldErrors<ShipKey>;
      if (Object.keys(f).length) {
        if (info) {
          setAddrId(null);
          setShip(info);
        }
        setErrors(f);
      }
      setCoErr(api.fullMessage);
      // Thiếu hàng (400) hoặc tồn kho vừa đổi (409) → tải lại giỏ để thấy số còn lại mới nhất.
      if (api.status === 400 || api.status === 409) void refresh();
      setPlacing(false);
    }
  };

  // Nhận tại cửa hàng: chỉ cần tên + số điện thoại người đến nhận.
  const submitPickup = async () => {
    const e = fieldErrors(ship, ["receiverName", "phoneNumber"]);
    setErrors(e);
    setCoErr(Object.keys(e).length ? FIX_FIELDS : "");
    if (Object.keys(e).length) {
      focusFirst(Object.keys(e).map((k) => `f-${k}`));
      return;
    }
    await place({
      receiverName: ship.receiverName.trim().replace(/\s+/g, " "),
      phoneNumber: normalizePhone(ship.phoneNumber),
      paymentMethod: pay,
      deliveryMethod: DeliveryMethod.StorePickup,
      note: note.trim() || undefined,
    });
  };

  const submitShipping = async () => {
    const info = picked
      ? { receiverName: picked.receiverName, phoneNumber: picked.phoneNumber, shippingAddress: (shippingOn && picked.street) || picked.address }
      : ship;
    // Địa chỉ trong sổ chỉ cần đủ thông tin (đã kiểm tra khi lưu); địa chỉ nhập tay kiểm tra kỹ từng ô.
    const e = picked
      ? fieldErrors(info, ["phoneNumber"])
      : fieldErrors(info, ["receiverName", "phoneNumber", "shippingAddress"]);
    if (picked && (!info.receiverName.trim() || !info.shippingAddress.trim())) e.receiverName = e.receiverName || "Thiếu tên người nhận";
    setErrors(e);
    const missingArea = shippingOn && !(effArea.provinceId && effArea.wardCode);
    setAreaErr(missingArea ? "Vui lòng chọn Tỉnh / Thành phố và Phường / Xã" : "");
    if (Object.keys(e).length || missingArea) {
      if (picked) setCoErr("Địa chỉ đã chọn thiếu hoặc sai thông tin (số điện thoại phải là số di động 10 số). Vui lòng sửa trong sổ địa chỉ hoặc chọn “Giao đến địa chỉ khác”.");
      else {
        setCoErr(FIX_FIELDS);
        focusFirst([...Object.keys(e).map((k) => `f-${k}`), "f-area"]);
      }
      return;
    }
    if (shippingOn && fee === null) {
      setCoErr(feeErr || FEE_WAIT);
      return;
    }
    setCoErr("");

    await place(
      {
        receiverName: info.receiverName.trim().replace(/\s+/g, " "),
        phoneNumber: normalizePhone(info.phoneNumber),
        shippingAddress: info.shippingAddress.trim().replace(/\s+/g, " "),
        paymentMethod: pay,
        deliveryMethod: DeliveryMethod.Shipping,
        note: note.trim() || undefined,
        ...(shippingOn ? { toProvinceId: effArea.provinceId!, toWardCode: effArea.wardCode } : {}),
      },
      info
    );
  };

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <div className="rounded-2xl border border-line bg-white px-4 py-2 sm:px-6">
        {cart.items.map((item) => (
          <CartLine key={item.id} item={item} />
        ))}
        <div className="flex flex-col gap-2.5 py-5 text-sm">
          <div className="flex justify-between">
            <span className="text-muted2">Tạm tính ({cart.totalQuantity} sản phẩm)</span>
            <span className="font-semibold">{formatVND(cart.subTotal)}</span>
          </div>
          <p className="text-[12.5px] text-faint">Đơn giá tính theo giá hiện tại của sản phẩm.</p>
        </div>
      </div>

      <div className="rounded-2xl bg-surface-2 p-5 sm:p-[26px] lg:sticky lg:top-[140px]">
        <p className="mb-3 text-[15px] font-medium text-navy">Hình thức nhận hàng</p>
        <div className="mb-5 grid grid-cols-2 gap-2">
          {DELIVERIES.map(({ key, label, desc, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setDelivery(key);
                setErrors({});
                setCoErr("");
              }}
              aria-pressed={delivery === key}
              className={cn("flex flex-col gap-1 rounded-card border bg-white px-3.5 py-3 text-left", delivery === key ? "border-brand" : "border-line")}
            >
              <span className="flex items-center gap-2 text-[13.5px] font-semibold">
                <Radio checked={delivery === key} />
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.7} />
                {label}
              </span>
              <span className="text-[12px] leading-snug text-muted2">{desc}</span>
            </button>
          ))}
        </div>

        {pickup ? (
          <PickupInfo ship={ship} errors={errors} onField={setField} onLeave={blurField} />
        ) : (
          <>
        <p className="mb-3.5 text-[15px] font-medium text-navy">Thông tin giao hàng</p>
        {addresses.error && <ErrorBox error={addresses.error} onRetry={addresses.reload} className="mb-2" />}
        <div className="flex flex-col gap-2">
          {list.map((a) => (
            <button
              key={a.id}
              type="button"
              disabled={!usable(a)}
              onClick={() => {
                setAddrId(a.id);
                setErrors({});
                setCoErr("");
              }}
              className={cn("flex gap-3 rounded-card border px-3.5 py-3 text-left disabled:opacity-60", addrId === a.id ? "border-brand" : "border-line")}
            >
              <span className="mt-0.5">
                <Radio checked={addrId === a.id} />
              </span>
              <span className="flex-1">
                <span className="block text-[13.5px] font-semibold">
                  {a.receiverName} · {a.phoneNumber}
                  {a.isDefault && <span className="ml-2 text-[11px] font-bold text-ink">Mặc định</span>}
                </span>
                <span className="mt-0.5 block text-[13px] leading-snug text-muted2">{a.address}</span>
                {!usable(a) && (
                  <Link href="/account/profile?tab=addr" className="mt-1 block text-[12.5px] font-semibold text-ink underline underline-offset-4">
                    Cần cập nhật Tỉnh / Phường trong sổ địa chỉ →
                  </Link>
                )}
              </span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => setAddrId(null)}
            className={cn("flex items-center gap-3 rounded-card border px-3.5 py-3 text-left", addrId === null ? "border-brand" : "border-line")}
          >
            <Radio checked={addrId === null} />
            <span className="text-[13.5px] font-semibold">{list.length ? "Giao đến địa chỉ khác" : "Nhập địa chỉ giao hàng"}</span>
          </button>
        </div>
        {addrId === null && (
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <ShipField k="receiverName" label="Tên người nhận" ship={ship} errors={errors} onField={setField} onLeave={blurField} />
            <ShipField k="phoneNumber" label="Số điện thoại (10 số)" ship={ship} errors={errors} onField={setField} onLeave={blurField} />
            <ShipField
              k="shippingAddress"
              label={shippingOn ? "Số nhà, tên đường (VD: 12 Hàng Bạc)" : "Địa chỉ nhận hàng chi tiết"}
              className="col-span-2"
              ship={ship}
              errors={errors}
              onField={setField}
              onLeave={blurField}
            />
            {shippingOn && (
              <div id="f-area" className="col-span-2">
                <AddressPicker value={area} onChange={setArea} error={areaErr} />
              </div>
            )}
            <Link href="/account/profile?tab=addr" className="col-span-2 text-[12.5px] font-semibold text-ink underline underline-offset-4">
              Quản lý sổ địa chỉ →
            </Link>
          </div>
        )}
          </>
        )}
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder="Ghi chú cho cửa hàng (không bắt buộc)"
          className="mt-2.5 w-full resize-y rounded-card border border-line px-3 py-2.5 text-sm outline-none focus:border-brand"
        />

        <p className="mb-3 mt-5 text-[15px] font-medium text-navy">Phương thức thanh toán</p>
        <div className="flex flex-col gap-2">
          {(pickup ? PICKUP_PAYMENTS : PAYMENTS).map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setPay(m.key)}
              className={cn("flex gap-3 rounded-card border px-3.5 py-3 text-left", pay === m.key ? "border-brand" : "border-line")}
            >
              <span className="mt-0.5">
                <Radio checked={pay === m.key} />
              </span>
              <span>
                <span className="block text-[13.5px] font-semibold">{m.label}</span>
                <span className="mt-0.5 block text-[12.5px] text-muted2">{m.desc}</span>
              </span>
            </button>
          ))}
        </div>
        {pay === PaymentMethod.BankTransfer && (
          <div className="mt-2.5 rounded-card bg-surface px-3.5 py-3 text-[13px] leading-relaxed text-ink-2">
            {BANK_INFO}
            <br />
            Sau khi đặt hàng sẽ hiện mã QR chuyển khoản, đã điền sẵn số tiền và nội dung là mã đơn.
          </div>
        )}

        {pickup ? (
          <div className="mt-5 flex justify-between border-t border-line pt-4 text-sm">
            <span className="text-muted2">Phí giao hàng</span>
            <span className="font-semibold">Miễn phí</span>
          </div>
        ) : (
          shippingOn && (
            <>
              <div className="mt-5 flex justify-between border-t border-line pt-4 text-sm">
                <span className="text-muted2">Phí giao hàng (Giao Hàng Nhanh)</span>
                <span className="font-semibold">
                  {fee !== null
                    ? fee === 0 && freeByServer
                      ? "Miễn phí"
                      : formatVND(fee)
                    : feeErr
                      ? "—"
                      : cart.subTotal >= STORE_INFO.freeShipFromAmount
                        ? "Miễn phí"
                        : "Chọn khu vực để tính"}
                </span>
              </div>
              {cart.subTotal >= STORE_INFO.freeShipFromAmount ? (
                <p className="mt-1 text-[12.5px] text-ink">Đơn từ {STORE_INFO.freeShipFrom} được miễn phí giao hàng.</p>
              ) : (
                <p className="mt-1 text-[12.5px] text-muted2">
                  Mua thêm {formatVND(STORE_INFO.freeShipFromAmount - cart.subTotal)} để được miễn phí giao hàng.
                </p>
              )}
            </>
          )
        )}
        {!pickup && shippingOn && feeErr && (
          <p className="mt-1 text-[12.5px] text-danger">
            {feeErr}{" "}
            <button type="button" onClick={() => setFeeTry((n) => n + 1)} className="font-semibold underline underline-offset-2">
              Tính lại
            </button>
          </p>
        )}
        <div className={cn("flex items-baseline justify-between pt-4", pickup || shippingOn ? "" : "mt-5 border-t border-line")}>
          <span className="text-[15px] font-medium text-navy">Tổng thanh toán</span>
          <span className="text-[22px] font-semibold text-price">{formatVND(cart.subTotal + (pickup ? 0 : fee ?? 0))}</span>
        </div>
        {!cart.canCheckout && (
          <div className="mt-3">
            <FormAlert message="Một số sản phẩm trong giỏ không đủ hàng hoặc đã ngừng kinh doanh. Vui lòng cập nhật lại giỏ trước khi đặt hàng." />
          </div>
        )}
        {coErr && (
          <div className="mt-3">
            <FormAlert message={coErr} />
          </div>
        )}
        <button onClick={submit} disabled={!cart.canCheckout || placing || !session || feeLoading} className="hsv-btn-primary mt-3.5 h-[52px] w-full rounded-md text-[14.5px] uppercase tracking-[0.05em]">
          {placing ? "Đang đặt hàng…" : feeLoading ? "Đang tính phí giao hàng…" : "Đặt hàng"}
        </button>
      </div>
    </div>
  );
}

type ShipInfo = { receiverName: string; phoneNumber: string; shippingAddress: string };

/** Nhận tại cửa hàng: tên + số điện thoại người đến lấy, kèm địa chỉ / giờ mở cửa của cửa hàng. */
type FieldProps = {
  ship: ShipInfo;
  errors: FieldErrors<ShipKey>;
  onField: (k: ShipKey, v: string) => void;
  onLeave: (k: ShipKey) => void;
};

/** Ô nhập thông tin nhận hàng: bàn phím số cho SĐT, gợi ý tự điền của trình duyệt, lỗi hiện ngay dưới ô. */
function ShipField({ k, label, className, ship, errors, onField, onLeave }: FieldProps & { k: ShipKey; label: string; className?: string }) {
  const phone = k === "phoneNumber";
  return (
    <div className={className}>
      <input
        id={`f-${k}`}
        value={ship[k]}
        onChange={(e) => onField(k, e.target.value)}
        onBlur={() => onLeave(k)}
        placeholder={label}
        aria-label={label}
        aria-invalid={!!errors[k]}
        inputMode={phone ? "tel" : undefined}
        type={phone ? "tel" : "text"}
        autoComplete={phone ? "tel" : k === "receiverName" ? "name" : "street-address"}
        maxLength={phone ? 12 : k === "receiverName" ? 100 : 300}
        className={cn("hsv-input h-11 text-sm", errors[k] && "hsv-input-error")}
      />
      <FieldError message={errors[k]} />
    </div>
  );
}

function PickupInfo(props: FieldProps) {
  return (
    <>
      <p className="mb-3 text-[15px] font-medium text-navy">Người đến nhận hàng</p>
      <div className="grid grid-cols-2 gap-2.5">
        <ShipField k="receiverName" label="Tên người nhận" {...props} />
        <ShipField k="phoneNumber" label="Số điện thoại (10 số)" {...props} />
      </div>
      <div className="mt-3 rounded-card border border-line bg-white px-3.5 py-3 text-[13px] leading-relaxed text-ink-2">
        <p className="font-semibold text-ink">Cửa hàng Hồn Sừng Việt</p>
        <p className="mt-1 flex items-start gap-1.5">
          <MapPin className="mt-[3px] h-3.5 w-3.5 shrink-0" /> {STORE_INFO.address}
        </p>
        <p className="mt-0.5 flex items-start gap-1.5">
          <Clock className="mt-[3px] h-3.5 w-3.5 shrink-0" /> {STORE_INFO.hours}
        </p>
        <p className="mt-1.5 text-[12.5px] text-muted2">Cửa hàng sẽ báo khi hàng đã sẵn sàng. Khi đến nhận, đọc mã đơn hoặc số điện thoại đặt hàng.</p>
        <a href={MAP_URL} target="_blank" rel="noreferrer" className="mt-1.5 inline-block text-[12.5px] font-semibold text-ink underline underline-offset-4">
          Xem vị trí cửa hàng trên Google Maps →
        </a>
      </div>
    </>
  );
}

/** Hình minh họa giỏ trống: giá trưng bày trang sức (tượng bán thân) và vài hạt ngọc. */
function EmptyCartArt() {
  return (
    <svg viewBox="0 0 200 170" className="h-[150px] w-[180px]" aria-hidden>
      <defs>
        <linearGradient id="bust" x1="0" x2="1">
          <stop offset="0" stopColor="#e9ecf1" />
          <stop offset=".5" stopColor="#ffffff" />
          <stop offset="1" stopColor="#dde2e9" />
        </linearGradient>
      </defs>
      <ellipse cx="100" cy="150" rx="70" ry="10" fill="#eef1f5" />
      <path d="M70 40c0-14 13-22 30-22s30 8 30 22c0 10-6 14-6 22 0 14 14 22 14 44 0 18-16 30-38 30s-38-12-38-30c0-22 14-30 14-44 0-8-6-12-6-22z" fill="url(#bust)" stroke="#e2d9cd" />
      <ellipse cx="100" cy="30" rx="18" ry="6" fill="#f4f6f9" stroke="#e2d9cd" />
      <rect x="96" y="136" width="8" height="10" rx="2" fill="#e2d9cd" />
      <ellipse cx="100" cy="148" rx="20" ry="4" fill="#e2d9cd" />
      {[
        [52, 128, 5],
        [150, 132, 4.5],
        [64, 146, 4],
        [140, 150, 5],
      ].map(([x, y, r]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="#d8cec1" />
      ))}
      <path d="M150 52l2 5 5 2-5 2-2 5-2-5-5-2 5-2z M48 72l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5z" fill="#d8cec1" />
    </svg>
  );
}

export default function CartPage() {
  const router = useRouter();
  const back = () => (window.history.length > 1 ? router.back() : router.push("/products"));

  return (
    <div className="animate-hin bg-surface-2 px-3 pb-16 pt-6 sm:px-6 sm:pt-8">
      <div className="mx-auto max-w-[1120px] rounded-2xl bg-white px-4 pb-8 pt-5 sm:px-8">
        <div className="relative flex items-center justify-center">
          <button onClick={back} className="absolute left-0 flex items-center gap-1 text-[13.5px] text-ink-2 hover:text-navy">
            <ChevronLeft className="h-4 w-4" />
            Quay lại
          </button>
          <h1 className="text-[17px] font-medium text-navy sm:text-[18px]">Giỏ hàng</h1>
        </div>
        <div className="mt-4 flex justify-center border-b border-line-2 pb-5">
          <CheckoutSteps current={1} />
        </div>
        <div className="mt-6">
          <RequireCustomer>
            <CartView />
          </RequireCustomer>
        </div>
      </div>
    </div>
  );
}
