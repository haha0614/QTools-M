<template>
  <div class="app-container runtime-page">
    <div class="page-head">
      <div class="page-head__main">
        <h2 class="page-title">运行状态</h2>
        <p class="page-desc">监控本机 8765 重签 sidecar 与 QToolsWatchdog 计划任务，可启停 / 重启 sidecar、立即巡检、启用 / 禁用与重新注册看门狗任务。</p>
      </div>
      <div class="toolbar">
        <div class="toolbar__auto">
          <span class="toolbar-label">自动刷新</span>
          <el-switch v-model="autoRefresh" @change="onAutoRefreshChange" />
          <span class="toolbar-hint">每 10 秒</span>
        </div>
        <el-button type="primary" icon="Refresh" :loading="refreshing" @click="refreshAll">刷新</el-button>
        <span class="refresh-state">
          <template v-if="lastRefreshAt">最后刷新：{{ lastRefreshAt }}</template>
          <template v-else-if="!refreshing">尚未刷新</template>
          <span v-if="refreshing" class="refresh-loading">刷新中…</span>
        </span>
      </div>
    </div>

    <el-alert v-if="errorMsg" class="page-alert" type="error" :title="errorMsg" :closable="false" show-icon>
      <div class="alert-body">
        <span>{{ overview ? '已保留上次成功获取的数据，页面可能不是最新状态。' : '当前暂无运行状态数据，请点击重试。' }}</span>
        <el-button type="primary" size="small" icon="Refresh" :loading="refreshing" @click="refreshAll">重试</el-button>
      </div>
    </el-alert>
    <el-alert v-if="logsError" class="page-alert" type="warning" :title="logsError" :closable="false" show-icon />

    <div class="runtime-grid">
      <!-- 卡片 1：8765 重签 sidecar -->
      <el-card shadow="never" class="runtime-card">
        <template #header>
          <div class="card-head">
            <div class="card-title">
              <el-icon class="card-icon"><Monitor /></el-icon>
              <span>8765 重签 sidecar</span>
            </div>
            <el-tag :type="sidecarTag.type" effect="light" round>{{ sidecarTag.text }}</el-tag>
          </div>
        </template>

        <p class="card-role">
          <strong class="card-role__label">作用</strong>
          本机 Node 进程（127.0.0.1:8765），负责获取 m3u8 播放签名：优先用纯 HTTP（自动解源站 403 挑战）从详情页提取，失败时才回退 playwright-core 驱动本机 Chrome 渲染；主要承担下载签名、预取、源站刷新与 RSS 轮询等浏览器自动化任务。播放列表签名过期已由 Java 后端直接同步重签并重试，不依赖本服务（仅纯 HTTP 重签失败时把运行中的 sidecar 当作可选兜底）。
        </p>

        <el-alert
          v-if="sidecar && sidecar.error"
          class="card-alert"
          :type="sidecar.running ? 'warning' : 'error'"
          :title="'sidecar 异常：' + sidecar.error"
          :closable="false"
          show-icon
        />

        <el-descriptions :column="descColumns" border size="small" label-width="120px" class="runtime-desc">
          <el-descriptions-item label="监听端口">{{ sidecar && sidecar.port !== null && sidecar.port !== undefined ? sidecar.port : '—' }}</el-descriptions-item>
          <el-descriptions-item label="延迟">{{ latencyText }}</el-descriptions-item>
          <el-descriptions-item label="PID">{{ pidText }}</el-descriptions-item>
          <el-descriptions-item label="内存">{{ memoryText }}</el-descriptions-item>
          <el-descriptions-item label="Chrome 子进程">{{ chromeText }}</el-descriptions-item>
          <el-descriptions-item label="运行时长">{{ uptimeText }}</el-descriptions-item>
          <el-descriptions-item label="浏览器连接">{{ browserText }}</el-descriptions-item>
          <el-descriptions-item label="接口健康"><span :class="healthClass">{{ healthText }}</span></el-descriptions-item>
          <el-descriptions-item label="刷新型任务" :span="fullSpan">{{ refreshTaskText }}</el-descriptions-item>
          <el-descriptions-item label="重签队列">{{ resignQueueText }}</el-descriptions-item>
          <el-descriptions-item label="详情队列">{{ detailQueueText }}</el-descriptions-item>
          <el-descriptions-item label="下载队列">{{ downloadQueueText }}</el-descriptions-item>
          <el-descriptions-item label="启动时间">{{ startedAtText }}</el-descriptions-item>
          <el-descriptions-item label="服务 / 运行环境" :span="fullSpan">{{ runtimeEnvText }}</el-descriptions-item>
          <el-descriptions-item label="日志文件" :span="fullSpan">
            <code class="path-text">{{ (sidecar && sidecar.logFile) || '—' }}</code>
          </el-descriptions-item>
        </el-descriptions>

        <div class="card-actions">
          <el-button
            type="success"
            plain
            icon="VideoPlay"
            :disabled="!canStartSidecar || !!actionLoading"
            :loading="actionLoading === 'sidecar:start'"
            v-hasPermi="['monitor:runtime:operate']"
            @click="handleSidecarStart"
          >启动</el-button>
          <el-button
            type="danger"
            plain
            icon="VideoPause"
            :disabled="!canStopSidecar || !!actionLoading"
            :loading="actionLoading === 'sidecar:stop'"
            v-hasPermi="['monitor:runtime:operate']"
            @click="handleSidecarStop"
          >停止</el-button>
          <el-button
            type="warning"
            plain
            icon="Refresh"
            :disabled="!canRestartSidecar || !!actionLoading"
            :loading="actionLoading === 'sidecar:restart'"
            v-hasPermi="['monitor:runtime:operate']"
            @click="handleSidecarRestart"
          >重启</el-button>
          <span class="action-hint">停止或重启后，后端播放请求或已启用的 watchdog 会自动拉起 sidecar。</span>
        </div>

        <div class="log-section">
          <div class="log-head">
            <span class="log-title">sidecar 最近日志</span>
            <span class="log-sub">最多 {{ LOG_LINES }} 行 · 只读</span>
          </div>
          <div v-if="sidecarFiles.length > 1" class="log-tabs">
            <button
              v-for="file in sidecarFiles"
              :key="file.name"
              type="button"
              class="log-tab"
              :class="{ active: sidecarActive && sidecarActive.name === file.name }"
              @click="selectSidecarLog(file.name)"
            >{{ file.name }}</button>
          </div>
          <div v-if="sidecarActive" class="log-meta">
            <span class="mono">{{ sidecarActive.name }}</span>
            <span>{{ formatBytes(sidecarActive.sizeBytes) }} · {{ formatDateTime(sidecarActive.mtime) }}</span>
          </div>
          <div ref="sidecarLogRef" class="log-box">
            <pre v-if="sidecarLogLines.length" class="log-pre">{{ sidecarLogLines.join('\n') }}</pre>
            <div v-else class="log-empty">暂无日志</div>
          </div>
        </div>
      </el-card>

      <!-- 卡片 2：QToolsWatchdog 计划任务 -->
      <el-card shadow="never" class="runtime-card">
        <template #header>
          <div class="card-head">
            <div class="card-title">
              <el-icon class="card-icon"><Timer /></el-icon>
              <span>QToolsWatchdog 计划任务</span>
            </div>
            <el-tag :type="watchdogTag.type" effect="light" round>{{ watchdogTag.text }}</el-tag>
          </div>
        </template>

        <p class="card-role">
          <strong class="card-role__label">作用</strong>
          Windows 计划任务每 5 分钟短时巡检：3307 MySQL、6379 Redis、8080 后端、80 nginx、8765 sidecar、11434 Ollama 缺位时自动拉起，清理残留的 Playwright 孤儿 Chrome，并按需运行补日期泵；独立于后端进程，后端挂了也能被它拉起。存在 data/.guard-stop 时跳过自愈，服务全部健康时不写日志。
        </p>

        <el-alert
          v-if="watchdog && watchdog.error"
          class="card-alert"
          type="warning"
          :title="'watchdog 异常：' + watchdog.error"
          :closable="false"
          show-icon
        />

        <el-descriptions :column="descColumns" border size="small" label-width="120px" class="runtime-desc">
          <el-descriptions-item label="计划任务名">
            <code class="path-text">{{ (watchdog && watchdog.taskName) || '—' }}</code>
          </el-descriptions-item>
          <el-descriptions-item label="任务状态">{{ (watchdog && watchdog.state) || '—' }}</el-descriptions-item>
          <el-descriptions-item label="上次运行">{{ formatDateTime(watchdog && watchdog.lastRunTime) }}</el-descriptions-item>
          <el-descriptions-item label="上次结果"><span :class="lastResultClass">{{ lastResultText }}</span></el-descriptions-item>
          <el-descriptions-item label="下次运行">{{ formatDateTime(watchdog && watchdog.nextRunTime) }}</el-descriptions-item>
          <el-descriptions-item label="自愈开关">
            <template v-if="watchdog && watchdog.guardStop">
              <el-tag type="warning" size="small" effect="light">已暂停自愈</el-tag>
              <span class="guard-note">data/.guard-stop 存在</span>
            </template>
            <span v-else>{{ watchdog ? '正常（未暂停）' : '—' }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="最近日志写入">{{ formatDateTime(watchdog && watchdog.lastLogAt) }}</el-descriptions-item>
          <el-descriptions-item label="日志修改时间">{{ formatDateTime(watchdog && watchdog.logMtime) }}</el-descriptions-item>
          <el-descriptions-item label="日志大小">{{ formatBytes(watchdog && watchdog.logSizeBytes) }}</el-descriptions-item>
          <el-descriptions-item label="注册状态">{{ registerStateText }}</el-descriptions-item>
          <el-descriptions-item label="日志路径" :span="fullSpan">
            <code class="path-text">{{ (watchdog && watchdog.logFile) || '—' }}</code>
          </el-descriptions-item>
          <el-descriptions-item label="最近一行" :span="fullSpan">
            <code class="last-line">{{ (watchdog && watchdog.lastLogLine) || '—' }}</code>
          </el-descriptions-item>
          <el-descriptions-item label="任务动作" :span="fullSpan">
            <template v-if="watchdogActions.length">
              <div v-for="(act, index) in watchdogActions" :key="index" class="action-item">
                <code class="path-text">{{ act }}</code>
              </div>
            </template>
            <span v-else>—</span>
          </el-descriptions-item>
        </el-descriptions>

        <div class="card-actions">
          <el-button
            type="primary"
            plain
            icon="CaretRight"
            :disabled="!canRunWatchdog || !!actionLoading"
            :loading="actionLoading === 'watchdog:run'"
            v-hasPermi="['monitor:runtime:operate']"
            @click="handleWatchdogRun"
          >立即巡检</el-button>
          <el-button
            type="success"
            plain
            icon="CircleCheck"
            :disabled="!canEnableWatchdog || !!actionLoading"
            :loading="actionLoading === 'watchdog:enable'"
            v-hasPermi="['monitor:runtime:operate']"
            @click="handleWatchdogEnable"
          >启用</el-button>
          <el-button
            type="warning"
            plain
            icon="SwitchButton"
            :disabled="!canDisableWatchdog || !!actionLoading"
            :loading="actionLoading === 'watchdog:disable'"
            v-hasPermi="['monitor:runtime:operate']"
            @click="handleWatchdogDisable"
          >禁用</el-button>
          <el-button
            type="primary"
            plain
            icon="Plus"
            :disabled="!!actionLoading"
            :loading="actionLoading === 'watchdog:register'"
            v-hasPermi="['monitor:runtime:operate']"
            @click="handleWatchdogRegister"
          >{{ registerLabel }}</el-button>
        </div>

        <div class="log-section">
          <div class="log-head">
            <span class="log-title">watchdog 最近日志</span>
            <span class="log-sub">最多 {{ LOG_LINES }} 行 · 只读</span>
          </div>
          <div v-if="watchdogFiles.length > 1" class="log-tabs">
            <button
              v-for="file in watchdogFiles"
              :key="file.name"
              type="button"
              class="log-tab"
              :class="{ active: watchdogActive && watchdogActive.name === file.name }"
              @click="selectWatchdogLog(file.name)"
            >{{ file.name }}</button>
          </div>
          <div v-if="watchdogActive" class="log-meta">
            <span class="mono">{{ watchdogActive.name }}</span>
            <span>{{ formatBytes(watchdogActive.sizeBytes) }} · {{ formatDateTime(watchdogActive.mtime) }}</span>
          </div>
          <div ref="watchdogLogRef" class="log-box">
            <pre v-if="watchdogLogLines.length" class="log-pre">{{ watchdogLogLines.join('\n') }}</pre>
            <div v-else class="log-empty">暂无日志</div>
          </div>
        </div>
      </el-card>
    </div>
  </div>
</template>

<script setup>
import {
  disableWatchdog,
  enableWatchdog,
  getRuntimeLogs,
  getRuntimeOverview,
  registerWatchdog,
  restartSidecar,
  runWatchdog,
  startSidecar,
  stopSidecar
} from '@/api/monitor/runtime'
import {
  describeError,
  formatBytes,
  formatCount,
  formatDateTime,
  formatLatency,
  formatMegabytes,
  formatTaskResult,
  formatUptime,
  taskResultTone
} from './format'

defineOptions({ name: 'MonitorRuntime' })

const { proxy } = getCurrentInstance()

const LOG_LINES = 100
const REFRESH_INTERVAL = 10000

const CONFIRM_STOP = '确定停止 8765 重签 sidecar 吗？停止后，后端播放请求或已启用的 QToolsWatchdog 会自动将其重新拉起。'
const CONFIRM_RESTART = '确定重启 8765 重签 sidecar 吗？重启期间重签服务会短暂中断；后端播放请求或已启用的 QToolsWatchdog 会自动将其拉起。'
const CONFIRM_WATCHDOG_RUN = '确定立即执行一次 QToolsWatchdog 巡检吗？将按当前根路径检查并拉起缺失的服务。'
const CONFIRM_WATCHDOG_ENABLE = '确定启用 QToolsWatchdog 计划任务吗？启用后将按既定周期自动巡检并拉起缺失的服务。'
const CONFIRM_WATCHDOG_DISABLE = '确定禁用 QToolsWatchdog 计划任务吗？禁用后不再自动巡检，已停止的 sidecar 也不会被自动拉起。'
const CONFIRM_WATCHDOG_REGISTER = '确定使用当前根路径注册 QToolsWatchdog 计划任务吗？将覆盖现有注册，重新注册为每 5 分钟以隐藏方式运行的任务。'

const overview = ref(null)
const autoRefresh = ref(true)
const refreshing = ref(false)
const actionLoading = ref('')
const errorMsg = ref('')
const logsError = ref('')
const lastRefreshAt = ref('')
const sidecarLogs = ref([])
const watchdogLogs = ref([])
const sidecarActiveFile = ref('')
const watchdogActiveFile = ref('')
const viewportWidth = ref(typeof window !== 'undefined' ? window.innerWidth : 1440)
const sidecarLogRef = ref(null)
const watchdogLogRef = ref(null)

let timer = null
let refreshSeq = 0
let unmounted = false

const descColumns = computed(() => (viewportWidth.value < 768 ? 1 : 2))
const fullSpan = computed(() => descColumns.value)

const sidecar = computed(() => (overview.value && overview.value.sidecar) || null)
const sidecarStatus = computed(() => (sidecar.value && sidecar.value.status) || null)
const watchdog = computed(() => (overview.value && overview.value.watchdog) || null)

/* ------------------------------ sidecar ------------------------------ */

const sidecarTag = computed(() => {
  const s = sidecar.value
  if (!s) return { type: 'info', text: '—' }
  if (!s.running) return { type: 'info', text: '未运行' }
  if (s.reachable) return { type: 'success', text: '运行中 · 可访问' }
  return { type: 'warning', text: '端口监听 · 不可访问' }
})

const latencyText = computed(() => (sidecar.value ? formatLatency(sidecar.value.latencyMs) : '—'))

const pidText = computed(() => {
  const s = sidecar.value
  if (!s) return '—'
  if (s.pid !== null && s.pid !== undefined && s.pid !== '') return s.pid
  const pid = sidecarStatus.value && sidecarStatus.value.pid
  return pid !== null && pid !== undefined && pid !== '' ? pid : '—'
})

const memoryText = computed(() => (sidecar.value ? formatMegabytes(sidecar.value.memoryMb) : '—'))
const chromeText = computed(() => (sidecar.value ? formatCount(sidecar.value.chromeCount) : '—'))
const uptimeText = computed(() => (sidecarStatus.value ? formatUptime(sidecarStatus.value.uptimeSec) : '—'))
const startedAtText = computed(() => (sidecarStatus.value ? formatDateTime(sidecarStatus.value.startedAt) : '—'))

const healthText = computed(() => {
  const st = sidecarStatus.value
  if (!st) return '—'
  return st.ok ? '正常' : '异常'
})
const healthClass = computed(() => {
  const st = sidecarStatus.value
  if (!st) return ''
  return st.ok ? 'result-ok' : 'result-error'
})

const browserText = computed(() => {
  const st = sidecarStatus.value
  if (!st) return '—'
  return st.browserConnected ? '已连接' : '未连接'
})

const refreshTaskText = computed(() => {
  const st = sidecarStatus.value
  if (!st) return '—'
  const parts = [st.refreshing ? '刷新中' : '空闲']
  if (st.refreshMinutes !== null && st.refreshMinutes !== undefined) parts.push('刷新周期 ' + st.refreshMinutes + ' 分钟')
  if (st.rssPollMinutes !== null && st.rssPollMinutes !== undefined) parts.push('RSS 轮询 ' + st.rssPollMinutes + ' 分钟')
  return parts.join(' · ')
})

const resignQueueText = computed(() => {
  const st = sidecarStatus.value
  if (!st) return '—'
  return '待处理 ' + formatCount(st.resignPending) + ' · 缓存 ' + formatCount(st.resignCache)
})

function formatWorking(value) {
  if (value === null || value === undefined) return '—'
  return value ? '是' : '否'
}

const detailQueueText = computed(() => {
  const st = sidecarStatus.value
  if (!st) return '—'
  return '待处理 ' + formatCount(st.detailPending) + ' · 处理中 ' + formatWorking(st.detailWorking)
})

const downloadQueueText = computed(() => {
  const st = sidecarStatus.value
  if (!st) return '—'
  return '待处理 ' + formatCount(st.downloadPending) + ' · 处理中 ' + formatWorking(st.downloadWorking)
})

const runtimeEnvText = computed(() => {
  const st = sidecarStatus.value
  if (!st) return '—'
  const parts = []
  if (st.service) parts.push('服务 ' + st.service)
  if (st.node) parts.push('Node ' + st.node)
  return parts.length ? parts.join(' · ') : '—'
})

const canStartSidecar = computed(() => !!sidecar.value && !sidecar.value.running)
const canStopSidecar = computed(() => !!sidecar.value && !!sidecar.value.running)
const canRestartSidecar = computed(() => !!sidecar.value && !!sidecar.value.running)

const sidecarFiles = computed(() => (Array.isArray(sidecarLogs.value) ? sidecarLogs.value : []))
const sidecarActive = computed(() => {
  const files = sidecarFiles.value
  if (!files.length) return null
  return files.find((file) => file && file.name === sidecarActiveFile.value) || files[0]
})
const sidecarLogLines = computed(() => {
  const lines = sidecarActive.value && sidecarActive.value.lines
  return Array.isArray(lines) ? lines : []
})

/* ------------------------------ watchdog ------------------------------ */

const watchdogTag = computed(() => {
  const wd = watchdog.value
  if (!wd) return { type: 'info', text: '—' }
  if (!wd.registered) {
    const prefix = wd.state && wd.state !== 'Unknown' ? ' · ' + wd.state : ''
    return { type: 'info', text: '未注册' + prefix }
  }
  const suffix = wd.state ? ' · ' + wd.state : ''
  return wd.enabled
    ? { type: 'success', text: '已启用' + suffix }
    : { type: 'warning', text: '已禁用' + suffix }
})

const registerStateText = computed(() => {
  const wd = watchdog.value
  if (!wd) return '—'
  if (!wd.registered) return '未注册'
  return wd.enabled ? '已注册 · 已启用' : '已注册 · 已禁用'
})

const lastResultText = computed(() => (watchdog.value ? formatTaskResult(watchdog.value.lastTaskResult) : '—'))
const lastResultTone = computed(() => (watchdog.value ? taskResultTone(watchdog.value.lastTaskResult) : ''))
const lastResultClass = computed(() => (lastResultTone.value ? 'result-' + lastResultTone.value : ''))
const registerLabel = computed(() => (watchdog.value && watchdog.value.registered ? '重新注册' : '注册任务'))
const watchdogActions = computed(() => {
  const actions = watchdog.value && watchdog.value.actions
  return Array.isArray(actions) ? actions : []
})

const canRunWatchdog = computed(() => !!watchdog.value && !!watchdog.value.registered && !!watchdog.value.enabled)
const canEnableWatchdog = computed(() => !!watchdog.value && !!watchdog.value.registered && !watchdog.value.enabled)
const canDisableWatchdog = computed(() => !!watchdog.value && !!watchdog.value.registered && !!watchdog.value.enabled)

const watchdogFiles = computed(() => (Array.isArray(watchdogLogs.value) ? watchdogLogs.value : []))
const watchdogActive = computed(() => {
  const files = watchdogFiles.value
  if (!files.length) return null
  return files.find((file) => file && file.name === watchdogActiveFile.value) || files[0]
})
const watchdogLogLines = computed(() => {
  const lines = watchdogActive.value && watchdogActive.value.lines
  return Array.isArray(lines) ? lines : []
})

watch(sidecarFiles, (files) => {
  if (!files.length) return
  if (!files.some((file) => file && file.name === sidecarActiveFile.value)) {
    sidecarActiveFile.value = files[0].name
  }
})

watch(watchdogFiles, (files) => {
  if (!files.length) return
  if (!files.some((file) => file && file.name === watchdogActiveFile.value)) {
    watchdogActiveFile.value = files[0].name
  }
})

/* ------------------------------ 日志滚动与切换 ------------------------------ */

function scrollBoxToBottom(el) {
  if (el) el.scrollTop = el.scrollHeight
}

async function scrollLogsToBottom() {
  await nextTick()
  if (unmounted) return
  scrollBoxToBottom(sidecarLogRef.value)
  scrollBoxToBottom(watchdogLogRef.value)
}

function selectSidecarLog(name) {
  sidecarActiveFile.value = name || ''
}

function selectWatchdogLog(name) {
  watchdogActiveFile.value = name || ''
}

watch(sidecarActiveFile, async () => {
  await nextTick()
  scrollBoxToBottom(sidecarLogRef.value)
})

watch(watchdogActiveFile, async () => {
  await nextTick()
  scrollBoxToBottom(watchdogLogRef.value)
})

/* ------------------------------ 数据刷新 ------------------------------ */

function applyLogResult(result, target, fallbackMsg) {
  if (result.status === 'fulfilled') {
    const data = result.value && result.value.data
    target.value = data && Array.isArray(data.files) ? data.files : []
    return ''
  }
  return fallbackMsg + '：' + describeError(result.reason, '请求失败')
}

async function refreshAll() {
  const seq = ++refreshSeq
  refreshing.value = true

  const [overviewRes, sidecarRes, watchdogRes] = await Promise.allSettled([
    getRuntimeOverview(),
    getRuntimeLogs('sidecar', LOG_LINES),
    getRuntimeLogs('watchdog', LOG_LINES)
  ])

  // 已有更新的刷新在途或页面已卸载：丢弃本次结果，避免旧响应覆盖新数据
  if (unmounted || seq !== refreshSeq) return

  const sidecarLogError = applyLogResult(sidecarRes, sidecarLogs, 'sidecar 日志加载失败')
  const watchdogLogError = applyLogResult(watchdogRes, watchdogLogs, 'watchdog 日志加载失败')
  logsError.value = [sidecarLogError, watchdogLogError].filter(Boolean).join('；')

  if (overviewRes.status === 'fulfilled') {
    const data = overviewRes.value && overviewRes.value.data
    if (data) {
      overview.value = data
      errorMsg.value = ''
      lastRefreshAt.value = formatDateTime(data.serverTime || new Date())
    } else {
      errorMsg.value = '运行状态接口未返回数据，请稍后重试'
    }
  } else {
    errorMsg.value = '获取运行状态失败：' + describeError(overviewRes.reason, '请检查后端服务与网络连接')
  }

  refreshing.value = false
  await scrollLogsToBottom()
}

function stopTimer() {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
}

function startTimer() {
  stopTimer()
  timer = setInterval(() => {
    if (autoRefresh.value && !refreshing.value && !actionLoading.value && !unmounted) {
      refreshAll()
    }
  }, REFRESH_INTERVAL)
}

function onAutoRefreshChange(val) {
  stopTimer()
  if (val) {
    startTimer()
    if (!refreshing.value && !actionLoading.value) refreshAll()
  }
}

function onResize() {
  viewportWidth.value = window.innerWidth
}

/* ------------------------------ 操作 ------------------------------ */

async function askConfirm(message, title) {
  try {
    await proxy.$modal.confirm(message, title || '系统提示')
    return true
  } catch (err) {
    return false
  }
}

async function executeAction(key, requestFn, options = {}) {
  if (actionLoading.value) return
  if (options.confirm) {
    const agreed = await askConfirm(options.confirm, options.title)
    // 确认框打开期间可能已有其它操作在途，二次校验防止并发提交
    if (!agreed || actionLoading.value) return
  }
  actionLoading.value = key
  try {
    const res = await requestFn()
    proxy.$modal.msgSuccess((res && res.msg) || '操作成功')
  } catch (err) {
    console.warn('[运行状态] 操作失败：' + key, err)
  } finally {
    try {
      // 不论成功失败都刷新一次状态，避免界面停留在旧状态
      if (!unmounted) await refreshAll()
    } finally {
      actionLoading.value = ''
    }
  }
}

function handleSidecarStart() {
  return executeAction('sidecar:start', startSidecar, { title: '启动 sidecar' })
}

function handleSidecarStop() {
  return executeAction('sidecar:stop', stopSidecar, { title: '停止 sidecar', confirm: CONFIRM_STOP })
}

function handleSidecarRestart() {
  return executeAction('sidecar:restart', restartSidecar, { title: '重启 sidecar', confirm: CONFIRM_RESTART })
}

function handleWatchdogRun() {
  return executeAction('watchdog:run', runWatchdog, { title: '立即巡检', confirm: CONFIRM_WATCHDOG_RUN })
}

function handleWatchdogEnable() {
  return executeAction('watchdog:enable', enableWatchdog, { title: '启用计划任务', confirm: CONFIRM_WATCHDOG_ENABLE })
}

function handleWatchdogDisable() {
  return executeAction('watchdog:disable', disableWatchdog, { title: '禁用计划任务', confirm: CONFIRM_WATCHDOG_DISABLE })
}

function handleWatchdogRegister() {
  return executeAction('watchdog:register', registerWatchdog, { title: '注册计划任务', confirm: CONFIRM_WATCHDOG_REGISTER })
}

onMounted(() => {
  window.addEventListener('resize', onResize)
  startTimer()
  refreshAll()
})

onBeforeUnmount(() => {
  unmounted = true
  refreshSeq += 1
  stopTimer()
  window.removeEventListener('resize', onResize)
})
</script>

<style scoped>
.runtime-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.page-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px 20px;
}

