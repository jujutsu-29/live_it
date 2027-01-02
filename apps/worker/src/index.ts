import { db } from "@liveit/db";
import express from "express";
import { timingSafeEqual } from "node:crypto";
import { S3Client, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { addStreamJob, stopStreamJob, hasStreamJob } from "./queue.js";
import type { StreamTarget } from "./stream.js";

import { pollEvents } from "./events.js";
import { pollSchedule, pollPlans } from "./scheduler.js";
import { probeRouter } from "./probe.js";
import { playlistRouter } from "./playlist.js";
import { ingestRouter } from "./ingest.js";
import { multistreamRouter } from "./multistream.js";
import { recorderRouter } from "./recorder.js";
import { telemetryRouter } from "./telemetry/router.js";
import {
  WorkerRegistry,
  PlacementEngine,
  GracefulDrainController,
  createClusterRouter,
} from "./cluster/index.js";
const app = express();
const s3 = new S3Client({region:process.env.AWS_REGION});
const configured = () => Boolean(process.env.DATABASE_URL && process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY && process.env.AWS_REGION && process.env.AWS_S3_BUCKET && process.env.WORKER_TOKEN);
app.disable("x-powered-by");
app.use(express.json({limit:"16kb"}));
app.get("/",(_req,res)=>res.json({running:true}));
app.get("/ready",(_req,res)=>{res.status(configured()?200:503).json({configured:configured()})});
app.use((req,res,next)=>{
  const expected=Buffer.from("Bearer "+(process.env.WORKER_TOKEN||""));
  const presented=Buffer.from(req.headers.authorization||"");
  if (!process.env.WORKER_TOKEN || expected.length!==presented.length || !timingSafeEqual(expected,presented)){
    res.status(401).json({error:"Unauthorized"});return;
  }
  if (!configured()){res.status(503).json({error:"Worker not configured"});return;}
  next();
});
app.post("/health",async (_req,res)=>{
  try { await db.$queryRaw`SELECT 1`; res.json({ready:true}); }
  catch { res.status(503).json({error:"Database unavailable"}); }
});
function valid(id:unknown):id is string {return typeof id==="string" && /^[a-zA-Z0-9_-]{1,100}$/.test(id)}
async function ownedVideo(body:any) {
  const {id,userId}=body||{};
  if(!valid(id)||!valid(userId)) return null;
  return db.video.findFirst({where:{id,userId}});
}
function ownedObject(key:string,userId:string) {return key.startsWith("uploads/"+userId+"/sg-")}

app.post("/start-stream",async(req,res)=>{
  try{
    const video=await ownedVideo(req.body);
    const streamKey=req.body?.streamKey;
    const rawOverlay=req.body?.overlayConfig;
    const overlayConfig=rawOverlay && typeof rawOverlay==="object" && rawOverlay.enabled===true ? rawOverlay : undefined;
    let destinations: StreamTarget[] | undefined;
    if (req.body?.destinations !== undefined) {
      if (!Array.isArray(req.body.destinations)) {
        res.status(400).json({error:"Invalid destinations"});return;
      }
      const parsed: StreamTarget[] = [];
      for (const item of req.body.destinations) {
        if (
          !item ||
          typeof item !== "object" ||
          typeof item.rtmpUrl !== "string" ||
          typeof item.streamKey !== "string"
        ) {
          res.status(400).json({error:"Invalid destination"});return;
        }
        const rtmpUrl = item.rtmpUrl.trim();
        const targetKey = item.streamKey.trim();
        if (
          !rtmpUrl ||
          (!rtmpUrl.startsWith("rtmp://") && !rtmpUrl.startsWith("rtmps://")) ||
          !targetKey
        ) {
          res.status(400).json({error:"Invalid destination"});return;
        }
        parsed.push({
          platform: typeof item.platform === "string" && item.platform.trim() ? item.platform.trim() : "custom",
          ...(typeof item.label === "string" && item.label.trim() ? { label: item.label.trim() } : {}),
          rtmpUrl,
          streamKey: targetKey,
        });
      }
      if (parsed.length > 0) destinations = parsed;
    }
    if(!video || !video.s3Key || !ownedObject(video.s3Key,video.userId)){res.status(404).json({error:"Video not found"});return}
    if(typeof streamKey!=="string"||!/^[A-Za-z0-9_-]{10,200}$/.test(streamKey)){res.status(400).json({error:"Invalid stream key"});return}
    if (!addStreamJob({id:video.id,userId:video.userId,s3Key:video.s3Key,streamKey,title:video.title,overlayConfig,destinations})) {
      res.status(409).json({error:"Stream is already active or queued"});return;
    }
    res.status(202).json({status:"processing_started"});
  }catch {res.status(500).json({error:"Failed to queue stream"});}
});
app.post("/stop-stream",async(req,res)=>{
  try {
    const video=await ownedVideo(req.body);
    if(!video){res.status(404).json({error:"Video not found"});return}
    await stopStreamJob(video.id);
    await db.video.updateMany({where:{id:video.id,userId:video.userId},data:{status:"stopped",live_stoppedAt:new Date()}});
    res.json({status:"stream stopped"});
  }catch {res.status(500).json({error:"Failed to stop stream"});}
});
app.post("/delete-video",async(req,res)=>{
  try {
    const video=await ownedVideo(req.body);
    if(!video){res.status(404).json({error:"Video not found"});return}
    if(hasStreamJob(video.id)||video.status==="streaming"){res.status(409).json({error:"Stop the stream first"});return}
    if (video.s3Key && !ownedObject(video.s3Key, video.userId)){res.status(409).json({error:"Legacy video requires migration"});return}
    for(const key of [video.s3Key,video.thumbnail]){
      if(key && ownedObject(key,video.userId)) await s3.send(new DeleteObjectCommand({Bucket:process.env.AWS_S3_BUCKET!,Key:key}));
    }
    await db.video.delete({where:{id:video.id,userId:video.userId}});
    res.json({status:"deleted"});
  }catch {res.status(500).json({error:"Failed to delete video"});}
});
app.use(probeRouter);
app.use(playlistRouter);
app.use(ingestRouter);
app.use(multistreamRouter);
app.use(recorderRouter);
app.use(telemetryRouter);

const workerId = process.env.WORKER_ID || `worker-${process.pid}`;
const clusterRegistry = new WorkerRegistry();
const clusterPlacement = new PlacementEngine(clusterRegistry);
const drainController = new GracefulDrainController({
  workerId,
  registry: clusterRegistry,
  placement: clusterPlacement,
  getActiveStreamIds: () => [],
  stopStream: (id) => stopStreamJob(id),
});
drainController.installSignalHandlers();

app.use(
  createClusterRouter({
    workerId,
    registry: clusterRegistry,
    placement: clusterPlacement,
    drainController,
    getActiveStreamCount: () => 0,
  }),
);
app.listen(Number(process.env.PORT||4000),"127.0.0.1",()=>console.log("LiveIt worker started"));

if (configured() && process.env.STREAM_KEY_ENCRYPTION_KEY) {
  void pollPlans();
  void pollSchedule();
  void pollEvents();
}
