function getCsrf(): string | undefined {
  const meta = document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement | null;
  return meta?.content;
}

async function request<T = any>(url: string, body?: any, init?: RequestInit): Promise<T> {
  const headers: HeadersInit = { "X-Requested-With": "XMLHttpRequest" };
  const csrf = getCsrf();
  if (csrf) headers["RequestVerificationToken"] = csrf;

  const isFormData = body instanceof FormData;
  const res = await fetch(url, {
    method: "POST",
    credentials: "same-origin",
    headers: isFormData ? headers : { ...headers, "Content-Type": "application/json" },
    body: isFormData ? body : body ? JSON.stringify(body) : undefined,
    ...init
  });

  if (!res.ok) throw new Error(await res.text());
  const ct = res.headers.get("content-type") || "";
  return ct.includes("application/json") ? (await res.json()) : ((await res.text()) as any);
}

export const api = {
  postJSON: <T = any>(url: string, data?: any) => request<T>(url, data),
  postHTML: (url: string, data?: any) => request<string>(url, data),
  postBlob: async (url: string, data?: any) => {
    const res = await fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-Requested-With": "XMLHttpRequest", ...(getCsrf() && { RequestVerificationToken: getCsrf()! }) },
      body: data instanceof FormData ? data : JSON.stringify(data ?? {})
    });
    if (!res.ok) throw new Error(await res.text());
    return await res.blob();
  }
};
