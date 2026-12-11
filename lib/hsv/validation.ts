// Kiểm tra phía client cho phản hồi nhanh; backend vẫn validate lại và
// lỗi theo trường từ server (validationErrors) được ghép vào cùng form.

/** Di động Việt Nam: 10 số, đầu 03 / 05 / 07 / 08 / 09 (hoặc +84…). Phải khớp AppConsts.PhoneRegex ở backend. */
const PHONE_RE = /^(0|\+84)(3|5|7|8|9)\d{8}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** Họ tên: chữ cái (có dấu), khoảng trắng, dấu chấm, gạch nối, nháy đơn. */
const NAME_RE = /^\p{L}[\p{L}\s.'-]*$/u;

export const PHONE_HINT = "Số điện thoại gồm 10 số, bắt đầu bằng 03, 05, 07, 08 hoặc 09";

export function normalizePhone(value: string) {
  return value.replace(/[\s.-]/g, "");
}

/** Lọc khi gõ: chỉ giữ chữ số (và dấu + ở đầu), tối đa 12 ký tự. */
export function cleanPhoneInput(value: string) {
  const plus = value.trimStart().startsWith("+");
  return ((plus ? "+" : "") + value.replace(/\D/g, "")).slice(0, plus ? 12 : 10);
}

export function isValidPhone(value: string) {
  return PHONE_RE.test(normalizePhone(value));
}

export function isValidEmail(value: string) {
  return EMAIL_RE.test(value.trim());
}

/** Tối thiểu 6 ký tự, có cả chữ và số. */
export function isStrongPassword(value: string) {
  return value.length >= 6 && /\d/.test(value) && /[a-zA-Z]/.test(value);
}

/** Lỗi của ô Tên người nhận ("" = hợp lệ). */
export function checkReceiverName(value: string) {
  const v = value.trim().replace(/\s+/g, " ");
  if (!v) return "Vui lòng nhập tên người nhận";
  if (v.length < 2) return "Tên quá ngắn";
  if (v.length > 100) return "Tên tối đa 100 ký tự";
  if (!NAME_RE.test(v)) return "Tên chỉ gồm chữ cái, không có số hay ký tự đặc biệt";
  return "";
}

/** Lỗi của ô Số điện thoại ("" = hợp lệ). */
export function checkPhone(value: string) {
  if (!value.trim()) return "Vui lòng nhập số điện thoại";
  return isValidPhone(value) ? "" : PHONE_HINT;
}

/** Lỗi của ô Số nhà, tên đường ("" = hợp lệ): ít nhất 2 từ, có chữ cái — chặn kiểu "abc", "123". */
export function checkStreet(value: string) {
  const v = value.trim().replace(/\s+/g, " ");
  if (!v) return "Vui lòng nhập số nhà, tên đường";
  if (v.length < 6 || v.split(" ").length < 2 || !/\p{L}{2,}/u.test(v))
    return "Địa chỉ chưa rõ — nhập số nhà và tên đường / thôn, ví dụ: 12 Hàng Bạc";
  if (v.length > 300) return "Địa chỉ tối đa 300 ký tự";
  return "";
}

export type FieldErrors<K extends string = string> = Partial<Record<K, string>>;
