const $ = (id) => document.getElementById(id),
  q = (s) => document.querySelector(s)
const post = (path, body = '') => fetch(path, { method: 'POST', body })
const socket = (path) => new WebSocket(new URL(path, document.baseURI).href.replace(/^http/, 'ws'))
function send(s, m) {
  if (s?.readyState === 1) s.send(JSON.stringify(m))
}
export { $, q, post, socket, send }
