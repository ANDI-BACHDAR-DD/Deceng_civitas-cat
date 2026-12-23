/** Sends JSON to one of our own routes. Errors come back as text that can be shown. */
export async function post<T>(url: string, body: object = {}, timeoutMs = 30_000): Promise<{ data: T; error?: undefined } | { data?: undefined; error: string }> {
  try {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    const reply = (await response.json()) as T & { ok: boolean; error?: { message: string } };
    return reply.ok ? { data: reply } : { error: reply.error?.message ?? "Ada masalah di server kami. Coba lagi sebentar lagi." };
  } catch {
    return { error: "Server tidak bisa dihubungi. Periksa koneksimu, lalu coba lagi." };
  }
}
