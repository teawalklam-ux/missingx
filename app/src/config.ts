// 环境配置：云端 Supabase 连接信息
// 用户填入后即可启用同步；留空则 App 以纯本地模式运行（离线可用）

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL ?? ''
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY ?? ''

const isolatedPreview = import.meta.env.DEV && new URLSearchParams(location.search).get('preview') === 'isolated'
export const isCloudConfigured = !isolatedPreview && Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)

export const APP_VERSION = '1.3.3'
export const DB_NAME = 'guiwei.db'
