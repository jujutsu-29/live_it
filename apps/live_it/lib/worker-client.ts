import https from "https"
import axios from "axios"

export interface WorkerResponse<T = Record<string, unknown>> {
  ok: boolean
  status: number
  data: T
  error?: string
}

function getWorkerBaseUrl(): string {
  const raw = process.env.WORKER_URL || process.env.NEXT_PUBLIC_API_URL
  if (!raw) {
    throw new Error("Worker URL is not configured (set WORKER_URL)")
  }
  return raw.replace(/\/+$/, "")
}

function getWorkerHttpsAgent(url: string): https.Agent | undefined {
  const certBase64 = process.env.WORKER_TLS_CERT_BASE64
  if (!certBase64 || !url.startsWith("https://")) {
    return undefined
  }

  const ca = Buffer.from(certBase64, "base64")
  return new https.Agent({ ca })
}

export async function callWorker<T = Record<string, unknown>>(
  path: string,
  payload: Record<string, unknown>,
  options?: { method?: "POST" | "GET" | "DELETE"; timeoutMs?: number },
): Promise<WorkerResponse<T>> {
  const baseUrl = getWorkerBaseUrl()
  const normalizedPath = path.startsWith("/") ? path : `/${path}`
  const url = `${baseUrl}${normalizedPath}`

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  }

  const token = process.env.WORKER_TOKEN
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  const httpsAgent = getWorkerHttpsAgent(url)

  try {
    const response = await axios.request<T>({
      url,
      method: options?.method ?? "POST",
      headers,
      data: payload,
      timeout: options?.timeoutMs ?? 15000,
      httpsAgent,
      validateStatus: () => true,
    })

    const ok = response.status >= 200 && response.status < 300
    let errorMessage: string | undefined

    if (!ok) {
      if (typeof response.data === "string" && response.data.trim()) {
        errorMessage = response.data.trim()
      } else if (
        response.data &&
        typeof response.data === "object" &&
        "error" in response.data &&
        typeof (response.data as { error?: unknown }).error === "string"
      ) {
        errorMessage = (response.data as { error: string }).error
      } else {
        errorMessage = `Worker request failed with status ${response.status}`
      }
    }

    return {
      ok,
      status: response.status,
      data: response.data,
      error: errorMessage,
    }
  } catch (error) {
    console.error(`Worker request failed (${normalizedPath}):`, error)
    return {
      ok: false,
      status: 502,
      data: {} as T,
      error: "Unable to reach broadcast worker. Please try again shortly.",
    }
  }
}
