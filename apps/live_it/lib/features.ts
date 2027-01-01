export const isStaging =
  process.env.NEXT_PUBLIC_APP_ENV === "staging" ||
  process.env.NEXT_PUBLIC_ENABLE_BETA_FEATURES === "true"

export const features = {
  studio: isStaging,
  schedule: true,
  youtubeLinks: isStaging,
  legacyVideoList: isStaging,
  forgotPassword: isStaging,
  videoDownload: isStaging,
  notifications: isStaging,
  reducedMotion: isStaging,
  paidPlans: isStaging,
  playlists: true,
  obsRelay: isStaging,
  destinations: isStaging,
  recordings: isStaging,
  unifiedChat: isStaging,
  overlays: isStaging,
  streamHealth: true,
  creatorGrowth: true,
  audienceAnalytics: isStaging,
  billing: isStaging,
  aiPostProd: isStaging,
  teamWorkspaces: isStaging,
  privateWebinars: isStaging,
} as const

export type FeatureFlag = keyof typeof features