.page-head__main {
  min-width: 240px;
}

.page-title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--el-text-color-primary);
}

.page-desc {
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 12px;
}

.toolbar__auto {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.toolbar-label {
  font-size: 13px;
  color: var(--el-text-color-regular);
}

.toolbar-hint {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

.refresh-state {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.refresh-loading {
  color: var(--el-color-primary);
}

.page-alert {
  margin: 0;
}

.alert-body {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  width: 100%;
}

.runtime-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  align-items: start;
}

@media (max-width: 1200px) {
  .runtime-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.runtime-card {
  border-radius: 10px;
}

.runtime-card :deep(.el-card__header) {
  padding: 12px 16px;
}

.runtime-card :deep(.el-card__body) {
  padding: 16px;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.card-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.card-icon {
  font-size: 18px;
  color: var(--el-color-primary);
}

.card-role {
  margin: 0 0 12px;
  padding: 8px 10px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
  border-left: 3px solid var(--el-color-primary-light-5);
  border-radius: 4px;
}

.card-role__label {
  display: inline-block;
  margin-right: 6px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.card-alert {
  margin-bottom: 12px;
}

.runtime-desc :deep(.el-descriptions__label) {
  color: var(--el-text-color-secondary);
  font-weight: 400;
}

.runtime-desc :deep(.el-descriptions__content) {
  word-break: break-word;
}

.guard-note {
  margin-left: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.path-text {
  font-family: Consolas, Monaco, 'Courier New', monospace;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-all;
}

.last-line {
  font-family: Consolas, Monaco, 'Courier New', monospace;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-all;
  color: var(--el-text-color-regular);
}

.action-item + .action-item {
  margin-top: 4px;
}

.result-ok {
  color: var(--el-color-success);
  font-weight: 600;
}

.result-running {
  color: var(--el-color-primary);
  font-weight: 600;
}

.result-muted {
  color: var(--el-text-color-secondary);
}

.result-error {
  color: var(--el-color-danger);
  font-weight: 600;
}

.card-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 14px;
}

.card-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

.action-hint {
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-placeholder);
}

.log-section {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.log-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}

.log-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.log-sub {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

.log-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}

.log-tab {
  padding: 4px 10px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  background: var(--el-fill-color-blank);
  color: var(--el-text-color-regular);
  font-family: Consolas, Monaco, 'Courier New', monospace;
  font-size: 12px;
  line-height: 1.5;
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s, background-color 0.15s;
}

.log-tab:hover {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary-light-5);
}

.log-tab.active {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  font-weight: 600;
}

.log-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  margin-bottom: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.log-meta .mono {
  font-family: Consolas, Monaco, 'Courier New', monospace;
  color: var(--el-text-color-regular);
}

.log-box {
  box-sizing: border-box;
  height: 260px;
  max-height: 260px;
  overflow: auto;
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-regular);
}

.log-pre {
  margin: 0;
  font-family: Consolas, Monaco, 'Courier New', monospace;
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-wrap: anywhere;
}

.log-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  font-size: 13px;
  color: var(--el-text-color-placeholder);
}

@media (max-width: 768px) {
  .log-box {
    height: 220px;
    max-height: 220px;
  }
}
</style>
