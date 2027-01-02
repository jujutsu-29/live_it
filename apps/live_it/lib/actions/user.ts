"use server";

import { db } from "@liveit/db";
import { auth } from "@/lib/auth";
import { createPrismaBillingStore, resolveEffectiveUserQuotas } from "@/lib/billing/subscriptions";
import { encrypt } from "@/lib/stream-key";

async function canUseManualStreamKey(userId: string): Promise<boolean> {
    const store = createPrismaBillingStore(db);
    const quotas = await resolveEffectiveUserQuotas(userId, store);
    return quotas.isPaidActive;
}

export const updateProfile = async (
    profile: {
        streamKey: string | null;
        youtubeUserName?: string | null;
    },
    userId: string,
) => {
    const session = await auth();
    if (!userId || session?.user?.id !== userId) throw new Error("Unauthorized");

    let encryptStreamKey: string | undefined;

    if (profile.streamKey) {
        const allowManual = await canUseManualStreamKey(userId);
        if (!allowManual) {
            throw new Error(
                "Free plan accounts must connect YouTube via 1-click OAuth. Upgrade to Creator or Pro Studio to enter a manual stream key.",
            );
        }
        encryptStreamKey = await encrypt(profile.streamKey);
    }

    return db.user.update({
        where: { id: userId },
        data: {
            ...(profile.streamKey ? { streamKey: encryptStreamKey } : {}),
            ...(profile.youtubeUserName !== undefined
                ? { youtubeUserName: profile.youtubeUserName }
                : {}),
        },
        select: { id: true },
    });
};

export async function getOwnStreamSettings() {
    const session = await auth();
    if (!session?.user?.id) {
        return {
            hasKey: false,
            youtubeUserName: null,
            youtubeConnected: false,
            youtubeChannelId: null,
            allowManualStreamKey: false,
        };
    }

    const [user, allowManualStreamKey] = await Promise.all([
        db.user.findUnique({
            where: { id: session.user.id },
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
        }),
        canUseManualStreamKey(session.user.id),
    ]);

    const youtubeAccount = user?.accounts[0] ?? null;

    return {
        hasKey: Boolean(user?.streamKey),
        youtubeUserName: user?.youtubeUserName ?? null,
        youtubeConnected: Boolean(youtubeAccount),
        youtubeChannelId: youtubeAccount?.providerAccountId ?? null,
        allowManualStreamKey,
    };
}

export async function hasOwnStreamKey() {
    return (await getOwnStreamSettings()).hasKey;
}
