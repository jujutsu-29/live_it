import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
const s3 = new S3Client({region:process.env.AWS_REGION});
const root=path.join(os.homedir(),"video_downloads");

export async function downloadVideo(s3Key:string,signal?:AbortSignal):Promise<string>{
  if(!s3Key.startsWith("uploads/")) throw new Error("Invalid object key");
  fs.mkdirSync(root,{recursive:true,mode:0o700});
  const file=path.join(root,randomUUID()+".mp4");
  try {
    const response=await s3.send(new GetObjectCommand({Bucket:process.env.AWS_S3_BUCKET!,Key:s3Key}),{abortSignal:signal});
    if(!response.Body)throw new Error("Missing object body");
    await pipeline(response.Body as Readable,fs.createWriteStream(file,{mode:0o600}),{signal});
    return file;
  }catch(e){fs.rmSync(file,{force:true});throw e}
}
export function startStreaming(streamKey:string,file:string):ChildProcess {
  // Keep FFmpeg diagnostic output private: an ingest URL can include the secret stream key.
  return spawn("ffmpeg",["-nostdin","-hide_banner","-loglevel","error","-re","-stream_loop","-1","-i",file,"-c:v","copy","-c:a","copy","-f","flv",`rtmps://a.rtmps.youtube.com:443/live2/${streamKey}`],{stdio:["ignore","ignore","ignore"]});
}
