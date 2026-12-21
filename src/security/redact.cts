const knownToken = /\b(?:sk-[\w-]{16,}|gh[pousr]_[\w]{20,}|github_pat_[\w]{20,}|AKIA[A-Z0-9]{16})/g
// Best-effort display filtering. Never rewrite user input or navigation requests.
const mask = (value: string) => '*'.repeat(value.length)
function redact(text: string) {
  return text
    .replace(knownToken, mask)
    .replace(
      /(\bBearer[ \t]+|(?:\b(?:password|passwd|secret|(?:access_|refresh_)?token|api[_-]?key|client_secret)|密码)["']?[ \t]*[:=][ \t]*["']?)([^\s"'&,;\x00-\x1f]+)/gi,
      (_, label: string, value: string) => label + mask(value)
    )
}
function displayUrl(url: string) {
  return url
    .replace(/^(https?:\/\/)[^/?#@]+@/i, '$1***@')
    .replace(
      /([?&#](?:code|key|session(?:id)?|auth|signature|id_token|client_secret|access_token|token|refresh_token|password|api[_-]?key)=)[^&#]+/gi,
      '$1***'
    )
    .replace(knownToken, mask)
}
const api = { redact, displayUrl }
export type API = typeof api
module.exports = api
