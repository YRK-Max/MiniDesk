/** @param {string} id */
function $(id) {
  const element = document.getElementById(id)
  if (!element) throw Error('Missing element ' + id)
  return element
}
/** @param {string} s */
const q = (s) => document.querySelector(s)
/** @param {string} path */
const post = (path, body = '') => fetch(path, { method: 'POST', body })
/** @param {string} path */
const socket = (path) => new WebSocket(new URL(path, document.baseURI).href.replace(/^http/, 'ws'))
/** @param {WebSocket|null|undefined} s @param {unknown} m */
function send(s, m) {
  if (s?.readyState === 1) s.send(JSON.stringify(m))
}
export { $, q, post, socket, send }
