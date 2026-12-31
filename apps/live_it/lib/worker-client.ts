import "server-only";
import { request } from "node:https";
import { X509Certificate } from "node:crypto";

/** The worker's certificate is explicitly trusted. The client never sends credentials over HTTP. */
export async function workerRequest(path: string, body: Record<string, unknown>): Promise<{status: number; data: any}> {
  const base = process.env.WORKER_URL;
  const token = process.env.WORKER_TOKEN;
  const encoded = process.env.WORKER_TLS_CERT_BASE64;
  if (!base || !token || !encoded) throw new Error("Worker is not configured");
  const target = new URL(path, base);
  if (target.protocol !== "https:" || target.origin !== new URL(base).origin)
    throw new Error("Invalid worker URL");
  const cert = Buffer.from(encoded, "base64").toString("utf8");
  new X509Certificate(cert);
  const payload = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = request(target, {
      method: "POST", ca: cert, rejectUnauthorized: true,
      headers: {authorization: `Bearer ${token}`, "content-type": "application/json", "content-length": Buffer.byteLength(payload)},
    }, (res) => {
      let response = "";
      res.setEncoding("utf8");
      res.on("data", chunk => {
        response += chunk;
        if (response.length > 65536) req.destroy(new Error("Worker response too large"));
      });
      res.on("end", () => {
        try { resolve({status: res.statusCode || 502, data: JSON.parse(response)}); }
        catch { resolve({status: res.statusCode || 502, data: {error: "Worker request failed"}}); }
      });
      res.on("error", reject);
    });
    req.setTimeout(10000, () => req.destroy(new Error("Worker timeout")));
    req.on("error", reject);
    req.end(payload);
  });
}

export async function callWorker(path:string, payload:Record<string,unknown>){
  try{
    const {status,data}=await workerRequest(path,payload)
    return {status,data,ok:status>=200&&status<300,error:data?.error as string|undefined}
  }catch{return {status:502,ok:false,data:null,error:"Unable to reach broadcast worker"}}
}
