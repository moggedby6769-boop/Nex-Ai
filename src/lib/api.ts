const TOKEN_STORAGE_KEY = 'nex_session_token';
let inMemoryBearerToken: string | null = null;

export function setInMemoryToken(token: string | null) {
  inMemoryBearerToken = token;
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Cookie-based authentication remains available when storage is restricted.
  }
}

export function getInMemoryToken(): string | null {
  if (inMemoryBearerToken) return inMemoryBearerToken;
  try {
    inMemoryBearerToken = localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    inMemoryBearerToken = null;
  }
  return inMemoryBearerToken;
}

export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'NEX');
  const sessionToken = getInMemoryToken();
  if (sessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${sessionToken}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const text = await res.text();
  let data: any = {};
  let invalidJson = false;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    invalidJson = true;
    const looksLikeHtml = /^\s*<!doctype html|^\s*<html/i.test(text);
    data = { error: looksLikeHtml
      ? 'Preview вернул HTML вместо JSON API-ответа. Проверь, что сервер NEX перезапущен и загружена ветка nex-fixes.'
      : (text || 'Unexpected server response') };
  }

  if (!res.ok || invalidJson) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      data?: any;
    };
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data as T;
}

export function uploadFileWithProgress(
  endpoint: '/api/upload' | '/api/upload-avatar',
  file: File | Blob,
  filename: string,
  onProgress?: (percent: number) => void
): Promise<{ url: string; name: string; mime: string; size: number }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint, true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'NEX');
    const sessionToken = getInMemoryToken();
    if (sessionToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${sessionToken}`);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed);
        } else {
          reject(new Error(parsed.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error('Upload failed'));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during upload'));

    const form = new FormData();
    form.append('file', file, filename);
    xhr.send(form);
  });
}
