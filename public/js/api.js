/** Calls the server. Throws an Error whose message can be shown as it is. */
export async function api(method, path, body, options) {
  const headers = { 'X-Palestra': '1' }
  if (body !== undefined && !(body instanceof Blob)) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(body)
  }
  let res
  try {
    res = await fetch(`/api/${path}`, { method, headers, body, redirect: 'manual', ...options })
  } catch {
    throw Object.assign(new Error('Connessione assente.'), { offline: true })
  }
  // The login expired and the proxy redirects to it: only a page load can follow.
  if (res.type === 'opaqueredirect' || res.status === 401) {
    location.reload()
    return new Promise(() => {})
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Errore del server. Riprova.')
  return data
}
