export const passwordHint =
  '密码须为 10–128 个字符，包含大写字母、小写字母、数字和特殊字符，首尾不能有空格。'
/** @param {unknown} value */
export function validPassword(value) {
  return (
    typeof value === 'string' &&
    value.length <= 128 &&
    Array.from(value).length >= 10 &&
    value === value.trim() &&
    !/[\r\n]/.test(value) &&
    /[A-Z]/.test(value) &&
    /[a-z]/.test(value) &&
    /[0-9]/.test(value) &&
    /[\p{P}\p{S}]/u.test(value)
  )
}
