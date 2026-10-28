export interface MiniappUser {
  fid: number
  username?: string
  displayName?: string
  pfpUrl?: string
}

export interface MiniappCast {
  author: MiniappUser
  hash: string
  parentHash?: string
  parentFid?: number
  timestamp?: number
  mentions?: MiniappUser[]
  text: string
  embeds?: string[]
  channelKey?: string
}

export interface CastEmbedLocationContext {
  type: "cast_embed"
  embed: string
  cast: MiniappCast
}

export interface CastShareLocationContext {
  type: "cast_share"
  cast: MiniappCast
}

export interface NotificationLocationContext {
  type: "notification"
  notification: {
    notificationId: string
    title: string
    body: string
  }
}

export interface LauncherLocationContext {
  type: "launcher"
}

export interface ChannelLocationContext {
  type: "channel"
  channel: {
    key: string
    name: string
    imageUrl?: string
  }
}

export type LocationContext =
  | CastEmbedLocationContext
  | CastShareLocationContext
  | NotificationLocationContext
  | LauncherLocationContext
  | ChannelLocationContext

export interface AccountLocation {
  placeId: string
  description: string
}

export interface UserContext {
  fid: number
  username?: string
  displayName?: string
  pfpUrl?: string
  pfp?: string // Alternative field name
  bio?: string
  location?: AccountLocation
}

export interface SafeAreaInsets {
  top: number
  bottom: number
  left: number
  right: number
}

export interface FrameNotificationDetails {
  url: string
  token: string
}

export interface ClientContext {
  clientFid: number
  added: boolean
  safeAreaInsets?: SafeAreaInsets
  notificationDetails?: FrameNotificationDetails
}

export interface FrameContext {
  user: UserContext
  location?: LocationContext
  client: ClientContext
}
