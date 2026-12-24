// Tiny fetch client with automatic access-token refresh.

const SESSION_KEY = 'xcrow.session';

export function loadSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY)) || null;
  } catch {
    return null;
  }
}

export function saveSession(session) {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEY);
}

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function rawRequest(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) {
    const message = json?.error?.message || `Request failed (${res.status})`;
    throw new ApiError(message, res.status, json?.error?.code);
  }
  return json;
}

let refreshing = null;

function broadcastSession(session) {
  window.dispatchEvent(new CustomEvent('xcrow:session', { detail: session }));
}

export async function request(path, options = {}) {
  const session = loadSession();
  try {
    return await rawRequest(path, { ...options, token: session?.accessToken });
  } catch (err) {
    if (err.status === 401 && session?.refreshToken && !options.noRefresh) {
      refreshing ||= rawRequest('/api/auth/refresh', {
        method: 'POST',
        body: { refreshToken: session.refreshToken },
      })
        .then((data) => {
          saveSession(data);
          broadcastSession(data);
          return data;
        })
        .finally(() => {
          refreshing = null;
        });
      const data = await refreshing;
      return rawRequest(path, { ...options, token: data.accessToken });
    }
    throw err;
  }
}

export const api = {
  get: (path) => request(path),
  post: (path, body) => request(path, { method: 'POST', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  raw: rawRequest,
};
