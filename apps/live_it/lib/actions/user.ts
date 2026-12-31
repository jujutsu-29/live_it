"use server";

import { db } from "@liveit/db";
import { encrypt } from "./crypto";

export const getUserStreamKey = async (userId: string) => {
    if (!userId) return null;
    const user = await db.user.findUnique({
        where: { id: userId },
        select: {
            streamKey: true,
            youtubeUserName: true,
            accounts: {
                where: { provider: "youtube-live" },
                select: {
                    providerAccountId: true,
                },
                take: 1,
            },
        },
    });

    if (!user) return null;

    const youtubeAccount = user.accounts[0] ?? null;

    return {
        streamKey: user.streamKey,
        youtubeUserName: user.youtubeUserName,
        youtubeConnected: Boolean(youtubeAccount),
        youtubeChannelId: youtubeAccount?.providerAccountId ?? null,
    };
};

export const updateProfile = async (
    profile: {
        streamKey: string | null;
        youtubeUserName?: string | null;
    },
    userId: string,
) => {
    if (!userId) return null;

    let encryptStreamKey: string | null = null;

    if (profile.streamKey) {
        encryptStreamKey = await encrypt(profile.streamKey);
    }

    return db.user.update({
        where: { id: userId },
        data: {
            streamKey: encryptStreamKey,
            ...(profile.youtubeUserName !== undefined
                ? { youtubeUserName: profile.youtubeUserName }
                : {}),
        },
    });
};
