"use server";

import { db } from "@liveit/db";
import { auth } from "@/lib/auth";
import { encrypt } from "@/lib/stream-key";


export const updateProfile = async (profile: {
    streamKey: string | null;
    youtubeUserName: string | null;
}, userId: string) => {
    const session = await auth();
    if (!userId || session?.user?.id !== userId) throw new Error("Unauthorized");

    let encryptStreamKey;

    if(profile.streamKey) {
        encryptStreamKey = await encrypt(profile.streamKey);
    }
    return db.user.update({
        where: { id: userId },
        data: {
            ...(profile.streamKey ? {streamKey:encryptStreamKey} : {}),
            youtubeUserName: profile.youtubeUserName,
        },
        select: {id:true},
    });
}

export async function getOwnStreamSettings() {
    const session = await auth();
    if (!session?.user?.id) return {hasKey:false,youtubeUserName:null};
    const user = await db.user.findUnique({where:{id:session.user.id},select:{streamKey:true,youtubeUserName:true}});
    return {hasKey:Boolean(user?.streamKey),youtubeUserName:user?.youtubeUserName??null};
}

export async function hasOwnStreamKey() { return (await getOwnStreamSettings()).hasKey; }
