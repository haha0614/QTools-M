/**
 * 「运行状态」页纯格式化工具（无副作用，不依赖 Vue / Element Plus）。
 * 时间 / uptime / 字节数 / Windows 计划任务结果码 / 错误描述 统一收敛在这里。
 */

function pad2(n) {
  return String(n).padStart(2, '0')
}

function trimFixed(n) {
  return (Math.round(n * 100) / 100).toFixed(2).replace(/\.?0+$/, '')
}

function toDate(value) {
  if (value === null || value === undefined || value === '') return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof value === 'number' && Number.isFinite(value)) {
    // 10 位秒级与 13 位毫秒级时间戳都兼容
    return new Date(value >= 1e12 ? value : value * 1000)
  }
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!text) return null
  // 带显式时区（Z / +08:00）的 ISO 串交给 Date 解析后按本地时间展示
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
    const plain = text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/)
    if (plain) {
      const frac = text.match(/\.(\d{1,3})/)
      const dt = new Date(
        Number(plain[1]),
        Number(plain[2]) - 1,
        Number(plain[3]),
        Number(plain[4]),
        Number(plain[5]),
        Number(plain[6]),
        frac ? Number(frac[1].padEnd(3, '0')) : 0
      )
      return Number.isNaN(dt.getTime()) ? null : dt
    }
  }
  const dt = new Date(text)
  return Number.isNaN(dt.getTime()) ? null : dt
}

/** 统一格式化为 yyyy-MM-dd HH:mm:ss；watchdog 接口给的 'yyyy-MM-dd HH:mm:ss' 原样返回 */
export function formatDateTime(value) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value.trim())) {
    return value.trim()
  }
  const dt = toDate(value)
  if (!dt) return typeof value === 'string' ? value : '—'
  return [
    dt.getFullYear(),
    '-',
    pad2(dt.getMonth() + 1),
    '-',
    pad2(dt.getDate()),
    ' ',
    pad2(dt.getHours()),
    ':',
    pad2(dt.getMinutes()),
    ':',
    pad2(dt.getSeconds())
  ].join('')
}

/** 运行时长：来自 status.uptimeSec（秒） */
export function formatUptime(seconds) {
  if (seconds === null || seconds === undefined || seconds === '') return '—'
  const total = Math.floor(Number(seconds))
  if (!Number.isFinite(total) || total < 0) return '—'
  if (total < 60) return `${total} 秒`
  const days = Math.floor(total / 86400)
  const hours = Math.floor((total % 86400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (days > 0) return `${days} 天 ${hours} 小时 ${minutes} 分`
  if (hours > 0) return `${hours} 小时 ${minutes} 分 ${secs} 秒`
  return `${minutes} 分 ${secs} 秒`
}

/** 字节数：B / KB / MB / GB */
export function formatBytes(bytes) {
  if (bytes === null || bytes === undefined || bytes === '') return '—'
  const n = Number(bytes)
  if (!Number.isFinite(n) || n < 0) return '—'
  if (n < 1024) return `${Math.round(n)} B`
  const kb = n / 1024
  if (kb < 1024) return `${trimFixed(kb)} KB`
  const mb = kb / 1024
  if (mb < 1024) return `${trimFixed(mb)} MB`
  return `${trimFixed(mb / 1024)} GB`
}

/** 延迟：毫秒 */
export function formatLatency(ms) {
  if (ms === null || ms === undefined || ms === '') return '—'
  const n = Number(ms)
  if (!Number.isFinite(n)) return String(ms)
  return `${Math.round(n * 10) / 10} ms`
}

/** 内存：MB */
export function formatMegabytes(mb) {
  if (mb === null || mb === undefined || mb === '') return '—'
  const n = Number(mb)
  if (!Number.isFinite(n)) return String(mb)
  return `${Math.round(n * 10) / 10} MB`
}

/** 计数：null / undefined 显示 — */
export function formatCount(value) {
  if (value === null || value === undefined || value === '') return '—'
  return value
}

const TASK_RESULT_LABELS = {
  0: '成功',
  267009: '运行中',
  267011: '尚未运行'
}

/** Windows 计划任务 lastTaskResult：0→成功、267009→运行中、267011→尚未运行，其余 0x 十六进制 + 错误码 */
export function formatTaskResult(value) {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  if (!Number.isFinite(n)) return String(value)
  const label = TASK_RESULT_LABELS[n]
  if (label) return `${label}（${n}）`
  const hex = (Math.trunc(n) >>> 0).toString(16).toUpperCase()
  return `0x${hex}（错误码 ${n}）`
}

/** 上次结果着色：ok | running | muted | error */
export function taskResultTone(value) {
  if (value === null || value === undefined || value === '') return ''
  const n = Number(value)
  if (!Number.isFinite(n)) return ''
  if (n === 0) return 'ok'
  if (n === 267009) return 'running'
  if (n === 267011) return 'muted'
  return 'error'
}

/** 等待/已运行毫秒 → 可读文本：<1 秒显示「刚刚」，否则复用 formatUptime */
export function formatElapsed(ms) {
  if (ms === null || ms === undefined || ms === '') return '—'
  const n = Number(ms)
  if (!Number.isFinite(n) || n < 0) return '—'
  if (n < 1000) return '刚刚'
  return formatUptime(Math.floor(n / 1000))
}

/** 毫秒耗时 → `x ms` / `x 秒` / `x 分 y 秒`（任务、抓取、下载耗时） */
export function formatDurationSec(ms) {
  if (ms === null || ms === undefined || ms === '') return '—'
  const n = Number(ms)
  if (!Number.isFinite(n) || n < 0) return '—'
  if (n < 1000) return `${Math.round(n)} ms`
  return formatUptime(Math.round(n / 1000))
}

/** 从 request 拦截器的 reject 值里取可读错误文案 */
export function describeError(err, fallback) {
  if (!err) return fallback
  if (typeof err === 'string') {
    return err && err !== 'error' ? err : fallback
  }
  const message = err.message || err.msg
  return message ? String(message) : fallback
}
