"use client";

import { useEffect } from "react";
import { useApi } from "@/hooks/use-api";
import { shippingApi } from "@/lib/api/services";
import { SearchSelect } from "./search-select";

/** Địa chỉ hành chính mới 2 cấp (sau sáp nhập 01/07/2025): Tỉnh / Thành phố → Phường / Xã, không còn Quận / Huyện. */
export type Area = { provinceId: number | null; wardCode: string };
export const EMPTY_AREA: Area = { provinceId: null, wardCode: "" };

/** Chọn Tỉnh / Phường (ô có tìm kiếm) theo danh mục của đơn vị vận chuyển (phường tải khi đã chọn tỉnh). */
export function AddressPicker({ value, onChange, error }: { value: Area; onChange: (a: Area) => void; error?: string }) {
  const provinces = useApi(() => shippingApi.getProvinces(), []);
  const wards = useApi(
    () => (value.provinceId ? shippingApi.getWards(value.provinceId) : Promise.resolve([])),
    [value.provinceId]
  );

  // Danh mục đổi (hiếm) làm lựa chọn cũ không còn hợp lệ → bỏ chọn thay vì gửi mã sai.
  useEffect(() => {
    if (value.wardCode && wards.data && !wards.data.some((w) => w.code === value.wardCode)) onChange({ ...value, wardCode: "" });
  }, [wards.data, value, onChange]);

  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      <SearchSelect
        ariaLabel="Tỉnh / Thành phố"
        placeholder="Tỉnh / Thành phố"
        value={value.provinceId ? String(value.provinceId) : ""}
        options={(provinces.data ?? []).map((p) => ({ value: String(p.id), label: p.name }))}
        loading={!provinces.data && !provinces.error}
        invalid={!!error && !value.provinceId}
        onChange={(v) => onChange({ provinceId: v ? Number(v) : null, wardCode: "" })}
      />
      <SearchSelect
        ariaLabel="Phường / Xã"
        placeholder={value.provinceId ? "Phường / Xã" : "Chọn tỉnh trước"}
        value={value.wardCode}
        options={(wards.data ?? []).map((w) => ({ value: w.code, label: w.name }))}
        loading={!!value.provinceId && !wards.data && !wards.error}
        disabled={!value.provinceId}
        invalid={!!error && !!value.provinceId && !value.wardCode}
        onChange={(v) => onChange({ ...value, wardCode: v })}
      />
      {(provinces.error || wards.error) && (
        <p className="text-[12.5px] text-danger sm:col-span-2">Không tải được danh mục địa chỉ. Vui lòng tải lại trang.</p>
      )}
      {error && <p className="text-[12.5px] text-danger sm:col-span-2">{error}</p>}
    </div>
  );
}
