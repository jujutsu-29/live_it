export const isStaging =
  process.env.NEXT_PUBLIC_APP_ENV === "staging" ||
  process.env.NEXT_PUBLIC_ENABLE_BETA_FEATURES === "true"

export const features = {
  studio: isStaging,
  schedule: isStaging,
  youtubeLinks: isStaging,
  videoDownload: false,
} as const

export type FeatureFlag = keyof typeof features
